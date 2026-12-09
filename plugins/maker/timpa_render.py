import sys
import os
import textwrap
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageStat

raw_quote = sys.argv[1].strip() if len(sys.argv) > 1 else ""
raw_sub = sys.argv[2].strip() if len(sys.argv) > 2 else ""
out_path = sys.argv[3]
bg_path = sys.argv[4].strip() if len(sys.argv) > 4 else ""
mode = (sys.argv[5].strip().lower() if len(sys.argv) > 5 else "editorial")

def load_font(size, weight="bold"):
    if weight == "black":
        paths = [
            "/system/fonts/Roboto-Black.ttf",
            "/system/fonts/Roboto-Bold.ttf",
            "/data/data/com.termux/files/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
        ]
    elif weight == "bold":
        paths = [
            "/system/fonts/Roboto-Bold.ttf",
            "/data/data/com.termux/files/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
        ]
    else:
        paths = [
            "/system/fonts/Roboto-Medium.ttf",
            "/system/fonts/Roboto-Regular.ttf",
            "/data/data/com.termux/files/usr/share/fonts/TTF/DejaVuSans.ttf",
        ]
    for p in paths:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()

def sample_photo_palette(img):
    small = img.resize((80, 80), Image.BILINEAR)
    pixels = list(small.getdata())
    # Urutkan berdasarkan luminance untuk mengambil warna bayangan & highlight alami foto
    pixels.sort(key=lambda c: 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2])
    n = len(pixels)
    dark_px = pixels[max(0, int(n * 0.08))]
    light_px = pixels[min(n - 1, int(n * 0.92))]

    # Gelapkan shadow color untuk scrim agar menyatu dengan color grading foto
    shadow_rgb = (
        max(6, min(28, int(dark_px[0] * 0.35))),
        max(8, min(30, int(dark_px[1] * 0.35))),
        max(10, min(34, int(dark_px[2] * 0.38))),
    )

    # Sesuaikan putih teks dengan ambient temperature foto (warm vs cool)
    warmth = light_px[0] - light_px[2]
    if warmth > 18:
        text_rgb = (252, 248, 240)
    elif warmth < -18:
        text_rgb = (242, 247, 254)
    else:
        text_rgb = (248, 249, 250)

    return shadow_rgb, text_rgb

def choose_editorial_zone(img):
    # Bandingkan tingkat keramaian detail (edge density) bagian atas vs bawah foto
    w, h = img.size
    edges = img.convert("L").filter(ImageFilter.FIND_EDGES)
    top_crop = edges.crop((0, 0, w, int(h * 0.36)))
    bot_crop = edges.crop((0, int(h * 0.64), w, h))
    top_busy = ImageStat.Stat(top_crop).mean[0]
    bot_busy = ImageStat.Stat(bot_crop).mean[0]
    # Utamakan bawah kecuali bawah jauh lebih ramai objek (misal wajah/subjek utama di bawah)
    if bot_busy > top_busy * 1.45 and top_busy < 26:
        return "top"
    return "bottom"

def apply_smooth_scrim(base_rgba, shadow_rgb, zone="bottom", strength=205):
    w, h = base_rgba.size
    grad = Image.new("L", (1, h), 0)
    g_px = grad.load()

    if zone == "bottom":
        start_y = int(h * 0.38)
        for y in range(start_y, h):
            t = (y - start_y) / max(1, (h - 1 - start_y))
            eased = (t ** 1.65)
            g_px[0, y] = int(strength * eased)
    else:
        end_y = int(h * 0.58)
        for y in range(0, end_y):
            t = 1.0 - (y / max(1, end_y))
            eased = (t ** 1.65)
            g_px[0, y] = int(strength * eased)

    alpha_mask = grad.resize((w, h), Image.BILINEAR)
    scrim = Image.new("RGBA", (w, h), (*shadow_rgb, 255))
    scrim.putalpha(alpha_mask)
    return Image.alpha_composite(base_rgba, scrim)

def wrap_by_pixel_width(draw, text, font, max_px):
    words = text.split()
    if not words:
        return []
    lines = []
    cur = words[0]
    for w in words[1:]:
        test = f"{cur} {w}"
        bbox = draw.textbbox((0, 0), test, font=font)
        if (bbox[2] - bbox[0]) <= max_px:
            cur = test
        else:
            lines.append(cur)
            cur = w
    lines.append(cur)
    return lines

