use ab_glyph::{FontRef, PxScale};
use axum::{extract::DefaultBodyLimit, extract::State, routing::post, Json, Router};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::Local;
use dashmap::DashMap;
use image::{imageops::FilterType, DynamicImage, GenericImageView, Rgba, RgbaImage};
use imageproc::drawing::{draw_filled_rect_mut, draw_text_mut};
use imageproc::rect::Rect;
use libloading::{Library, Symbol};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    ffi::{CStr, CString},
    fs,
    io::Cursor,
    os::raw::c_char,
    path::Path,
    sync::{Arc, OnceLock},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::sync::mpsc;

type EventCallback = extern "C" fn(*const c_char);
type WaRegisterCallbackFn = unsafe extern "C" fn(EventCallback);
type WaStartFn = unsafe extern "C" fn(*const c_char) -> *mut c_char;
type WaExecActionFn = unsafe extern "C" fn(*const c_char) -> *mut c_char;
type WaFreeStringFn = unsafe extern "C" fn(*mut c_char);

static EVENT_TX: OnceLock<mpsc::UnboundedSender<String>> = OnceLock::new();

extern "C" fn on_wa_event_c(ptr: *const c_char) {
    if ptr.is_null() {
        return;
    }
    let msg = unsafe { CStr::from_ptr(ptr).to_string_lossy().into_owned() };
    if let Some(tx) = EVENT_TX.get() {
        let _ = tx.send(msg);
    }
}

struct WaFfi {
    _lib: Library,
    exec_fn: WaExecActionFn,
    free_fn: WaFreeStringFn,
}

unsafe impl Send for WaFfi {}
unsafe impl Sync for WaFfi {}

impl WaFfi {
    fn new(so_path: &str, db_path: &str) -> Result<Self, String> {
        unsafe {
            let lib = Library::new(so_path).map_err(|e| format!("dlopen gagal: {e}"))?;
            let reg_cb: Symbol<WaRegisterCallbackFn> =
                lib.get(b"WaRegisterCallback").map_err(|e| e.to_string())?;
            let start_fn: Symbol<WaStartFn> =
                lib.get(b"WaStart").map_err(|e| e.to_string())?;
            let exec_sym: Symbol<WaExecActionFn> =
                lib.get(b"WaExecAction").map_err(|e| e.to_string())?;
            let free_sym: Symbol<WaFreeStringFn> =
                lib.get(b"WaFreeString").map_err(|e| e.to_string())?;

            let exec_fn = *exec_sym;
            let free_fn = *free_sym;

            reg_cb(on_wa_event_c);
            let c_db = CString::new(db_path).map_err(|e| e.to_string())?;
            let res_ptr = start_fn(c_db.as_ptr());
            let res_str = CStr::from_ptr(res_ptr).to_string_lossy().into_owned();
            free_fn(res_ptr);

            let parsed: Value = serde_json::from_str(&res_str).unwrap_or_default();
            if !parsed.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
                return Err(format!("WaStart gagal: {res_str}"));
            }

            Ok(Self {
                _lib: lib,
                exec_fn,
                free_fn,
            })
        }
    }

    fn exec(&self, payload: Value) -> Value {
        let raw = payload.to_string();
        let Ok(c_in) = CString::new(raw) else {
            return json!({"ok": false, "error": "Invalid CString"});
        };
        unsafe {
            let out_ptr = (self.exec_fn)(c_in.as_ptr());
            if out_ptr.is_null() {
                return json!({"ok": false, "error": "Null response"});
            }
            let out_str = CStr::from_ptr(out_ptr).to_string_lossy().into_owned();
            (self.free_fn)(out_ptr);
            serde_json::from_str(&out_str)
                .unwrap_or_else(|_| json!({"ok": false, "error": out_str}))
        }
    }
}

struct AppState {
    ffi: Arc<WaFfi>,
    http: reqwest::Client,
    spam_tracker: DashMap<String, Vec<Instant>>,
    toxic_warns: DashMap<String, u32>,
    toxic_regex: Regex,
    zw_regex: Regex,
}

#[derive(Deserialize)]
struct ActionRequest {
    action: String,
    #[serde(flatten)]
    data: Value,
}

#[derive(Serialize)]
struct ActionResponse {
    ok: bool,
    #[serde(flatten)]
    extra: Value,
}

