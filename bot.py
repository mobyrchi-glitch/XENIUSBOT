import base64
import json
import os
import sqlite3
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import requests
from neonize.client import NewClient
from neonize.events import ConnectedEv, MessageEv, StreamReplacedEv, event
from neonize.utils.enum import ParticipantChange
from neonize.utils.jid import build_jid

PHONE_NUMBER = "6285182818193"
BRIDGE_URL = "http://127.0.0.1:8765/msg"
ACTION_PORT = 8766
SESSION_DB = "/data/data/com.termux/files/home/xenius-bot/xenius_python.sqlite3"
MAX_MEDIA_BYTES = 25 * 1024 * 1024

client = NewClient(SESSION_DB)
sent_ids = set()
group_cache = {}
CACHE_TTL = 20


def is_paired(db_path: str) -> bool:
    if not os.path.exists(db_path):
        return False
    try:
        conn = sqlite3.connect(db_path)
        cur = conn.execute("SELECT jid FROM whatsmeow_device WHERE jid IS NOT NULL AND jid != '' LIMIT 1")
        row = cur.fetchone()
        conn.close()
        return bool(row)
    except Exception:
        return False


def jid_to_str(jid) -> str:
    if not jid or not getattr(jid, "User", ""):
        return ""
    server = getattr(jid, "Server", "") or "s.whatsapp.net"
    return f"{jid.User}@{server}"


def parse_jid(jid_str: str):
    user, _, server = str(jid_str or "").partition("@")
    return build_jid(user, server or "s.whatsapp.net")


def get_bot_ids(c: NewClient):
    ids = set()
    if PHONE_NUMBER:
        ids.add(f"{PHONE_NUMBER}@s.whatsapp.net")
    try:
        me = c.get_me()
        for attr in ("JID", "LID", "PhoneNumber"):
            val = jid_to_str(getattr(me, attr, None))
            if val:
                ids.add(val)
    except Exception:
        pass
    return ids


_rembg_sessions = {}


def get_rembg_session(model_name: str = "isnet-anime"):
    if model_name not in _rembg_sessions:
        os.environ["ORT_LOGGING_LEVEL"] = "3"
        from rembg import new_session
        try:
            _rembg_sessions[model_name] = new_session(model_name, providers=["CPUExecutionProvider"])
        except Exception as e:
            print(f"[REMBG MODEL WARN] {model_name}: {e}, fallback ke u2netp", flush=True)
            _rembg_sessions[model_name] = new_session("u2netp", providers=["CPUExecutionProvider"])
    return _rembg_sessions[model_name]


def preload_rembg():
    try:
        get_rembg_session("isnet-anime")
        print("[REMBG] Model isnet-anime siap di CPU!", flush=True)
    except Exception as e:
        print(f"[REMBG PRELOAD WARN] {e}", flush=True)


def refine_alpha_mask(mask_arr, rgb_arr):
    import numpy as np
    from scipy.ndimage import binary_erosion, gaussian_filter, label

    alpha = mask_arr.astype(np.float32) / 255.0

    # Kunci 100% area karakter yang solid agar wajah, rambut, dan baju putih tidak pernah berlubang
    solid_fg = alpha >= 0.85
    fg = alpha >= 0.50
    outer_bg = alpha < 0.05

    # Bersihkan sisa background hanya pada area tepi/celah yang tidak solid (alpha < 0.85)
    if np.count_nonzero(outer_bg) > (alpha.size * 0.03):
        bg_pixels = rgb_arr[outer_bg]
        bg_std = float(np.std(bg_pixels, axis=0).mean())
        if bg_std < 25.0:
            bg_rgb = np.median(bg_pixels, axis=0)
            color_dist = np.linalg.norm(rgb_arr - bg_rgb, axis=2)
            uncertain_bg = (~solid_fg) & (color_dist <= 28.0)
            fg[uncertain_bg] = False

    fg = fg | solid_fg

    # Tambal hanya lubang noise mikro (< 20 piksel) di dalam siluet
    labeled_h, num_h = label(~fg)
    if num_h > 0:
        h_counts = np.bincount(labeled_h.ravel())
        tiny_holes = np.isin(labeled_h, np.where((h_counts > 0) & (h_counts < 20))[0])
        fg = fg | tiny_holes

    fg_inner = binary_erosion(fg, structure=np.ones((3, 3), dtype=bool), border_value=0)
    base_alpha = np.where(fg_inner, 1.0, np.where(fg, 0.55, 0.0))
    smooth = gaussian_filter(base_alpha, sigma=0.55)
    final_alpha = np.where(fg_inner, 1.0, np.where(fg, smooth, 0.0))

    return np.clip(final_alpha * 255.0, 0, 255).astype(np.uint8)