def render_editorial(img, quote_text, sub_text):
    w, h = img.size
    shadow_rgb, text_rgb = sample_photo_palette(img)
    zone = choose_editorial_zone(img)

    canvas = apply_smooth_scrim(img.convert("RGBA"), shadow_rgb, zone=zone, strength=212)

    # Layer teks terpisah agar bisa diberi ambient drop shadow realistis
    txt_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    shadow_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    td = ImageDraw.Draw(txt_layer)
    sd = ImageDraw.Draw(shadow_layer)

    margin_x = int(w * 0.068)
    max_text_w = w - (margin_x * 2) - 18

    q_len = len(quote_text)
    if q_len <= 48:
        base_size = max(34, int(w * 0.048))
    elif q_len <= 95:
        base_size = max(29, int(w * 0.040))
    elif q_len <= 150:
        base_size = max(25, int(w * 0.034))
    else:
        base_size = max(22, int(w * 0.029))

    f_main = load_font(base_size, weight="bold")
    f_sub = load_font(max(16, int(base_size * 0.48)), weight="medium")

    lines = wrap_by_pixel_width(td, quote_text, f_main, max_text_w)
    if len(lines) > 6:
        base_size = max(21, int(base_size * 0.84))
        f_main = load_font(base_size, weight="bold")
        lines = wrap_by_pixel_width(td, quote_text, f_main, max_text_w)

    line_h = int(base_size * 1.24)
    total_text_h = len(lines) * line_h
    sub_label = f"— {sub_text.upper()}" if sub_text else ""
    sub_h = int(base_size * 0.85) if sub_label else 0
    block_h = total_text_h + sub_h

    if zone == "bottom":
        start_y = h - int(h * 0.065) - block_h
    else:
        start_y = int(h * 0.065)

    # Garis aksen tipis di sisi kiri blok teks agar tampak rapi & editorial
    bar_x = margin_x
    text_x = margin_x + 18
    td.rounded_rectangle(
        [bar_x, start_y + 4, bar_x + 4, start_y + total_text_h - 4],
        radius=2,
        fill=(*text_rgb, 215),
    )

    for i, line in enumerate(lines):
        y = start_y + i * line_h
        sd.text((text_x, y + 2), line, fill=(0, 0, 0, 210), font=f_main)
        td.text((text_x, y), line, fill=(*text_rgb, 246), font=f_main)

    if sub_label:
        sub_y = start_y + total_text_h + int(base_size * 0.25)
        sd.text((text_x, sub_y + 1), sub_label, fill=(0, 0, 0, 190), font=f_sub)
        td.text((text_x, sub_y), sub_label, fill=(*text_rgb, 200), font=f_sub)

    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=3.2))
    canvas = Image.alpha_composite(canvas, shadow_layer)
    canvas = Image.alpha_composite(canvas, txt_layer)
    return canvas.convert("RGB")