fn is_security_enabled(chat_jid: &str, feature: &str) -> bool {
    let path = "/data/data/com.termux/files/home/xenius-bot/database/group_security.json";
    let Ok(raw) = fs::read_to_string(path) else {
        return false;
    };
    let Ok(db) = serde_json::from_str::<Value>(&raw) else {
        return false;
    };
    if feature == "antibug"
        && db
            .get("global")
            .and_then(|g| g.get("antibug"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
    {
        return true;
    }
    db.get("groups")
        .and_then(|g| g.get(chat_jid))
        .and_then(|c| c.get(feature))
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
}

fn upscale_hd_rust(b64_in: &str) -> Result<String, String> {
    let raw = B64.decode(b64_in).map_err(|e| e.to_string())?;
    let img = image::load_from_memory(&raw).map_err(|e| e.to_string())?;
    let (w, h) = img.dimensions();
    let scale = if w.max(h) <= 1280 { 2.0 } else { 1.5 };
    let nw = ((w as f32 * scale) as u32).min(2560);
    let nh = ((h as f32 * scale) as u32).min(2560);
    let up = img
        .resize_exact(nw, nh, FilterType::Lanczos3)
        .unsharpen(1.6, 2);
    let mut out = Cursor::new(Vec::new());
    up.write_to(&mut out, image::ImageFormat::Png)
        .map_err(|e| e.to_string())?;
    Ok(B64.encode(out.into_inner()))
}

fn build_webp_with_exif(webp_raw: &[u8], has_alpha: bool, packname: &str, author: &str) -> Vec<u8> {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let meta = json!({
        "sticker-pack-id": format!("com.xenius.rust.{ts}"),
        "sticker-pack-name": packname,
        "sticker-pack-publisher": author,
        "emojis": ["✨"]
    })
    .to_string();
    let meta_bytes = meta.as_bytes();
    let mut exif_header: Vec<u8> = vec![
        0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
        0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
    ];
    exif_header[14..18].copy_from_slice(&(meta_bytes.len() as u32).to_le_bytes());
    let mut exif_payload = exif_header;
    exif_payload.extend_from_slice(meta_bytes);
    if exif_payload.len() % 2 == 1 {
        exif_payload.push(0x00);
    }

    let mut exif_chunk = Vec::with_capacity(8 + exif_payload.len());
    exif_chunk.extend_from_slice(b"EXIF");
    exif_chunk.extend_from_slice(&(exif_payload.len() as u32).to_le_bytes());
    exif_chunk.extend_from_slice(&exif_payload);

    if webp_raw.len() < 16 || &webp_raw[0..4] != b"RIFF" || &webp_raw[8..12] != b"WEBP" {
        return webp_raw.to_vec();
    }

    if &webp_raw[12..16] == b"VP8X" && webp_raw.len() >= 30 {
        let mut out = webp_raw.to_vec();
        if out.len() % 2 == 1 {
            out.push(0x00);
        }
        out[20] |= 0x08;
        out.extend_from_slice(&exif_chunk);
        let riff_size = (out.len() - 8) as u32;
        out[4..8].copy_from_slice(&riff_size.to_le_bytes());
        return out;
    }

    let mut vp8x = vec![0u8; 18];
    vp8x[0..4].copy_from_slice(b"VP8X");
    vp8x[4..8].copy_from_slice(&10u32.to_le_bytes());
    vp8x[8] = if has_alpha { 0x18 } else { 0x08 };
    vp8x[12..15].copy_from_slice(&[0xff, 0x01, 0x00]);
    vp8x[15..18].copy_from_slice(&[0xff, 0x01, 0x00]);

    let payload = &webp_raw[12..];
    let need_pad = payload.len() % 2 == 1;
    let total_len = (4 + vp8x.len() + payload.len() + usize::from(need_pad) + exif_chunk.len()) as u32;
    let mut final_buf = Vec::with_capacity(12 + total_len as usize);
    final_buf.extend_from_slice(b"RIFF");
    final_buf.extend_from_slice(&total_len.to_le_bytes());
    final_buf.extend_from_slice(b"WEBP");
    final_buf.extend_from_slice(&vp8x);
    final_buf.extend_from_slice(payload);
    if need_pad {
        final_buf.push(0x00);
    }
    final_buf.extend_from_slice(&exif_chunk);
    final_buf
}

fn make_sticker_rust(b64_in: &str, pack: &str, author: &str) -> Result<String, String> {
    let raw = B64.decode(b64_in).map_err(|e| e.to_string())?;
    let img = image::load_from_memory(&raw).map_err(|e| e.to_string())?;
    let resized = img.resize(512, 512, FilterType::Lanczos3).to_rgba8();
    let mut canvas = RgbaImage::from_pixel(512, 512, Rgba([0, 0, 0, 0]));
    let ox = (512 - resized.width()) / 2;
    let oy = (512 - resized.height()) / 2;
    image::imageops::overlay(&mut canvas, &resized, ox as i64, oy as i64);

    let has_alpha = canvas.pixels().any(|p| p.0[3] < 255);
    let mut webp_buf = Cursor::new(Vec::new());
    DynamicImage::ImageRgba8(canvas)
        .write_to(&mut webp_buf, image::ImageFormat::WebP)
        .map_err(|e| e.to_string())?;
    let with_exif = build_webp_with_exif(&webp_buf.into_inner(), has_alpha, pack, author);
    Ok(B64.encode(with_exif))
}

fn load_android_font() -> Option<Vec<u8>> {
    for p in [
        "/system/fonts/Roboto-Bold.ttf",
        "/system/fonts/Roboto-Regular.ttf",
        "/system/fonts/DroidSans.ttf",
    ] {
        if let Ok(bytes) = fs::read(p) {
            return Some(bytes);
        }
    }
    None
}

fn wrap_lines(text: &str, max_chars: usize) -> Vec<String> {
    let mut lines = Vec::new();
    for para in text.lines() {
        let mut cur = String::new();
        for word in para.split_whitespace() {
            if cur.is_empty() {
                cur.push_str(word);
            } else if cur.len() + 1 + word.len() <= max_chars {
                cur.push(' ');
                cur.push_str(word);
            } else {
                lines.push(cur);
                cur = word.to_string();
            }
        }
        if !cur.is_empty() {
            lines.push(cur);
        }
    }
    if lines.is_empty() {
        lines.push(String::new());
    }
    lines.truncate(14);
    lines
}

fn render_iqc_rust(sender: &str, text: &str) -> Result<String, String> {
    let lines = wrap_lines(text, 34);
    let w = 900u32;
    let bubble_h = (lines.len() as u32 * 40 + 70).max(120);
    let h = (290 + bubble_h + 130).max(540);
    let mut img = RgbaImage::from_pixel(w, h, Rgba([11, 20, 26, 255]));

    draw_filled_rect_mut(&mut img, Rect::at(0, 0).of_size(w, 60), Rgba([17, 27, 33, 255]));
    draw_filled_rect_mut(&mut img, Rect::at(0, 60).of_size(w, 88), Rgba([24, 34, 41, 255]));
    draw_filled_rect_mut(
        &mut img,
        Rect::at(44, 190).of_size(w - 140, bubble_h),
        Rgba([32, 44, 51, 255]),
    );
    draw_filled_rect_mut(
        &mut img,
        Rect::at(0, (h - 84) as i32).of_size(w, 84),
        Rgba([24, 34, 41, 255]),
    );

    if let Some(font_bytes) = load_android_font() {
        if let Ok(font) = FontRef::try_from_slice(&font_bytes) {
            let now_str = Local::now().format("%H:%M").to_string();
            let clean_sender: String = sender.chars().take(24).collect();
            draw_text_mut(&mut img, Rgba([245, 245, 245, 255]), 36, 18, PxScale::from(26.0), &font, &now_str);
            draw_text_mut(&mut img, Rgba([245, 245, 245, 255]), (w - 130) as i32, 18, PxScale::from(24.0), &font, "5G 100%");
            draw_text_mut(&mut img, Rgba([233, 237, 239, 255]), 56, 76, PxScale::from(32.0), &font, &clean_sender);
            draw_text_mut(&mut img, Rgba([134, 150, 160, 255]), 56, 112, PxScale::from(22.0), &font, "online");

            let mut ty = 214i32;
            for ln in &lines {
                draw_text_mut(&mut img, Rgba([233, 237, 239, 255]), 70, ty, PxScale::from(30.0), &font, ln);
                ty += 40;
            }
            draw_text_mut(
                &mut img,
                Rgba([83, 189, 235, 255]),
                (w - 210) as i32,
                (190 + bubble_h - 34) as i32,
                PxScale::from(20.0),
                &font,
                &format!("{now_str} ✓✓"),
            );
            draw_text_mut(&mut img, Rgba([134, 150, 160, 255]), 60, (h - 54) as i32, PxScale::from(24.0), &font, "Ketik pesan...");
        }
    }

    let mut out = Cursor::new(Vec::new());
    DynamicImage::ImageRgba8(img)
        .write_to(&mut out, image::ImageFormat::Png)
        .map_err(|e| e.to_string())?;
    Ok(B64.encode(out.into_inner()))
}

fn render_fakecall_rust(name: &str, mode: &str) -> Result<String, String> {
    let (w, h) = (720u32, 1280u32);
    let mut img = RgbaImage::from_pixel(w, h, Rgba([14, 24, 29, 255]));
    draw_filled_rect_mut(&mut img, Rect::at(250, 260).of_size(220, 220), Rgba([31, 49, 58, 255]));
    draw_filled_rect_mut(&mut img, Rect::at(130, (h - 220) as i32).of_size(120, 120), Rgba([234, 67, 53, 255]));
    draw_filled_rect_mut(&mut img, Rect::at((w - 250) as i32, (h - 220) as i32).of_size(120, 120), Rgba([37, 211, 102, 255]));

    if let Some(font_bytes) = load_android_font() {
        if let Ok(font) = FontRef::try_from_slice(&font_bytes) {
            let clean_name: String = name.chars().take(20).collect();
            let sub = if mode.to_lowercase().contains("vid") {
                "Panggilan video WhatsApp..."
            } else {
                "Panggilan suara WhatsApp..."
            };
            draw_text_mut(&mut img, Rgba([160, 178, 186, 255]), 185, 70, PxScale::from(24.0), &font, "Terenkripsi secara end-to-end");
            draw_text_mut(&mut img, Rgba([245, 248, 250, 255]), 180, 530, PxScale::from(44.0), &font, &clean_name);
            draw_text_mut(&mut img, Rgba([154, 174, 182, 255]), 195, 595, PxScale::from(26.0), &font, sub);
            draw_text_mut(&mut img, Rgba([220, 226, 230, 255]), 162, (h - 85) as i32, PxScale::from(24.0), &font, "Tolak");
            draw_text_mut(&mut img, Rgba([220, 226, 230, 255]), (w - 230) as i32, (h - 85) as i32, PxScale::from(24.0), &font, "Terima");
        }
    }

    let mut out = Cursor::new(Vec::new());
    DynamicImage::ImageRgba8(img)
        .write_to(&mut out, image::ImageFormat::Png)
        .map_err(|e| e.to_string())?;
    Ok(B64.encode(out.into_inner()))
}

async fn make_emojimix_rust(http: &reqwest::Client, e1: &str, e2: &str) -> Result<String, String> {
    let to_code = |s: &str| -> String {
        s.trim()
            .chars()
            .filter(|&c| c as u32 != 0xFE0F)
            .map(|c| format!("u{:x}", c as u32))
            .collect::<Vec<_>>()
            .join("-")
    };
    let c1 = to_code(e1);
    let c2 = to_code(e2);
    let revs = ["20231113", "20230803", "20230418", "20221101", "20220815", "20210831"];
    for r in revs {
        for url in [
            format!("https://www.gstatic.com/android/keyboard/emojikitchen/{r}/{c1}/{c1}_{c2}.png"),
            format!("https://www.gstatic.com/android/keyboard/emojikitchen/{r}/{c2}/{c2}_{c1}.png"),
        ] {
            if let Ok(resp) = http.get(&url).timeout(Duration::from_secs(4)).send().await {
                if resp.status().is_success() {
                    if let Ok(bytes) = resp.bytes().await {
                        let b64 = B64.encode(&bytes);
                        return make_sticker_rust(&b64, "XENIUS EMOJIMIX", &format!("{e1} + {e2}"));
                    }
                }
            }
        }
    }
    Err("Kombinasi emoji tidak ditemukan di Google Emoji Kitchen.".into())
}

async fn run_removebg_ondemand(b64_in: &str) -> Result<String, String> {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let in_path = format!("/data/data/com.termux/files/usr/tmp/rmbg_in_{ts}.png");
    let out_path = format!("/data/data/com.termux/files/usr/tmp/rmbg_out_{ts}.png");
    let raw = B64.decode(b64_in).map_err(|e| e.to_string())?;
    tokio::fs::write(&in_path, raw).await.map_err(|e| e.to_string())?;

    let py_cmd = format!(
        "from rembg import remove, new_session; s=new_session('isnet-anime'); open('{out_path}','wb').write(remove(open('{in_path}','rb').read(), session=s))"
    );
    let status = tokio::process::Command::new("proot-distro")
        .args(["login", "ubuntu", "--", "/root/wa-env/bin/python", "-c", &py_cmd])
        .status()
        .await
        .map_err(|e| e.to_string())?;

    let res = if status.success() {
        tokio::fs::read(&out_path)
            .await
            .map(|b| B64.encode(b))
            .map_err(|e| e.to_string())
    } else {
        Err("Proses removeBg gagal.".into())
    };
    let _ = tokio::fs::remove_file(&in_path).await;
    let _ = tokio::fs::remove_file(&out_path).await;
    res
}

async fn handle_action(
    State(state): State<Arc<AppState>>,
    Json(req): Json<ActionRequest>,
) -> Json<ActionResponse> {
    let act = req.action.as_str();
    match act {
        "hdImage" => {
            let b64 = req
                .data
                .get("imageBase64")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            match tokio::task::spawn_blocking(move || upscale_hd_rust(&b64)).await {
                Ok(Ok(png)) => Json(ActionResponse {
                    ok: true,
                    extra: json!({"pngBase64": png}),
                }),
                Ok(Err(e)) => Json(ActionResponse {
                    ok: false,
                    extra: json!({"error": e}),
                }),
                Err(e) => Json(ActionResponse {
                    ok: false,
                    extra: json!({"error": e.to_string()}),
                }),
            }
        }
        "makeSticker" => {
            let b64 = req
                .data
                .get("imageBase64")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let pack = req
                .data
                .get("packname")
                .and_then(|v| v.as_str())
                .unwrap_or("XENIUS AI")
                .to_string();
            let author = req
                .data
                .get("author")
                .and_then(|v| v.as_str())
                .unwrap_or("Bot WhatsApp")
                .to_string();
            match tokio::task::spawn_blocking(move || make_sticker_rust(&b64, &pack, &author)).await
            {
                Ok(Ok(webp)) => Json(ActionResponse {
                    ok: true,
                    extra: json!({"webpBase64": webp}),
                }),
                Ok(Err(e)) => Json(ActionResponse {
                    ok: false,
                    extra: json!({"error": e}),
                }),
                Err(e) => Json(ActionResponse {
                    ok: false,
                    extra: json!({"error": e.to_string()}),
                }),
            }
        }
        "makeIqc" => {
            let sender = req.data.get("sender").and_then(|v| v.as_str()).unwrap_or("User").to_string();
            let text = req.data.get("text").and_then(|v| v.as_str()).unwrap_or("").to_string();
            match tokio::task::spawn_blocking(move || render_iqc_rust(&sender, &text)).await {
                Ok(Ok(png)) => Json(ActionResponse { ok: true, extra: json!({"pngBase64": png}) }),
                Ok(Err(e)) => Json(ActionResponse { ok: false, extra: json!({"error": e}) }),
                Err(e) => Json(ActionResponse { ok: false, extra: json!({"error": e.to_string()}) }),
            }
        }
        "makeFakeCall" => {
            let name = req.data.get("name").and_then(|v| v.as_str()).unwrap_or("Unknown").to_string();
            let mode = req.data.get("mode").and_then(|v| v.as_str()).unwrap_or("voice").to_string();
            match tokio::task::spawn_blocking(move || render_fakecall_rust(&name, &mode)).await {
                Ok(Ok(png)) => Json(ActionResponse { ok: true, extra: json!({"pngBase64": png}) }),
                Ok(Err(e)) => Json(ActionResponse { ok: false, extra: json!({"error": e}) }),
                Err(e) => Json(ActionResponse { ok: false, extra: json!({"error": e.to_string()}) }),
            }
        }
        "emojiMix" => {
            let e1 = req.data.get("e1").and_then(|v| v.as_str()).unwrap_or("😭");
            let e2 = req.data.get("e2").and_then(|v| v.as_str()).unwrap_or("🤣");
            match make_emojimix_rust(&state.http, e1, e2).await {
                Ok(webp) => Json(ActionResponse { ok: true, extra: json!({"webpBase64": webp}) }),
                Err(e) => Json(ActionResponse { ok: false, extra: json!({"error": e}) }),
            }
        }
        "removeBg" => {
            let b64 = req.data.get("imageBase64").and_then(|v| v.as_str()).unwrap_or("");
            match run_removebg_ondemand(b64).await {
                Ok(png) => Json(ActionResponse { ok: true, extra: json!({"pngBase64": png}) }),
                Err(e) => Json(ActionResponse { ok: false, extra: json!({"error": e}) }),
            }
        }
        _ => {
            let mut full = req.data.clone();
            if let Some(obj) = full.as_object_mut() {
                obj.insert("action".to_string(), Value::String(req.action));
            }
            let ffi = state.ffi.clone();
            let res = tokio::task::spawn_blocking(move || ffi.exec(full))
                .await
                .unwrap_or_else(|e| json!({"ok": false, "error": e.to_string()}));
            let ok = res.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
            Json(ActionResponse { ok, extra: res })
        }
    }
}

fn check_realtime_security(state: &AppState, ev: &Value) -> bool {
    let chat = ev.get("chat").and_then(|v| v.as_str()).unwrap_or("");
    let sender = ev.get("sender").and_then(|v| v.as_str()).unwrap_or("");
    let text = ev.get("text").and_then(|v| v.as_str()).unwrap_or("");
    let msg_id = ev.get("id").and_then(|v| v.as_str()).unwrap_or("");
    let is_group = ev.get("isGroup").and_then(|v| v.as_bool()).unwrap_or(false);
    let from_me = ev.get("fromMe").and_then(|v| v.as_bool()).unwrap_or(false);

    if text.is_empty() || text.starts_with("🛡️ *[ANTI-") || text.starts_with("🚨 *[ANTI-") {
        return false;
    }

    let bug_on = is_security_enabled(chat, "antibug")
        || (is_group && is_security_enabled(chat, "antibuggroup"));
    if bug_on && (text.len() > 3500 || state.zw_regex.find_iter(text).count() > 55) {
        state.ffi.exec(json!({"action": "deleteMessage", "jid": chat, "id": msg_id, "sender": sender}));
        state.ffi.exec(json!({"action": "sendText", "jid": chat, "text": "🛡️ *[ANTI-BUG]* Pesan berpotensi crash/virtex dihapus!"}));
        if is_group && !from_me {
            state.ffi.exec(json!({"action": "groupParticipants", "groupJid": chat, "userJid": sender, "mode": "remove"}));
        }
        return true;
    }

    if !is_group {
        return false;
    }

    if is_security_enabled(chat, "antispamgroup") {
        let key = format!("{chat}:{sender}");
        let now = Instant::now();
        let mut entry = state.spam_tracker.entry(key).or_default();
        entry.retain(|t| now.duration_since(*t) <= Duration::from_secs(6));
        entry.push(now);
        if entry.len() >= 5 {
            entry.clear();
            state.ffi.exec(json!({"action": "deleteMessage", "jid": chat, "id": msg_id, "sender": sender}));
            state.ffi.exec(json!({"action": "sendText", "jid": chat, "text": "🛡️ *[ANTI-SPAM GROUP]* Spam chat terdeteksi, pesan dihapus!"}));
            return true;
        }
    }

    if is_security_enabled(chat, "antitoxicgroup") && state.toxic_regex.is_match(text) {
        state.ffi.exec(json!({"action": "deleteMessage", "jid": chat, "id": msg_id, "sender": sender}));
        let key = format!("{chat}:{sender}");
        let mut cnt = state.toxic_warns.entry(key).or_insert(0);
        *cnt += 1;
        let current = *cnt;
        if current >= 3 {
            *cnt = 0;
            state.ffi.exec(json!({"action": "sendText", "jid": chat, "text": "🛡️ *[ANTI-TOXIC GROUP]* Peringatan (3/3) tercapai!"}));
            if !from_me {
                state.ffi.exec(json!({"action": "groupParticipants", "groupJid": chat, "userJid": sender, "mode": "remove"}));
            }
        } else {
            state.ffi.exec(json!({"action": "sendText", "jid": chat, "text": format!("🛡️ *[ANTI-TOXIC GROUP]* Kata kasar dihapus! Peringatan ({current}/3).")}));
        }
        return true;
    }

    false
}

fn spawn_animated_dock(ffi: Arc<WaFfi>, jid: String, raw_text: String) {
    tokio::spawn(async move {
        let frames = [
            "◐ *XENIUS FLOATING DOCK [V19]*\n╭──────────────────────╮\n│ ▰▱▱▱▱▱▱▱▱▱  20% BOOT │\n│ ▸ Inisialisasi dock.. │\n╰──────────────────────╯",
            "◓ *XENIUS FLOATING DOCK [V19]*\n╭──────────────────────╮\n│ ▰▰▰▰▰▱▱▱▱▱  55% SYNC │\n│ ▸ Memuat kategori... │\n╰──────────────────────╯",
            "◑ *XENIUS FLOATING DOCK [V19]*\n╭──────────────────────╮\n│ ▰▰▰▰▰▰▰▰▰▰ 100% LIVE │\n│ ⚡ Sistem Rust Aktif │\n╰──────────────────────╯",
        ];
        let ffi_c = ffi.clone();
        let jid_c = jid.clone();
        let f0 = frames[0].to_string();
        let res = tokio::task::spawn_blocking(move || {
            ffi_c.exec(json!({"action": "sendText", "jid": jid_c, "text": f0}))
        })
        .await
        .unwrap_or_default();

        let Some(msg_id) = res.get("id").and_then(|v| v.as_str()).map(|s| s.to_string()) else {
            return;
        };

        for fr in &frames[1..] {
            tokio::time::sleep(Duration::from_millis(650)).await;
            let ffi_e = ffi.clone();
            let j_e = jid.clone();
            let id_e = msg_id.clone();
            let txt_e = fr.to_string();
            let _ = tokio::task::spawn_blocking(move || {
                ffi_e.exec(json!({"action": "editText", "jid": j_e, "id": id_e, "text": txt_e}))
            })
            .await;
        }

        tokio::time::sleep(Duration::from_millis(650)).await;
        let ffi_f = ffi.clone();
        let _ = tokio::task::spawn_blocking(move || {
            ffi_f.exec(json!({"action": "editText", "jid": jid, "id": msg_id, "text": raw_text}))
        })
        .await;
    });
}

async fn process_wa_event(state: Arc<AppState>, raw_json: String) {
    let Ok(ev) = serde_json::from_str::<Value>(&raw_json) else {
        return;
    };
    let ev_type = ev.get("event").and_then(|v| v.as_str()).unwrap_or("");

    if ev_type == "group_info" {
        let g_jid = ev.get("groupJid").and_then(|v| v.as_str()).unwrap_or("");
        if !is_security_enabled(g_jid, "antikudetagroup") {
            return;
        }
        let sender = ev.get("sender").and_then(|v| v.as_str()).unwrap_or("");
        let owner = ev.get("owner").and_then(|v| v.as_str()).unwrap_or("");
        let my_user = ev.get("myUser").and_then(|v| v.as_str()).unwrap_or("");
        let s_num = sender.split('@').next().unwrap_or("");
        let o_num = owner.split('@').next().unwrap_or("");
        if s_num.is_empty() || s_num == my_user || (!o_num.is_empty() && s_num == o_num) {
            return;
        }
        let demoted = ev.get("demote").and_then(|v| v.as_array()).cloned().unwrap_or_default();
        let removed = ev.get("leave").and_then(|v| v.as_array()).cloned().unwrap_or_default();
        if !demoted.is_empty() || !removed.is_empty() {
            let ffi = state.ffi.clone();
            let g = g_jid.to_string();
            let s = sender.to_string();
            let _ = tokio::task::spawn_blocking(move || {
                ffi.exec(json!({"action": "groupParticipants", "groupJid": g, "userJid": s, "mode": "demote"}));
                for v in demoted {
                    if let Some(v_str) = v.as_str() {
                        if v_str != s {
                            ffi.exec(json!({"action": "groupParticipants", "groupJid": g, "userJid": v_str, "mode": "promote"}));
                        }
                    }
                }
                ffi.exec(json!({"action": "sendText", "jid": g, "text": "🚨 *[ANTI-KUDETA GROUP]* Percobaan kudeta admin digagalkan otomatis!"}));
            })
            .await;
        }
        return;
    }

    if ev_type != "message" {
        return;
    }

    if check_realtime_security(&state, &ev) {
        return;
    }

    let chat = ev.get("chat").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let sender = ev.get("sender").and_then(|v| v.as_str()).unwrap_or("");
    let text = ev.get("text").and_then(|v| v.as_str()).unwrap_or("");
    println!("[RUST-IN] {sender} -> {}", &text.chars().take(50).collect::<String>());

    let Ok(resp) = state
        .http
        .post("http://127.0.0.1:8765/msg")
        .json(&ev)
        .timeout(Duration::from_secs(300))
        .send()
        .await
    else {
        return;
    };

    let Ok(body) = resp.json::<Value>().await else {
        return;
    };

    if let Some(replies) = body.get("replies").and_then(|v| v.as_array()) {
        for item in replies {
            let target = item
                .get("jid")
                .and_then(|v| v.as_str())
                .unwrap_or(&chat)
                .to_string();
            let m_type = item.get("mediaType").and_then(|v| v.as_str()).unwrap_or("");
            let m_b64 = item.get("mediaBase64").and_then(|v| v.as_str()).unwrap_or("");
            let txt = item
                .get("text")
                .or_else(|| item.get("caption"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();

            if !m_type.is_empty() && !m_b64.is_empty() {
                let ffi = state.ffi.clone();
                let payload = json!({
                    "action": "sendMedia",
                    "jid": target,
                    "mediaType": m_type,
                    "mediaBase64": m_b64,
                    "caption": txt,
                    "ptt": item.get("ptt").and_then(|v| v.as_bool()).unwrap_or(false),
                    "fileName": item.get("fileName").and_then(|v| v.as_str()).unwrap_or("file.bin"),
                    "mimetype": item.get("mimetype").and_then(|v| v.as_str()).unwrap_or("application/octet-stream"),
                    "audioBase64": item.get("audioBase64").and_then(|v| v.as_str()).unwrap_or(""),
                    "audioSeconds": item.get("audioSeconds").and_then(|v| v.as_u64()).unwrap_or(1),
                    "audioMimetype": item.get("audioMimetype").and_then(|v| v.as_str()).unwrap_or("audio/ogg; codecs=opus")
                });
                let _ = tokio::task::spawn_blocking(move || ffi.exec(payload)).await;
            } else if !txt.is_empty() {
                if txt.contains("XENIUS FLOATING DOCK") {
                    spawn_animated_dock(state.ffi.clone(), target, txt);
                } else {
                    let ffi = state.ffi.clone();
                    let _ = tokio::task::spawn_blocking(move || {
                        ffi.exec(json!({"action": "sendText", "jid": target, "text": txt}))
                    })
                    .await;
                }
            }
        }
    }
}

#[tokio::main]
async fn main() {
    let so_path = "/data/data/com.termux/files/home/xenius-bot/whatsmeow-ffi/libwhatsmeow.so";
    let db_path = "/data/data/com.termux/files/home/xenius-bot/xenius_python.sqlite3";

    if !Path::new(so_path).exists() {
        eprintln!("[ERROR] File {so_path} tidak ditemukan!");
        std::process::exit(1);
    }

    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let _ = EVENT_TX.set(tx);

    let ffi = Arc::new(WaFfi::new(so_path, db_path).expect("Gagal memuat libwhatsmeow.so"));
    let state = Arc::new(AppState {
        ffi,
        http: reqwest::Client::new(),
        spam_tracker: DashMap::new(),
        toxic_warns: DashMap::new(),
        toxic_regex: Regex::new(
            r"(?i)\b(anjing|anjir|anjg|bangsat|bgst|kontol|kntl|memek|mmk|ngentot|ngtd|jancok|jancuk|goblok|gblk|tolol|bego|asu|bajingan|keparat|perek|pelacur|lonte|babi|monyet|fuck|shit|bitch|asshole)\b",
        )
        .unwrap(),
        zw_regex: Regex::new(r"[\u{200b}-\u{200f}\u{202a}-\u{202e}\u{2060}-\u{206f}\u{feff}]").unwrap(),
    });

    let ev_state = state.clone();
    tokio::spawn(async move {
        while let Some(raw) = rx.recv().await {
            let st = ev_state.clone();
            tokio::spawn(async move {
                process_wa_event(st, raw).await;
            });
        }
    });

    let app = Router::new()
        .route("/action", post(handle_action))
        .layer(DefaultBodyLimit::max(100 * 1024 * 1024))
        .with_state(state);

    let listener = tokio::net::TcpListener::bind("127.0.0.1:8766")
        .await
        .expect("Gagal bind port 8766");

    println!("[XENIUS-CORE RUST] Native engine aktif di http://127.0.0.1:8766");
    axum::serve(listener, app).await.unwrap();
}