def process_remove_bg(img_bytes: bytes, model_name: str = "isnet-anime") -> dict:
    import io
    import numpy as np
    from PIL import Image

    im_orig = Image.open(io.BytesIO(img_bytes)).convert("RGBA")
    orig_w, orig_h = im_orig.size
    rgb_orig = np.array(im_orig.convert("RGB"), dtype=np.float32)

    im_work = im_orig.copy()
    if max(im_work.size) > 1024:
        im_work.thumbnail((1024, 1024), Image.Resampling.LANCZOS)

    in_buf = io.BytesIO()
    im_work.save(in_buf, format="PNG")
    prepared_bytes = in_buf.getvalue()

    try:
        from rembg import remove
        session = get_rembg_session(model_name)
        try:
            mask_bytes = remove(
                prepared_bytes,
                session=session,
                only_mask=True,
                alpha_matting=True,
                alpha_matting_foreground_threshold=230,
                alpha_matting_background_threshold=20,
                alpha_matting_erode_size=6,
            )
        except Exception:
            mask_bytes = remove(prepared_bytes, session=session, only_mask=True)

        mask_im = Image.open(io.BytesIO(mask_bytes)).convert("L")
        if mask_im.size != (orig_w, orig_h):
            mask_im = mask_im.resize((orig_w, orig_h), Image.Resampling.LANCZOS)

        refined_arr = refine_alpha_mask(np.array(mask_im), rgb_orig)
        refined_mask = Image.fromarray(refined_arr, mode="L")

        out_im = im_orig.copy()
        out_im.putalpha(refined_mask)
        out_buf = io.BytesIO()
        out_im.save(out_buf, format="PNG")
        out_png = out_buf.getvalue()
    except Exception as e:
        print(f"[REMBG FALLBACK] {e}", flush=True)
        out_buf = io.BytesIO()
        im_orig.save(out_buf, format="PNG")
        out_png = out_buf.getvalue()

    im_rgba = Image.open(io.BytesIO(out_png)).convert("RGBA")
    im_rgba.thumbnail((512, 512), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    offset = ((512 - im_rgba.width) // 2, (512 - im_rgba.height) // 2)
    canvas.paste(im_rgba, offset, im_rgba)
    webp_buf = io.BytesIO()
    canvas.save(webp_buf, format="WEBP", quality=92, method=6)

    return {
        "ok": True,
        "pngBase64": base64.b64encode(out_png).decode("ascii"),
        "webpBase64": base64.b64encode(webp_buf.getvalue()).decode("ascii"),
    }


# === XENIUS 13 FITUR & SECURITY ENGINE ===
import re

SECURITY_DB_PATH = "/data/data/com.termux/files/home/xenius-bot/database/group_security.json"
_spam_tracker = {}
_toxic_warns = {}


def load_security_db() -> dict:
    try:
        p = pathlib.Path(SECURITY_DB_PATH)
        if p.exists():
            return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        pass
    return {"global": {"antibug": False}, "groups": {}}


def is_security_enabled(chat_jid: str, feature: str) -> bool:
    db = load_security_db()
    if feature == "antibug" and db.get("global", {}).get("antibug", False):
        return True
    return bool(db.get("groups", {}).get(chat_jid, {}).get(feature, False))


def resolve_group_member_jid(c: NewClient, g_jid, raw_target: str):
    clean = str(raw_target or "").strip()
    digits = re.sub(r"\D", "", clean.split("@")[0])
    try:
        g_info = c.get_group_info(g_jid)
        for p in getattr(g_info, "Participants", []) or []:
            p_jid = getattr(p, "JID", None)
            p_lid = getattr(p, "LID", None)
            for cand in (p_jid, p_lid):
                if not cand:
                    continue
                c_str = str(cand)
                c_num = re.sub(r"\D", "", c_str.split("@")[0])
                if clean == c_str or (digits and digits == c_num):
                    return p_jid if p_jid else cand
    except Exception as e:
        print(f"[RESOLVE PARTICIPANT WARN] {e}", flush=True)
    return parse_jid(clean)


def manage_group_participant(c: NewClient, group_jid_str: str, user_jid_str: str, mode: str):
    from neonize.utils.enum import ParticipantChange
    g_jid = parse_jid(group_jid_str)
    u_jid = resolve_group_member_jid(c, g_jid, user_jid_str)
    mode_l = mode.lower()
    if mode_l == "promote":
        change = getattr(ParticipantChange, "PROMOTE", "promote")
    elif mode_l == "demote":
        change = getattr(ParticipantChange, "DEMOTE", "demote")
    else:
        change = getattr(ParticipantChange, "REMOVE", "remove")
    return c.update_group_participants(g_jid, [u_jid], change)


def try_revoke_msg(c: NewClient, chat_jid_str: str, sender_jid_str: str, msg_id: str, is_from_me: bool = False, is_group: bool = False):
    if not msg_id:
        return
    try:
        c.revoke_message(parse_jid(chat_jid_str), parse_jid(sender_jid_str), msg_id)
        return
    except Exception:
        pass
    try:
        from neonize.proto.waCommon.WAWebProtobufsCommon_pb2 import MessageKey
        from neonize.proto.waE2E.WAWebProtobufsE2E_pb2 import Message, ProtocolMessage
        mk = MessageKey(
            remoteJID=chat_jid_str,
            fromMe=bool(is_from_me),
            ID=str(msg_id),
        )
        if is_group and sender_jid_str and not is_from_me:
            mk.participant = sender_jid_str
        pm = ProtocolMessage(
            key=mk,
            type=ProtocolMessage.Type.REVOKE,
        )
        c.send_message(parse_jid(chat_jid_str), Message(protocolMessage=pm))
    except Exception as e:
        print(f"[REVOKE ERR] {e}", flush=True)


def enhance_hd_image(img_bytes: bytes) -> str:
    import io
    from PIL import Image, ImageEnhance, ImageFilter

    im = Image.open(io.BytesIO(img_bytes)).convert("RGB")
    w, h = im.size
    scale = 2.0 if max(w, h) <= 1280 else 1.5
    new_w = min(2560, int(w * scale))
    new_h = min(2560, int(h * scale))

    up = im.resize((new_w, new_h), Image.Resampling.LANCZOS)
    up = up.filter(ImageFilter.UnsharpMask(radius=1.6, percent=155, threshold=2))
    up = ImageEnhance.Sharpness(up).enhance(1.25)
    up = ImageEnhance.Contrast(up).enhance(1.07)
    up = ImageEnhance.Color(up).enhance(1.06)

    out = io.BytesIO()
    up.save(out, format="PNG", optimize=True)
    return base64.b64encode(out.getvalue()).decode("ascii")


def _load_ui_font(size: int, bold: bool = False):
    from PIL import ImageFont
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]
    for fp in candidates:
        try:
            return ImageFont.truetype(fp, size)
        except Exception:
            pass
    return ImageFont.load_default()


def render_iqc_image(sender_name: str, quote_text: str, clock_str: str = "") -> str:
    import io, textwrap
    from datetime import datetime
    from PIL import Image, ImageDraw

    if not clock_str:
        clock_str = datetime.now().strftime("%H:%M")

    clean_sender = (sender_name or "User")[:26]
    raw_lines = []
    for para in str(quote_text or "").splitlines() or [""]:
        wrapped = textwrap.wrap(para, width=34) or [""]
        raw_lines.extend(wrapped)
    raw_lines = raw_lines[:18]

    f_status = _load_ui_font(26, bold=True)
    f_name = _load_ui_font(30, bold=True)
    f_sub = _load_ui_font(21, bold=False)
    f_body = _load_ui_font(31, bold=False)
    f_time = _load_ui_font(20, bold=False)

    line_h = 42
    bubble_h = max(110, len(raw_lines) * line_h + 68)
    W = 900
    H = max(560, 290 + bubble_h + 150)

    img = Image.new("RGB", (W, H), (11, 20, 26))
    draw = ImageDraw.Draw(img)

    draw.rectangle([0, 0, W, 64], fill=(17, 27, 33))
    draw.text((42, 18), clock_str, fill=(245, 245, 245), font=f_status)
    for i, bh in enumerate([10, 15, 20, 25]):
        bx = W - 210 + i * 10
        draw.rectangle([bx, 42 - bh, bx + 6, 42], fill=(245, 245, 245))
    draw.text((W - 160, 18), "5G", fill=(245, 245, 245), font=f_sub)
    draw.rounded_rectangle([W - 108, 20, W - 46, 44], radius=6, outline=(245, 245, 245), width=2)
    draw.rectangle([W - 104, 24, W - 56, 40], fill=(52, 199, 89))
    draw.rectangle([W - 44, 27, W - 40, 37], fill=(245, 245, 245))

    draw.rectangle([0, 64, W, 154], fill=(24, 34, 41))
    draw.text((28, 90), "‹", fill=(83, 189, 235), font=_load_ui_font(44, bold=True))
    draw.ellipse([74, 78, 138, 142], fill=(0, 168, 132))
    initial = (clean_sender[0] if clean_sender else "U").upper()
    draw.text((95, 92), initial, fill=(255, 255, 255), font=f_name)
    draw.text((156, 82), clean_sender, fill=(233, 237, 239), font=f_name)
    draw.text((156, 118), "online", fill=(134, 150, 160), font=f_sub)

    bx1, by1 = 44, 200
    bx2, by2 = W - 110, 200 + bubble_h
    draw.rounded_rectangle([bx1, by1, bx2, by2], radius=26, fill=(32, 44, 51))
    draw.polygon([(bx1, by1 + 14), (bx1 - 14, by1 + 14), (bx1, by1 + 32)], fill=(32, 44, 51))

    ty = by1 + 24
    for ln in raw_lines:
        draw.text((bx1 + 26, ty), ln, fill=(233, 237, 239), font=f_body)
        ty += line_h

    draw.text((bx2 - 125, by2 - 34), f"{clock_str} ✓✓", fill=(83, 189, 235), font=f_time)

    iy = H - 88
    draw.rectangle([0, iy - 14, W, H], fill=(24, 34, 41))
    draw.text((28, iy + 6), "+", fill=(83, 189, 235), font=_load_ui_font(38, bold=True))
    draw.rounded_rectangle([76, iy + 2, W - 130, iy + 56], radius=26, fill=(42, 57, 66))
    draw.text((102, iy + 15), "Ketik pesan...", fill=(134, 150, 160), font=f_sub)
    draw.ellipse([W - 106, iy + 2, W - 52, iy + 56], fill=(0, 168, 132))

    out = io.BytesIO()
    img.save(out, format="PNG")
    return base64.b64encode(out.getvalue()).decode("ascii")


def render_fakecall_image(caller_name: str, call_mode: str = "voice") -> str:
    import io
    from PIL import Image, ImageDraw

    W, H = 720, 1360
    img = Image.new("RGB", (W, H), (14, 24, 29))
    draw = ImageDraw.Draw(img)

    for r in range(520, 40, -12):
        shade = int(14 + (520 - r) * 0.045)
        draw.ellipse([W // 2 - r, 380 - r, W // 2 + r, 380 + r], fill=(shade, shade + 16, shade + 20))

    f_enc = _load_ui_font(22, bold=False)
    f_name = _load_ui_font(44, bold=True)
    f_sub = _load_ui_font(26, bold=False)
    f_init = _load_ui_font(96, bold=True)
    f_btn = _load_ui_font(22, bold=True)

    draw.text((185, 70), "🔒 Terenkripsi secara end-to-end", fill=(160, 178, 186), font=f_enc)

    cx, cy = W // 2, 360
    draw.ellipse([cx - 132, cy - 132, cx + 132, cy + 132], outline=(0, 168, 132), width=4)
    draw.ellipse([cx - 116, cy - 116, cx + 116, cy + 116], fill=(31, 49, 58))
    clean_name = (caller_name or "Unknown")[:22]
    init_char = (clean_name[0] if clean_name else "U").upper()
    draw.text((cx - 34, cy - 54), init_char, fill=(235, 242, 245), font=f_init)

    bbox = draw.textbbox((0, 0), clean_name, font=f_name)
    tw = bbox[2] - bbox[0]
    draw.text(((W - tw) // 2, 535), clean_name, fill=(245, 248, 250), font=f_name)

    sub_txt = "Panggilan video WhatsApp..." if "vid" in call_mode.lower() else "Panggilan suara WhatsApp..."
    sbbox = draw.textbbox((0, 0), sub_txt, font=f_sub)
    sw = sbbox[2] - sbbox[0]
    draw.text(((W - sw) // 2, 602), sub_txt, fill=(154, 174, 182), font=f_sub)

    by = H - 230
    draw.ellipse([135, by, 255, by + 120], fill=(234, 67, 53))
    draw.line([(175, by + 40), (215, by + 80)], fill=(255, 255, 255), width=7)
    draw.line([(215, by + 40), (175, by + 80)], fill=(255, 255, 255), width=7)
    draw.text((164, by + 136), "Tolak", fill=(220, 226, 230), font=f_btn)

    draw.ellipse([W - 255, by, W - 135, by + 120], fill=(37, 211, 102))
    draw.line([(W - 216, by + 62), (W - 198, by + 80)], fill=(255, 255, 255), width=7)
    draw.line([(W - 198, by + 80), (W - 168, by + 44)], fill=(255, 255, 255), width=7)
    draw.text((W - 232, by + 136), "Terima", fill=(220, 226, 230), font=f_btn)

    out = io.BytesIO()
    img.save(out, format="PNG")
    return base64.b64encode(out.getvalue()).decode("ascii")


def build_emojimix_webp(e1: str, e2: str) -> str:
    import io, urllib.request
    from concurrent.futures import ThreadPoolExecutor
    from PIL import Image, ImageDraw

    def to_codes(em: str):
        return "-".join(f"u{ord(ch):x}" for ch in em if ord(ch) != 0xFE0F)

    def to_twemoji_hex(em: str):
        return "-".join(f"{ord(ch):x}" for ch in em if ord(ch) != 0xFE0F)

    c1, c2 = to_codes(e1.strip()), to_codes(e2.strip())
    revs = [
        "20201001", "20210218", "20210521", "20210831", "20211115",
        "20220110", "20220203", "20220406", "20220506", "20220815",
        "20221101", "20230126", "20230301", "20230418", "20230803",
        "20231113", "20240206", "20240501"
    ]
    urls = []
    for r in revs:
        urls.append(f"https://www.gstatic.com/android/keyboard/emojikitchen/{r}/{c1}/{c1}_{c2}.png")
        urls.append(f"https://www.gstatic.com/android/keyboard/emojikitchen/{r}/{c2}/{c2}_{c1}.png")

    def try_fetch(u: str):
        try:
            req = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=4) as resp:
                if resp.status == 200:
                    return resp.read()
        except Exception:
            return None
        return None

    png_data = None
    with ThreadPoolExecutor(max_workers=10) as ex:
        for res in ex.map(try_fetch, urls):
            if res:
                png_data = res
                break

    if png_data:
        im = Image.open(io.BytesIO(png_data)).convert("RGBA")
        im.thumbnail((512, 512), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
        canvas.paste(im, ((512 - im.width) // 2, (512 - im.height) // 2), im)
    else:
        # Cadangan: gabungkan 2 ikon Twemoji HD berdampingan jika kombinasi belum tersedia di Emoji Kitchen
        canvas = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
        t1 = try_fetch(f"https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/{to_twemoji_hex(e1.strip())}.png")
        t2 = try_fetch(f"https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/{to_twemoji_hex(e2.strip())}.png")
        if t1 and t2:
            im1 = Image.open(io.BytesIO(t1)).convert("RGBA").resize((240, 240), Image.Resampling.LANCZOS)
            im2 = Image.open(io.BytesIO(t2)).convert("RGBA").resize((240, 240), Image.Resampling.LANCZOS)
            canvas.paste(im1, (24, 136), im1)
            canvas.paste(im2, (248, 136), im2)
        else:
            draw = ImageDraw.Draw(canvas)
            draw.rounded_rectangle([36, 96, 476, 416], radius=72, fill=(32, 44, 51, 235), outline=(0, 168, 132, 255), width=6)
            draw.text((110, 200), f"{e1} + {e2}", fill=(255, 255, 255), font=_load_ui_font(96, bold=True))

    out = io.BytesIO()
    canvas.save(out, format="WEBP", quality=92, method=6)
    return base64.b64encode(out.getvalue()).decode("ascii")


TOXIC_REGEX = re.compile(
    r"\b(anjing|anjir|anjg|bangsat|bgst|kontol|kntl|memek|mmk|ngentot|ngtd|jancok|jancuk|cok|goblok|gblk|tolol|bego|asu|bajingan|keparat|perek|pelacur|lonte|babi|monyet|fuck|shit|bitch|asshole)\b",
    re.IGNORECASE,
)


def check_realtime_security(c: NewClient, ev, text: str, chat_jid: str, sender_jid: str, is_group: bool) -> bool:
    if not text or not sender_jid or not chat_jid:
        return False

    # Abaikan pesan peringatan sistem dari bot sendiri
    if text.startswith(("🛡️ *[ANTI-", "🚨 *[ANTI-")):
        return False

    msg_id = str(getattr(ev.Info, "ID", "") or "")
    is_from_me = bool(getattr(getattr(ev.Info, "MessageSource", None), "IsFromMe", False))

    # 1. Anti-Bug / Anti-Virtex (Global & Group)
    bug_on = is_security_enabled(chat_jid, "antibug") or (is_group and is_security_enabled(chat_jid, "antibuggroup"))
    if bug_on:
        zw_count = len(re.findall(r"[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]", text))
        if len(text) > 3500 or zw_count > 55:
            print(f"[SECURITY] Anti-Bug triggered chat={chat_jid} sender={sender_jid}", flush=True)
            try_revoke_msg(c, chat_jid, sender_jid, msg_id, is_from_me=is_from_me, is_group=is_group)
            from neonize.proto.waE2E.WAWebProtobufsE2E_pb2 import Message
            c.send_message(parse_jid(chat_jid), Message(conversation="🛡️ *[ANTI-BUG]* Pesan berpotensi crash/virtex dihapus!"))
            if is_group and not is_from_me:
                try:
                    manage_group_participant(c, chat_jid, sender_jid, "remove")
                except Exception:
                    pass
            return True

    if not is_group:
        return False

    # 2. Anti-Spam Group (>= 5 pesan dalam 6 detik)
    if is_security_enabled(chat_jid, "antispamgroup"):
        now_ts = time.time()
        key = (chat_jid, sender_jid)
        hist = [t for t in _spam_tracker.get(key, []) if now_ts - t <= 6.0]
        hist.append(now_ts)
        _spam_tracker[key] = hist
        if len(hist) >= 5:
            _spam_tracker[key] = []
            print(f"[SECURITY] Anti-Spam triggered chat={chat_jid} sender={sender_jid}", flush=True)
            try_revoke_msg(c, chat_jid, sender_jid, msg_id, is_from_me=is_from_me, is_group=True)
            from neonize.proto.waE2E.WAWebProtobufsE2E_pb2 import Message
            c.send_message(parse_jid(chat_jid), Message(conversation="🛡️ *[ANTI-SPAM GROUP]* Terdeteksi spam chat beruntun, pesan dihapus!"))
            return True

    # 3. Anti-Toxic Group
    if is_security_enabled(chat_jid, "antitoxicgroup") and TOXIC_REGEX.search(text):
        print(f"[SECURITY] Anti-Toxic triggered chat={chat_jid} sender={sender_jid} text={text[:40]}", flush=True)
        try_revoke_msg(c, chat_jid, sender_jid, msg_id, is_from_me=is_from_me, is_group=True)
        wkey = (chat_jid, sender_jid)
        cnt = _toxic_warns.get(wkey, 0) + 1
        _toxic_warns[wkey] = cnt
        from neonize.proto.waE2E.WAWebProtobufsE2E_pb2 import Message
        if cnt >= 3 and not is_from_me:
            _toxic_warns[wkey] = 0
            c.send_message(parse_jid(chat_jid), Message(conversation="🛡️ *[ANTI-TOXIC GROUP]* Batas peringatan (3/3) tercapai. Mengeluarkan pelanggar..."))
            try:
                manage_group_participant(c, chat_jid, sender_jid, "remove")
            except Exception:
                pass
        else:
            if cnt >= 3:
                _toxic_warns[wkey] = 0
            c.send_message(parse_jid(chat_jid), Message(conversation=f"🛡️ *[ANTI-TOXIC GROUP]* Kata kasar terdeteksi & dihapus! Peringatan ({cnt}/3)."))
        return True

    return False
# === END XENIUS 13 FITUR & SECURITY ENGINE ===



def build_sticker_exif_bytes(packname: str, author: str) -> bytes:
    payload = json.dumps(
        {
            "sticker-pack-id": f"com.xenius.sticker.{int(time.time() * 1000)}",
            "sticker-pack-name": packname or "XENIUS AI",
            "sticker-pack-publisher": author or "Bot WhatsApp",
            "emojis": ["✨"],
        },
        ensure_ascii=False,
    ).encode("utf-8")
    header = bytearray([
        0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
        0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
    ])
    header[14:18] = len(payload).to_bytes(4, "little")
    return bytes(header) + payload


def make_static_sticker_webp(img_bytes: bytes, packname: str, author: str) -> str:
    import io
    from PIL import Image, ImageOps

    im = Image.open(io.BytesIO(img_bytes))
    im = ImageOps.exif_transpose(im).convert("RGBA")
    im.thumbnail((512, 512), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    offset = ((512 - im.width) // 2, (512 - im.height) // 2)
    canvas.paste(im, offset, im)

    exif_bytes = build_sticker_exif_bytes(packname, author)
    out = io.BytesIO()
    canvas.save(out, format="WEBP", quality=85, method=4, exif=exif_bytes)
    return base64.b64encode(out.getvalue()).decode("ascii")



# === XENIUS GROUP STATUS (SWGC) ENGINE ===
def _parse_argb_color(color_str: str, default_val: int = 0xFF005C4B) -> int:
    s = str(color_str or "").strip().lower()
    presets = {
        "hijau": 0xFF005C4B,
        "green": 0xFF005C4B,
        "biru": 0xFF1565C0,
        "blue": 0xFF1565C0,
        "merah": 0xFFC62828,
        "red": 0xFFC62828,
        "ungu": 0xFF6A1B9A,
        "purple": 0xFF6A1B9A,
        "hitam": 0xFF111B21,
        "black": 0xFF111B21,
        "emas": 0xFFAD7A00,
        "gold": 0xFFAD7A00,
        "pink": 0xFFAD1457,
    }
    if s in presets:
        return presets[s]
    if s.startswith("#"):
        hex_part = s[1:]
        if len(hex_part) == 6:
            try:
                return int("FF" + hex_part, 16)
            except Exception:
                pass
        elif len(hex_part) == 8:
            try:
                return int(hex_part, 16)
            except Exception:
                pass
    return default_val


def _encode_varint(value: int) -> bytes:
    out = bytearray()
    while value > 0x7F:
        out.append((value & 0x7F) | 0x80)
        value >>= 7
    out.append(value & 0x7F)
    return bytes(out)


def _wrap_group_status_message(inner_msg):
    from neonize.proto.waE2E.WAWebProtobufsE2E_pb2 import Message

    outer = Message()
    fields = Message.DESCRIPTOR.fields_by_name
    if "groupStatusMessageV2" in fields:
        outer.groupStatusMessageV2.message.CopyFrom(inner_msg)
        return outer
    if "groupStatusMessage" in fields:
        outer.groupStatusMessage.message.CopyFrom(inner_msg)
        return outer

    # Fallback wire-level FutureProofMessage pada field 88 (groupStatusMessageV2)
    inner_bytes = inner_msg.SerializeToString()
    fpm_bytes = b"\x0a" + _encode_varint(len(inner_bytes)) + inner_bytes
    wire_bytes = bytes([0xC2, 0x05]) + _encode_varint(len(fpm_bytes)) + fpm_bytes
    outer.ParseFromString(wire_bytes)
    return outer


def send_group_status(
    c: NewClient,
    group_jid_str: str,
    media_type: str = "text",
    text: str = "",
    media_b64: str = "",
    bg_color: str = "",
):
    import io
    from neonize.proto.waE2E.WAWebProtobufsE2E_pb2 import (
        AudioMessage,
        ExtendedTextMessage,
        ImageMessage,
        Message,
        VideoMessage,
    )
    from neonize.utils.enum import MediaType

    g_jid = parse_jid(group_jid_str)
    m_type = (media_type or "text").lower().strip()
    argb = _parse_argb_color(bg_color)
    inner_msg = None

    if m_type in ("image", "sticker") and media_b64:
        raw_bytes = base64.b64decode(media_b64)
        if m_type == "sticker":
            from PIL import Image
            im = Image.open(io.BytesIO(raw_bytes)).convert("RGBA")
            bg = Image.new("RGBA", im.size, (17, 27, 33, 255))
            bg.paste(im, (0, 0), im)
            buf = io.BytesIO()
            bg.convert("RGB").save(buf, format="PNG")
            raw_bytes = buf.getvalue()

        try:
            built = c.build_image_message(raw_bytes, caption=text or "")
            if built and built.HasField("imageMessage"):
                inner_msg = built
        except Exception as e:
            print(f"[SWGC BUILD IMG WARN] {e}", flush=True)

        if inner_msg is None:
            up = c.upload(raw_bytes, MediaType.MediaImage)
            im_msg = ImageMessage()
            set_proto_field(im_msg, ["URL", "url"], getattr(up, "url", None) or getattr(up, "URL", ""))
            set_proto_field(im_msg, ["directPath", "direct_path"], getattr(up, "direct_path", None) or getattr(up, "DirectPath", ""))
            set_proto_field(im_msg, ["mediaKey", "media_key"], getattr(up, "media_key", None) or getattr(up, "MediaKey", b""))
            set_proto_field(im_msg, ["fileEncSHA256", "file_enc_sha256", "fileEncSha256"], getattr(up, "file_enc_sha256", None) or getattr(up, "FileEncSHA256", b""))
            set_proto_field(im_msg, ["fileSHA256", "file_sha256", "fileSha256"], getattr(up, "file_sha256", None) or getattr(up, "FileSHA256", b""))
            set_proto_field(im_msg, ["fileLength", "file_length"], getattr(up, "file_length", None) or getattr(up, "FileLength", len(raw_bytes)))
            set_proto_field(im_msg, ["mimetype"], "image/jpeg")
            if text:
                set_proto_field(im_msg, ["caption"], text)
            inner_msg = Message(imageMessage=im_msg)

    elif m_type == "video" and media_b64:
        raw_bytes = base64.b64decode(media_b64)
        try:
            built = c.build_video_message(raw_bytes, caption=text or "")
            if built and built.HasField("videoMessage"):
                inner_msg = built
        except Exception as e:
            print(f"[SWGC BUILD VID WARN] {e}", flush=True)

        if inner_msg is None:
            up = c.upload(raw_bytes, MediaType.MediaVideo)
            vid_msg = VideoMessage()
            set_proto_field(vid_msg, ["URL", "url"], getattr(up, "url", None) or getattr(up, "URL", ""))
            set_proto_field(vid_msg, ["directPath", "direct_path"], getattr(up, "direct_path", None) or getattr(up, "DirectPath", ""))
            set_proto_field(vid_msg, ["mediaKey", "media_key"], getattr(up, "media_key", None) or getattr(up, "MediaKey", b""))
            set_proto_field(vid_msg, ["fileEncSHA256", "file_enc_sha256", "fileEncSha256"], getattr(up, "file_enc_sha256", None) or getattr(up, "FileEncSHA256", b""))
            set_proto_field(vid_msg, ["fileSHA256", "file_sha256", "fileSha256"], getattr(up, "file_sha256", None) or getattr(up, "FileSHA256", b""))
            set_proto_field(vid_msg, ["fileLength", "file_length"], getattr(up, "file_length", None) or getattr(up, "FileLength", len(raw_bytes)))
            set_proto_field(vid_msg, ["mimetype"], "video/mp4")
            if text:
                set_proto_field(vid_msg, ["caption"], text)
            inner_msg = Message(videoMessage=vid_msg)

    elif m_type == "audio" and media_b64:
        raw_bytes = base64.b64decode(media_b64)
        try:
            built = c.build_audio_message(raw_bytes, ptt=True)
            if built and built.HasField("audioMessage"):
                set_proto_field(built.audioMessage, ["backgroundArgb", "background_argb"], argb)
                inner_msg = built
        except Exception as e:
            print(f"[SWGC BUILD AUD WARN] {e}", flush=True)

        if inner_msg is None:
            up = c.upload(raw_bytes, MediaType.MediaAudio)
            aud_msg = AudioMessage()
            set_proto_field(aud_msg, ["URL", "url"], getattr(up, "url", None) or getattr(up, "URL", ""))
            set_proto_field(aud_msg, ["directPath", "direct_path"], getattr(up, "direct_path", None) or getattr(up, "DirectPath", ""))
            set_proto_field(aud_msg, ["mediaKey", "media_key"], getattr(up, "media_key", None) or getattr(up, "MediaKey", b""))
            set_proto_field(aud_msg, ["fileEncSHA256", "file_enc_sha256", "fileEncSha256"], getattr(up, "file_enc_sha256", None) or getattr(up, "FileEncSHA256", b""))
            set_proto_field(aud_msg, ["fileSHA256", "file_sha256", "fileSha256"], getattr(up, "file_sha256", None) or getattr(up, "FileSHA256", b""))
            set_proto_field(aud_msg, ["fileLength", "file_length"], getattr(up, "file_length", None) or getattr(up, "FileLength", len(raw_bytes)))
            set_proto_field(aud_msg, ["mimetype"], "audio/ogg; codecs=opus")
            set_proto_field(aud_msg, ["ptt"], True)
            set_proto_field(aud_msg, ["backgroundArgb", "background_argb"], argb)
            inner_msg = Message(audioMessage=aud_msg)

    else:
        ext = ExtendedTextMessage()
        set_proto_field(ext, ["text"], text or "Status Grup")
        set_proto_field(ext, ["backgroundArgb", "background_argb"], argb)
        set_proto_field(ext, ["font"], 0)
        set_proto_field(ext, ["previewType"], 0)
        inner_msg = Message(extendedTextMessage=ext)

    outer_msg = _wrap_group_status_message(inner_msg)
    res = c.send_message(g_jid, outer_msg)
    print(f"[SWGC SENT] group={group_jid_str} type={m_type}", flush=True)
    return res
# === END XENIUS GROUP STATUS (SWGC) ENGINE ===


def execute_wa_action(payload: dict):
    act = payload.get("action")
    jid_str = payload.get("jid", "")
    target = parse_jid(jid_str)

    if act == "groupSettingUpdate":
        setting = payload.get("setting")
        if setting == "announcement":
            client.set_group_announce(target, True)
        elif setting == "not_announcement":
            client.set_group_announce(target, False)
        elif setting == "locked":
            client.set_group_locked(target, True)
        elif setting == "unlocked":
            client.set_group_locked(target, False)
        return {"ok": True}

    if act == "groupParticipantsUpdate":
        op_map = {
            "add": ParticipantChange.ADD,
            "remove": ParticipantChange.REMOVE,
            "promote": ParticipantChange.PROMOTE,
            "demote": ParticipantChange.DEMOTE,
        }
        change = op_map.get(payload.get("operation"))
        if not change:
            raise ValueError(f"Operasi tidak dikenal: {payload.get('operation')}")
        members = [parse_jid(p) for p in payload.get("participants", []) if p]
        client.update_group_participants(target, members, change)
        group_cache.pop(jid_str, None)
        return {"ok": True}

    if act == "groupUpdateSubject":
        client.set_group_name(target, str(payload.get("subject", "")))
        return {"ok": True}

    if act == "groupUpdateDescription":
        desc = str(payload.get("description", ""))
        if hasattr(client, "set_group_description"):
            client.set_group_description(target, desc)
        else:
            client.set_group_topic(target, "", "", desc)
        return {"ok": True}

    if act == "groupInviteCode":
        link = client.get_group_invite_link(target, reset=False) or ""
        code = link.replace("https://chat.whatsapp.com/", "").strip()
        return {"ok": True, "code": code}

    if act == "groupRevokeInvite":
        link = client.get_group_invite_link(target, reset=True) or ""
        code = link.replace("https://chat.whatsapp.com/", "").strip()
        return {"ok": True, "code": code}

    if act == "groupLeave":
        client.leave_group(target)
        return {"ok": True}

    if act == "removeBg":
        raw_b64 = payload.get("imageBase64") or ""
        if not raw_b64:
            raise ValueError("Data gambar kosong.")
        return process_remove_bg(base64.b64decode(raw_b64), model_name=payload.get("model") or "isnet-anime")

    if act == "sendText":
        from neonize.proto.waE2E.WAWebProtobufsE2E_pb2 import Message
        jid = payload.get("jid") or ""
        text = payload.get("text") or ""
        target = parse_jid(jid)
        res = c.send_message(target, Message(conversation=text))
        msg_id = (
            getattr(res, "ID", None)
            or getattr(res, "id", None)
            or getattr(getattr(res, "key", None), "id", "")
        )
        print(f"[DOCK ANIM START] id={msg_id}", flush=True)
        return {"ok": True, "id": str(msg_id)}

    if act == "editText":
        from neonize.proto.waE2E.WAWebProtobufsE2E_pb2 import Message
        jid = payload.get("jid") or ""
        msg_id = str(payload.get("id") or "")
        text = payload.get("text") or ""
        target = parse_jid(jid)
        try:
            c.edit_message(target, msg_id, Message(conversation=text))
        except Exception:
            from neonize.proto.waCommon.WAWebProtobufsCommon_pb2 import MessageKey
            from neonize.proto.waE2E.WAWebProtobufsE2E_pb2 import ProtocolMessage
            pm = ProtocolMessage(
                key=MessageKey(remoteJID=jid, fromMe=True, ID=msg_id),
                type=ProtocolMessage.Type.MESSAGE_EDIT,
                editedMessage=Message(conversation=text),
                timestampMs=int(time.time() * 1000),
            )
            c.send_message(target, Message(protocolMessage=pm))
        return {"ok": True}

    if act == "groupParticipants":
        g_jid = payload.get("groupJid") or ""
        u_jid = payload.get("userJid") or ""
        mode = payload.get("mode") or "promote"
        manage_group_participant(client, g_jid, u_jid, mode)
        return {"ok": True}

    if act == "hdImage":
        raw_b64 = payload.get("imageBase64") or ""
        if not raw_b64:
            raise ValueError("Gambar tidak ditemukan.")
        return {"ok": True, "pngBase64": enhance_hd_image(base64.b64decode(raw_b64))}

    if act == "makeIqc":
        return {
            "ok": True,
            "pngBase64": render_iqc_image(
                payload.get("sender") or "User",
                payload.get("text") or "",
                payload.get("clock") or "",
            ),
        }

    if act == "makeFakeCall":
        return {
            "ok": True,
            "pngBase64": render_fakecall_image(
                payload.get("name") or "Unknown",
                payload.get("mode") or "voice",
            ),
        }

    if act == "emojiMix":
        return {
            "ok": True,
            "webpBase64": build_emojimix_webp(
                payload.get("e1") or "😭",
                payload.get("e2") or "🤣",
            ),
        }

    if act == "makeSticker":
        raw_b64 = payload.get("imageBase64") or ""
        if not raw_b64:
            raise ValueError("Gambar tidak ditemukan.")
        return {
            "ok": True,
            "webpBase64": make_static_sticker_webp(
                base64.b64decode(raw_b64),
                payload.get("packname") or "XENIUS AI",
                payload.get("author") or "Bot WhatsApp",
            ),
        }

    if act == "sendGroupStatus":
        g_jid = payload.get("groupJid") or ""
        if not g_jid.endswith("@g.us"):
            raise ValueError("Target harus berupa ID grup (@g.us).")
        send_group_status(
            client,
            g_jid,
            media_type=payload.get("mediaType") or "text",
            text=payload.get("text") or "",
            media_b64=payload.get("mediaBase64") or "",
            bg_color=payload.get("bgColor") or "",
        )
        return {"ok": True}

    if act == "deleteMessage":
        key = payload.get("key") or {}
        msg_id = key.get("id", "")
        sender_str = key.get("participant") or jid_str
        if msg_id:
            client.revoke_message(target, parse_jid(sender_str), msg_id)
        return {"ok": True}

    return {"ok": True}


class ActionHandler(BaseHTTPRequestHandler):
    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length).decode("utf-8") if length else "{}"
        try:
            payload = json.loads(raw)
            res = execute_wa_action(payload)
            body = json.dumps(res).encode("utf-8")
            self.send_response(200)
        except Exception as e:
            print(f"[ACTION ERROR] {e}", flush=True)
            body = json.dumps({"ok": False, "error": str(e)}).encode("utf-8")
            self.send_response(500)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        return


def start_action_server():
    srv = ThreadingHTTPServer(("127.0.0.1", ACTION_PORT), ActionHandler)
    srv.serve_forever()


def get_group_context(c: NewClient, chat_jid, chat_str: str, sender_ids: set, is_from_me: bool):
    bot_ids = get_bot_ids(c)
    bot_jid = next((x for x in bot_ids if x.endswith("@s.whatsapp.net")), f"{PHONE_NUMBER}@s.whatsapp.net")
    bot_lid = next((x for x in bot_ids if x.endswith("@lid")), "")

    if not chat_str.endswith("@g.us"):
        return {
            "isGroup": False,
            "isAdmin": False,
            "isBotAdmin": False,
            "botJid": bot_jid,
            "botLid": bot_lid,
            "adminIds": [],
            "participants": [],
        }

    now = time.time()
    cached = group_cache.get(chat_str)
    if cached and (now - cached["ts"] < CACHE_TTL):
        participants = cached["participants"]
    else:
        participants = []
        try:
            ginfo = c.get_group_info(chat_jid)
            for p in getattr(ginfo, "Participants", []):
                p_jid = jid_to_str(getattr(p, "JID", None))
                p_lid = jid_to_str(getattr(p, "LID", None))
                p_num = jid_to_str(getattr(p, "PhoneNumber", None))
                is_adm = bool(getattr(p, "IsAdmin", False) or getattr(p, "IsSuperAdmin", False))
                all_p_ids = [x for x in (p_jid, p_lid, p_num) if x]
                if all_p_ids:
                    participants.append({
                        "id": p_lid or p_jid or p_num,
                        "jid": p_num or (p_jid if p_jid.endswith("@s.whatsapp.net") else ""),
                        "lid": p_lid or (p_jid if p_jid.endswith("@lid") else ""),
                        "allIds": all_p_ids,
                        "admin": "admin" if is_adm else None,
                        "isAdmin": is_adm,
                    })
            if participants:
                group_cache[chat_str] = {"ts": now, "participants": participants}
        except Exception as e:
            print(f"[GROUP INFO WARN] {e}", flush=True)

    admin_ids = set()
    for p in participants:
        if p["isAdmin"]:
            admin_ids.update(p.get("allIds", []))

    if is_from_me:
        sender_ids = sender_ids | bot_ids

    is_bot_admin = bool(bot_ids & admin_ids)
    is_sender_admin = bool((sender_ids & admin_ids) or (is_from_me and is_bot_admin))

    if is_sender_admin:
        admin_ids.update(sender_ids)
    if is_bot_admin:
        admin_ids.update(bot_ids)

    return {
        "isGroup": True,
        "isAdmin": is_sender_admin,
        "isBotAdmin": is_bot_admin,
        "botJid": bot_jid,
        "botLid": bot_lid,
        "adminIds": list(admin_ids),
        "participants": participants,
    }


def unwrap_message(msg):
    if not msg:
        return None
    for wrapper in ("ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2", "viewOnceMessageV2Extension", "documentWithCaptionMessage", "deviceSentMessage"):
        if msg.HasField(wrapper):
            sub = getattr(msg, wrapper)
            if sub.HasField("message"):
                return unwrap_message(sub.message)
    if msg.HasField("editedMessage") and msg.editedMessage.HasField("message"):
        return unwrap_message(msg.editedMessage.message)
    return msg


def extract_text(msg) -> str:
    msg = unwrap_message(msg)
    if not msg:
        return ""
    if msg.conversation:
        return msg.conversation
    if msg.HasField("extendedTextMessage") and msg.extendedTextMessage.text:
        return msg.extendedTextMessage.text
    if msg.HasField("imageMessage") and msg.imageMessage.caption:
        return msg.imageMessage.caption
    if msg.HasField("videoMessage") and msg.videoMessage.caption:
        return msg.videoMessage.caption
    if msg.HasField("documentMessage") and msg.documentMessage.caption:
        return msg.documentMessage.caption
    return ""


def inspect_webp_riff(data: bytes) -> dict:
    if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        return {"valid": False, "size": len(data)}
    pos = 12
    chunks = []
    exif_json = ""
    while pos + 8 <= len(data):
        fourcc = data[pos:pos+4].decode("latin1", errors="replace")
        csize = int.from_bytes(data[pos+4:pos+8], "little")
        payload = data[pos+8:pos+8+csize]
        chunks.append(f"{fourcc}({csize}B)")
        if fourcc == "EXIF":
            idx = payload.find(b"{")
            if idx != -1:
                exif_json = payload[idx:].rstrip(b"\x00").decode("utf-8", errors="replace")
        pos += 8 + csize + (csize % 2)
    return {"valid": True, "size": len(data), "chunks": chunks, "exif": exif_json}


def inspect_media_container(msg):
    msg = unwrap_message(msg)
    if not msg:
        return None
    if msg.HasField("stickerMessage"):
        size = int(getattr(msg.stickerMessage, "fileLength", 0) or 0)
        msg_fields = [f.name for f, _ in msg.ListFields()]
        proto_fields = {"_msgFields": msg_fields}
        for fdesc, fval in msg.stickerMessage.ListFields():
            if fdesc.name == "contextInfo":
                ctx_fields = {}
                for cf, cv in fval.ListFields():
                    ctx_fields[cf.name] = f"<bytes:{len(cv)}>" if isinstance(cv, (bytes, bytearray)) else str(cv)[:100]
                proto_fields["contextInfo"] = ctx_fields
            elif isinstance(fval, (bytes, bytearray)):
                proto_fields[fdesc.name] = f"<bytes:{len(fval)}>"
            else:
                proto_fields[fdesc.name] = str(fval)[:120]
        proto_fields["_allSchemaFields"] = [f.name for f in msg.stickerMessage.DESCRIPTOR.fields]
        return {"type": "sticker", "seconds": 0, "ptt": False, "size": size, "container": msg, "proto": proto_fields}
    if False and msg.HasField("stickerMessage"):
        size = int(getattr(msg.stickerMessage, "fileLength", 0) or 0)
        proto_fields = {}
        for fdesc, fval in msg.stickerMessage.ListFields():
            if isinstance(fval, (bytes, bytearray)):
                proto_fields[fdesc.name] = f"<bytes:{len(fval)}>"
            elif fdesc.name == "contextInfo":
                proto_fields[fdesc.name] = "<contextInfo>"
            else:
                proto_fields[fdesc.name] = str(fval)[:120]
        return {"type": "sticker", "seconds": 0, "ptt": False, "size": size, "container": msg, "proto": proto_fields}
    if msg.HasField("imageMessage"):
        size = int(getattr(msg.imageMessage, "fileLength", 0) or 0)
        return {"type": "image", "seconds": 0, "ptt": False, "size": size, "container": msg}
    if msg.HasField("videoMessage"):
        size = int(getattr(msg.videoMessage, "fileLength", 0) or 0)
        sec = int(getattr(msg.videoMessage, "seconds", 0) or 0)
        return {"type": "video", "seconds": sec, "ptt": False, "size": size, "container": msg}
    if msg.HasField("ptvMessage"):
        size = int(getattr(msg.ptvMessage, "fileLength", 0) or 0)
        sec = int(getattr(msg.ptvMessage, "seconds", 0) or 0)
        return {"type": "video", "seconds": sec, "ptt": False, "size": size, "container": msg}
    if msg.HasField("audioMessage"):
        size = int(getattr(msg.audioMessage, "fileLength", 0) or 0)
        sec = int(getattr(msg.audioMessage, "seconds", 0) or 0)
        ptt = bool(getattr(msg.audioMessage, "ptt", False))
        return {"type": "audio", "seconds": sec, "ptt": ptt, "size": size, "container": msg}
    return None


def extract_attached_media(c: NewClient, raw_msg, text: str):
    cmd_hint = text.lower()
    needs_media = any(k in cmd_hint for k in ("audiosticker", "asticker", "stikeraudio", "saudio", "s", "sticker", "stiker", "sgif", "stickergif", "stikergif", "swm", "wm", "toimg", "tomp3", "removebg", "rmbg", "nobg", "hapusbg", "removebackground", "hd", "remini", "upscale", "jernih", "swgc", "upswgc", "statusgc", "groupstatus", "swgrup", "hd", "remini", "upscale", "jernih"))
    if not needs_media:
        return None

    msg = unwrap_message(raw_msg)
    if not msg:
        return None

    info = inspect_media_container(msg)
    is_quoted = False

    if not info:
        for _, sub in msg.ListFields():
            if hasattr(sub, "HasField") and sub.HasField("contextInfo"):
                if sub.contextInfo.HasField("quotedMessage"):
                    info = inspect_media_container(sub.contextInfo.quotedMessage)
                    if info:
                        is_quoted = True
                        break

    if not info:
        return None
    if info["size"] and info["size"] > MAX_MEDIA_BYTES:
        return {"type": info["type"], "tooLarge": True, "seconds": info["seconds"], "ptt": info["ptt"], "isQuoted": is_quoted}

    try:
        raw_bytes = c.download_any(info["container"])
        if not raw_bytes:
            print("[MEDIA WARN] download_any kosong", flush=True)
            return None
        print(f"[MEDIA] type={info['type']} quoted={is_quoted} bytes={len(raw_bytes)} sec={info['seconds']}", flush=True)
        if info["type"] == "sticker":
            riff_info = inspect_webp_riff(raw_bytes)
            print(f"[STICKER INSPECT] proto={info.get('proto')} riff={riff_info}", flush=True)
            return {
                "type": "sticker",
                "riff": riff_info,
                "proto": info.get("proto", {}),
                "isQuoted": is_quoted,
            }
        if info["type"] == "sticker":
            riff_info = inspect_webp_riff(raw_bytes)
            print(f"[STICKER INSPECT] proto={info.get('proto')} riff={riff_info}", flush=True)
            return {
                "type": "sticker",
                "riff": riff_info,
                "proto": info.get("proto", {}),
                "isQuoted": is_quoted,
            }
        if info["type"] == "sticker":
            riff_info = inspect_webp_riff(raw_bytes)
            print(f"[STICKER INSPECT] proto={info.get('proto')} riff={riff_info}", flush=True)
            return {
                "type": "sticker",
                "riff": riff_info,
                "proto": info.get("proto", {}),
                "isQuoted": is_quoted,
            }
        return {
            "type": info["type"],
            "base64": base64.b64encode(raw_bytes).decode("ascii"),
            "seconds": info["seconds"],
            "ptt": info["ptt"],
            "isQuoted": is_quoted,
        }
    except Exception as e:
        print(f"[MEDIA DOWNLOAD WARN] {e}", flush=True)
        return None


def request_pairing():
    time.sleep(3)
    for attempt in range(1, 5):
        try:
            code = client.PairPhone(PHONE_NUMBER, show_push_notification=True)
            if code:
                print(f"\n[PAIRING CODE XENIUS AI] : {code}\n", flush=True)
            return
        except Exception as e:
            print(f"[PAIRING RETRY {attempt}/4] Menunggu socket siap ({e})...", flush=True)
            time.sleep(3)


@client.event(ConnectedEv)
def on_connected(c: NewClient, _: ConnectedEv):
    print("\n[ONLINE] XENIUS AI Python (neonize) terhubung!\n", flush=True)


@client.event(StreamReplacedEv)
def on_replaced(c: NewClient, _: StreamReplacedEv):
    print("\n[REPLACED] Sesi diambil alih proses lain, menutup...\n", flush=True)
    os._exit(0)


def set_proto_field(msg_obj, candidates, value):
    if value is None:
        return
    fields = msg_obj.DESCRIPTOR.fields_by_name
    for name in candidates:
        if name in fields:
            setattr(msg_obj, name, value)
            return



def send_webp_sticker(c: NewClient, target, webp_bytes: bytes, audio_bytes: bytes = None, audio_seconds: int = 1, audio_mime: str = "audio/ogg; codecs=opus"):
    from neonize.proto.waE2E.WAWebProtobufsE2E_pb2 import AudioMessage, Message, StickerMessage
    from neonize.utils.enum import MediaType

    try:
        up = c.upload(webp_bytes, MediaType.MediaImage)
    except TypeError:
        up = c.upload(webp_bytes)

    is_anim = (b"ANIM" in webp_bytes) or (b"ANMF" in webp_bytes)
    st = StickerMessage()

    set_proto_field(st, ["URL", "url"], getattr(up, "url", None) or getattr(up, "URL", ""))
    set_proto_field(st, ["directPath", "direct_path"], getattr(up, "direct_path", None) or getattr(up, "DirectPath", ""))
    set_proto_field(st, ["mediaKey", "media_key"], getattr(up, "media_key", None) or getattr(up, "MediaKey", b""))
    set_proto_field(st, ["fileEncSHA256", "file_enc_sha256", "fileEncSha256"], getattr(up, "file_enc_sha256", None) or getattr(up, "FileEncSHA256", b""))
    set_proto_field(st, ["fileSHA256", "file_sha256", "fileSha256"], getattr(up, "file_sha256", None) or getattr(up, "FileSHA256", b""))
    set_proto_field(st, ["fileLength", "file_length"], getattr(up, "file_length", None) or getattr(up, "FileLength", len(webp_bytes)))
    set_proto_field(st, ["mediaKeyTimestamp", "media_key_timestamp"], int(time.time()))
    set_proto_field(st, ["stickerSentTS", "sticker_sent_ts"], int(time.time() * 1000))
    set_proto_field(st, ["mimetype"], "image/webp")
    set_proto_field(st, ["isAnimated", "is_animated"], is_anim)
    set_proto_field(st, ["width"], 512)
    set_proto_field(st, ["height"], 512)

    if audio_bytes and "audioMessage" in st.DESCRIPTOR.fields_by_name:
        final_mime = "audio/ogg; codecs=opus" if b"OpusHead" in audio_bytes else (audio_mime or "audio/mp4")
        built_ok = False
        try:
            built_msg = c.build_audio_message(audio_bytes, ptt=False)
            if built_msg and built_msg.HasField("audioMessage"):
                st.audioMessage.CopyFrom(built_msg.audioMessage)
                set_proto_field(st.audioMessage, ["mimetype"], final_mime)
                set_proto_field(st.audioMessage, ["ptt"], False)
                if getattr(st.audioMessage, "seconds", 0) <= 0:
                    set_proto_field(st.audioMessage, ["seconds"], max(1, int(audio_seconds or 1)))
                built_ok = True
        except Exception as e:
            print(f"[BUILD AUDIO WARN] {e}", flush=True)

        if not built_ok:
            try:
                up_aud = c.upload(audio_bytes, MediaType.MediaAudio)
            except TypeError:
                up_aud = c.upload(audio_bytes)

            aud = AudioMessage()
            set_proto_field(aud, ["URL", "url"], getattr(up_aud, "url", None) or getattr(up_aud, "URL", ""))
            set_proto_field(aud, ["directPath", "direct_path"], getattr(up_aud, "direct_path", None) or getattr(up_aud, "DirectPath", ""))
            set_proto_field(aud, ["mediaKey", "media_key"], getattr(up_aud, "media_key", None) or getattr(up_aud, "MediaKey", b""))
            set_proto_field(aud, ["fileEncSHA256", "file_enc_sha256", "fileEncSha256"], getattr(up_aud, "file_enc_sha256", None) or getattr(up_aud, "FileEncSHA256", b""))
            set_proto_field(aud, ["fileSHA256", "file_sha256", "fileSha256"], getattr(up_aud, "file_sha256", None) or getattr(up_aud, "FileSHA256", b""))
            set_proto_field(aud, ["fileLength", "file_length"], getattr(up_aud, "file_length", None) or getattr(up_aud, "FileLength", len(audio_bytes)))
            set_proto_field(aud, ["mediaKeyTimestamp", "media_key_timestamp"], int(time.time()))
            set_proto_field(aud, ["mimetype"], final_mime)
            set_proto_field(aud, ["seconds"], max(1, int(audio_seconds or 1)))
            set_proto_field(aud, ["ptt"], False)
            st.audioMessage.CopyFrom(aud)

        print(
            f"[STICKER AUDIO READY] built={built_ok} mime={st.audioMessage.mimetype} "
            f"len={st.audioMessage.fileLength} sec={st.audioMessage.seconds}",
            flush=True,
        )

    return c.send_message(target, Message(stickerMessage=st))


# === XENIUS FLOATING DOCK ANIMATION HOOK ===
_orig_client_send_message = client.send_message


def _extract_proto_text(msg_obj) -> str:
    if isinstance(msg_obj, str):
        return msg_obj
    if getattr(msg_obj, "conversation", ""):
        return msg_obj.conversation
    try:
        if msg_obj.HasField("extendedTextMessage"):
            return msg_obj.extendedTextMessage.text or ""
    except Exception:
        pass
    return ""


def _send_animated_floating_dock(target, raw_text: str):
    import re
    from neonize.proto.waE2E.WAWebProtobufsE2E_pb2 import Message

    m_user = re.search(r"👤\s*([^•\n]+?)\s*•\s*⚡\s*([^│\n]+)", raw_text)
    user_name = (m_user.group(1) if m_user else "User").strip()[:17]
    uptime_str = (m_user.group(2) if m_user else "Aktif").strip()[:11]

    body_idx = raw_text.find("╭─")
    menu_body = raw_text[body_idx:] if body_idx != -1 else "\n".join(raw_text.splitlines()[6:])

    def box_line(txt: str, width: int = 20) -> str:
        s = str(txt)[:width]
        return f"│ {s.ljust(width)} │"

    def make_hud(icon: str, line1: str, line2: str) -> str:
        return "\n".join([
            f"{icon} *XENIUS FLOATING DOCK [V19]*",
            "╭──────────────────────╮",
            box_line(line1),
            box_line(line2),
            "╰──────────────────────╯",
        ])

    frames = [
        make_hud("◐", "▰▱▱▱▱▱▱▱▱▱  20% BOOT", "▸ Inisialisasi dock.."),
        make_hud("◓", "▰▰▰▰▰▱▱▱▱▱  55% SYNC", "▸ Memuat kategori..."),
        make_hud("◑", "▰▰▰▰▰▰▰▰▰▱  90% AUTH", f"⚡ {user_name}"),
    ]

    final_header = "\n".join([
        "◉ *XENIUS FLOATING DOCK [V19]*",
        "╭──────────────────────╮",
        box_line(f"👤 {user_name}"),
        box_line(f"⚡ Uptime : {uptime_str}"),
        box_line("💠 Status : ONLINE 🟢"),
        "╰──────────────────────╯",
    ])
    final_text = f"{final_header}\n{menu_body}" if menu_body else final_header

    res = _orig_client_send_message(target, Message(conversation=frames[0]))
    msg_id = str(getattr(res, "ID", "") or getattr(res, "id", "") or "")
    print(f"[DOCK ANIM] triggered id={msg_id}", flush=True)
    if not msg_id:
        return res

    def _run_frames():
        try:
            for frame in frames[1:]:
                time.sleep(0.75)
                client.edit_message(target, msg_id, Message(conversation=frame))
            time.sleep(0.75)
            client.edit_message(target, msg_id, Message(conversation=final_text))
        except Exception as e:
            print(f"[DOCK EDIT ERR] {e}", flush=True)
            try:
                _orig_client_send_message(target, Message(conversation=final_text))
            except Exception:
                pass

    threading.Thread(target=_run_frames, daemon=True).start()
    return res


def _patched_client_send_message(target, message, *args, **kwargs):
    txt = _extract_proto_text(message)
    if "XENIUS FLOATING DOCK" in txt:
        return _send_animated_floating_dock(target, txt)
    return _orig_client_send_message(target, message, *args, **kwargs)


client.send_message = _patched_client_send_message
# === END DOCK HOOK ===

@client.event(MessageEv)
def on_message(c: NewClient, message: MessageEv):
    try:
        msg_id = getattr(message.Info, "ID", "")
        if msg_id and msg_id in sent_ids:
            return

        src = message.Info.MessageSource
        chat_str = jid_to_str(src.Chat)
        if not chat_str or chat_str == "status@broadcast":
            return

        sender_str = jid_to_str(src.Sender) or chat_str
        sender_alt = jid_to_str(getattr(src, "SenderAlt", None))
        sender_ids = {x for x in (sender_str, sender_alt) if x}

        text = extract_text(message.Message).strip()
        try:
            if check_realtime_security(c, ev, text, chat_jid, sender_jid, is_group):
                return
        except Exception as _sec_err:
            print(f"[SEC HOOK WARN] {_sec_err}", flush=True)
        if not text:
            return

        media_payload = extract_attached_media(c, message.Message, text)
        gctx = get_group_context(c, src.Chat, chat_str, sender_ids, bool(src.IsFromMe))
        print(f"[IN] {sender_str} (admin={gctx['isAdmin']}, botAdmin={gctx['isBotAdmin']}) -> {text[:60]}", flush=True)

        resp = requests.post(
            BRIDGE_URL,
            json={
                "chat": chat_str,
                "sender": sender_str,
                "pushName": message.Info.Pushname or "User",
                "fromMe": bool(src.IsFromMe),
                "id": msg_id,
                "text": text,
                "media": media_payload,
                **gctx,
            },
            timeout=300,
        )
        data = resp.json()

        for item in data.get("replies", []):
            target = parse_jid(item.get("jid") or chat_str)
            media_type = item.get("mediaType")
            caption = item.get("caption") or item.get("text") or ""
            res = None

            if media_type and item.get("mediaBase64"):
                raw_bytes = base64.b64decode(item["mediaBase64"])
                if media_type == "image":
                    res = c.send_image(target, raw_bytes, caption=caption)
                elif media_type == "video":
                    res = c.send_video(target, raw_bytes, caption=caption)
                elif media_type == "audio":
                    try:
                        res = c.send_audio(target, raw_bytes, ptt=bool(item.get("ptt", False)))
                    except TypeError:
                        res = c.send_audio(target, raw_bytes)
                elif media_type == "sticker":
                    aud_bytes = base64.b64decode(item["audioBase64"]) if item.get("audioBase64") else None
                    res = send_webp_sticker(
                        c,
                        target,
                        raw_bytes,
                        audio_bytes=aud_bytes,
                        audio_seconds=int(item.get("audioSeconds") or 1),
                        audio_mime=item.get("audioMimetype") or "audio/ogg; codecs=opus",
                    )
                elif media_type == "document":
                    res = c.send_document(
                        target,
                        raw_bytes,
                        filename=item.get("fileName") or "file.bin",
                        caption=caption,
                    )
            elif item.get("text"):
                res = c.send_message(target, item["text"])

            rid = getattr(res, "ID", None)
            if rid:
                sent_ids.add(rid)
                if len(sent_ids) > 300:
                    sent_ids.pop()
    except Exception as e:
        print(f"[PY HANDLER ERROR] {e}", flush=True)

if __name__ == "__main__":
    threading.Thread(target=start_action_server, daemon=True).start()
    threading.Thread(target=preload_rembg, daemon=True).start()
    if not is_paired(SESSION_DB):
        threading.Thread(target=request_pairing, daemon=True).start()
    client.connect()
    event.wait()


try:
    from neonize.events import GroupInfoEv

    @client.event(GroupInfoEv)
    def on_group_info_security(c: NewClient, ev: GroupInfoEv):
        try:
            g_jid = str(getattr(ev, "JID", "") or "")
            if not g_jid or not is_security_enabled(g_jid, "antikudetagroup"):
                return
            sender_jid = str(getattr(ev, "Sender", "") or "")
            me_obj = c.get_me()
            my_nums = {
                re.sub(r"\D", "", str(getattr(me_obj, "JID", "") or "").split("@")[0]),
                re.sub(r"\D", "", str(getattr(me_obj, "LID", "") or "").split("@")[0]),
            }
            my_nums.discard("")
            sender_num = re.sub(r"\D", "", sender_jid.split("@")[0])
            if not sender_jid or sender_num in my_nums:
                return

            demoted = list(getattr(ev, "Demote", []) or [])
            removed = list(getattr(ev, "Leave", []) or [])
            if demoted or removed:
                try:
                    g_info = c.get_group_info(parse_jid(g_jid))
                    owner_num = re.sub(r"\D", "", str(getattr(g_info, "OwnerJID", "") or "").split("@")[0])
                    if owner_num and sender_num == owner_num:
                        return
                except Exception:
                    pass

                try:
                    manage_group_participant(c, g_jid, sender_jid, "demote")
                except Exception:
                    pass
                for victim in demoted:
                    v_str = str(victim)
                    if v_str and v_str != sender_jid:
                        try:
                            manage_group_participant(c, g_jid, v_str, "promote")
                        except Exception:
                            pass
                from neonize.proto.waE2E.WAWebProtobufsE2E_pb2 import Message
                c.send_message(
                    parse_jid(g_jid),
                    Message(conversation="🚨 *[ANTI-KUDETA GROUP]* Percobaan kudeta/demote admin terdeteksi! Pelaku otomatis di-demote dan hak admin dipulihkan.")
                )
        except Exception as err:
            print(f"[ANTIKUDETA WARN] {err}", flush=True)
except Exception as imp_err:
    print(f"[GROUPINFO HOOK SKIP] {imp_err}", flush=True)