def render_news(img, headline_text, ticker_text):
    w, h = img.size
    canvas = img.convert("RGBA")

    # Vignette sangat tipis di bawah agar lower-third broadcast menyatu dengan pencahayaan gambar
    shadow_rgb, _ = sample_photo_palette(img)
    canvas = apply_smooth_scrim(canvas, shadow_rgb, zone="bottom", strength=125)

    ui = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ud = ImageDraw.Draw(ui)

    # 1. Badge LIVE • TERKINI di pojok kiri atas
    pad = int(w * 0.042)
    f_live = load_font(max(15, int(w * 0.020)), weight="black")
    live_text = "LIVE  •  BERITA TERKINI"
    lb = ud.textbbox((0, 0), live_text, font=f_live)
    lw = (lb[2] - lb[0]) + 34
    lh = (lb[3] - lb[1]) + 16
    ud.rounded_rectangle([pad, pad, pad + lw, pad + lh], radius=6, fill=(14, 18, 26, 205))
    dot_r = max(4, lh // 5)
    dot_cx = pad + 14
    dot_cy = pad + lh // 2
    ud.ellipse([dot_cx - dot_r, dot_cy - dot_r, dot_cx + dot_r, dot_cy + dot_r], fill=(225, 34, 42, 255))
    ud.text((pad + 24, pad + 6), live_text, fill=(248, 250, 252, 245), font=f_live)

    # 2. Lower-third Breaking News di bagian bawah
    box_margin = int(w * 0.042)
    box_w = w - (box_margin * 2)

    h_size = max(24, int(w * 0.036)) if len(headline_text) <= 65 else max(20, int(w * 0.030))
    f_head = load_font(h_size, weight="black")
    f_tag = load_font(max(14, int(w * 0.019)), weight="black")
    f_tick = load_font(max(15, int(w * 0.020)), weight="bold")

    lines = wrap_by_pixel_width(ud, headline_text, f_head, box_w - 44)[:3]
    line_h = int(h_size * 1.22)
    main_box_h = max(int(h * 0.085), len(lines) * line_h + 26)
    ticker_h = max(34, int(h * 0.046))
    tab_h = max(28, int(h * 0.038))

    bottom_y = h - box_margin
    ticker_y = bottom_y - ticker_h
    main_y = ticker_y - main_box_h
    tab_y = main_y - tab_h + 2

    # Drop shadow lembut di belakang panel berita
    sh_box = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sh_d = ImageDraw.Draw(sh_box)
    sh_d.rectangle([box_margin + 3, main_y + 4, box_margin + box_w + 3, bottom_y + 4], fill=(0, 0, 0, 145))
    sh_box = sh_box.filter(ImageFilter.GaussianBlur(radius=6))
    canvas = Image.alpha_composite(canvas, sh_box)

    # Tab merah BREAKING NEWS
    tab_label = "BREAKING NEWS"
    tb = ud.textbbox((0, 0), tab_label, font=f_tag)
    tab_w = (tb[2] - tb[0]) + 28
    ud.rounded_rectangle([box_margin, tab_y, box_margin + tab_w, main_y + 4], radius=5, fill=(198, 24, 34, 248))
    ud.text((box_margin + 14, tab_y + (tab_h - (tb[3] - tb[1])) // 2 - 2), tab_label, fill=(255, 255, 255, 255), font=f_tag)

    # Kotak utama headline putih bersih + aksen merah di kiri
    ud.rectangle([box_margin, main_y, box_margin + box_w, ticker_y], fill=(247, 249, 252, 246))
    ud.rectangle([box_margin, main_y, box_margin + 8, ticker_y], fill=(198, 24, 34, 255))

    text_block_h = len(lines) * line_h
    cur_y = main_y + (main_box_h - text_block_h) // 2 - 2
    for line in lines:
        ud.text((box_margin + 22, cur_y), line, fill=(17, 21, 28, 255), font=f_head)
        cur_y += line_h

    # Bar ticker gelap di paling bawah
    ud.rectangle([box_margin, ticker_y, box_margin + box_w, bottom_y], fill=(16, 23, 36, 246))
    badge_txt = "UPDATE"
    bb = ud.textbbox((0, 0), badge_txt, font=f_tag)
    bw = (bb[2] - bb[0]) + 18
    ud.rectangle([box_margin, ticker_y, box_margin + bw, bottom_y], fill=(234, 179, 8, 255))
    ud.text((box_margin + 9, ticker_y + (ticker_h - (bb[3] - bb[1])) // 2 - 2), badge_txt, fill=(15, 20, 28, 255), font=f_tag)

    sub_disp = (ticker_text if ticker_text else "LAPORAN LANGSUNG • XENIUS NEWS").upper()
    sub_lines = wrap_by_pixel_width(ud, sub_disp, f_tick, box_w - bw - 26)
    sub_final = sub_lines[0] if sub_lines else sub_disp
    sb = ud.textbbox((0, 0), sub_final, font=f_tick)
    ud.text((box_margin + bw + 14, ticker_y + (ticker_h - (sb[3] - sb[1])) // 2 - 2), sub_final, fill=(238, 242, 246, 245), font=f_tick)

    canvas = Image.alpha_composite(canvas, ui)
    return canvas.convert("RGB")

if not bg_path or not os.path.exists(bg_path):
    sys.exit(42)

img = Image.open(bg_path).convert("RGB")
w, h = img.size
if w < 450 or h < 350:
    sys.exit(42)

# Normalisasi resolusi agar tajam di WhatsApp namun ringan
max_side = 1080
if max(w, h) != max_side:
    scale = max_side / max(w, h)
    img = img.resize((int(w * scale), int(h * scale)), Image.LANCZOS)

quote_clean = raw_quote if raw_quote else "Kota ini tetap berjalan, meski isinya penuh cerita yang belum selesai."

if mode == "news":
    result = render_news(img, quote_clean, raw_sub)
else:
    result = render_editorial(img, quote_clean, raw_sub)

result.save(out_path, "JPEG", quality=93, optimize=True)
