import sys
import os
import textwrap
from PIL import Image, ImageDraw, ImageFont

raw_quote = sys.argv[1].strip() if len(sys.argv) > 1 else ""
raw_author = sys.argv[2].strip() if len(sys.argv) > 2 and sys.argv[2].strip() else "ARYA FIRMANSYAH"
out_path = sys.argv[3]
char_path = sys.argv[4].strip() if len(sys.argv) > 4 else ""
relaxed_mode = "--relaxed" in sys.argv[5:]

W, H = 900, 900

def load_font(size, bold=True):
    paths = [
        "/system/fonts/Roboto-Black.ttf" if bold else "/system/fonts/Roboto-Bold.ttf",
        "/system/fonts/Roboto-Bold.ttf" if bold else "/system/fonts/Roboto-Regular.ttf",
        "/data/data/com.termux/files/usr/share/fonts/TTF/DejaVuSans-Bold.ttf" if bold else "/data/data/com.termux/files/usr/share/fonts/TTF/DejaVuSans.ttf",
    ]
    for p in paths:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()

def analyze_alpha_and_tone(img):
    if "A" not in img.getbands():
        return None, False

    rgba = img.convert("RGBA")
    alpha = rgba.getchannel("A")
    hist = alpha.histogram()
    total_px = max(1, rgba.width * rgba.height)
    transparent_ratio = sum(hist[:25]) / total_px
    opaque_ratio = sum(hist[200:]) / total_px

    # Wajib PNG transparan asli (bukan kotak penuh & bukan kosong)
    if transparent_ratio < 0.25 or opaque_ratio < 0.08 or opaque_ratio > 0.72:
        return None, False

    bbox = rgba.getbbox()
    if not bbox:
        return None, False

    cropped = rgba.crop(bbox)
    # Wajib full-body ramping vertikal (tolak potongan setengah badan / melebar)
    if cropped.height < cropped.width * 1.38:
        return cropped, False

    # Cek tone warna agar tidak terlalu norak/neon atau sketsa hitam-putih
    hsv = cropped.convert("HSV")
    h_px = hsv.load()
    a_px = cropped.getchannel("A").load()
    cw, ch = cropped.size
    step = max(1, min(cw, ch) // 100)
    total_s = 0
    count = 0
    for y in range(0, ch, step):
        for x in range(0, cw, step):
            if a_px[x, y] > 180:
                total_s += h_px[x, y][1]
                count += 1
    mean_sat = (total_s / count) if count else 60.0
    if mean_sat < 12.0 or mean_sat > 142.0:
        return cropped, False

    return cropped, True

canvas = Image.new("RGBA", (W, H), (255, 255, 255, 255))

if char_path and os.path.exists(char_path):
    try:
        raw_char = Image.open(char_path)
        cutout, is_clean_fullbody = analyze_alpha_and_tone(raw_char)

        if not is_clean_fullbody:
            if not relaxed_mode or cutout is None:
                sys.exit(42)

        # Posisikan persis seperti contoh kanan: berdiri proporsional di sisi kanan dengan margin bersih
        max_w = 395
        max_h = 825
        scale = min(max_w / max(1, cutout.width), max_h / max(1, cutout.height))
        target_w = int(cutout.width * scale)
        target_h = int(cutout.height * scale)

        cutout = cutout.resize((target_w, target_h), Image.LANCZOS)
        right_center_x = 675
        paste_x = max(480, min(W - target_w - 22, right_center_x - (target_w // 2)))
        paste_y = max(40, H - target_h - 20)
        canvas.alpha_composite(cutout, (paste_x, paste_y))
    except SystemExit:
        raise
    except Exception as e:
        sys.stderr.write(f"Char render warn: {e}\n")
        if not relaxed_mode:
            sys.exit(42)

# Teks quotes tebal miring di sisi kiri dengan jarak aman dari karakter
quote_clean = raw_quote if raw_quote else "di bilang terang jugak gak, di bilang redup jugak gak"
display_quote = quote_clean if (quote_clean.startswith('"') or quote_clean.startswith('“')) else f'“{quote_clean}”'

char_len = len(display_quote)
if char_len <= 45:
    wrap_w, font_size = 11, 60
elif char_len <= 75:
    wrap_w, font_size = 13, 50
elif char_len <= 115:
    wrap_w, font_size = 15, 42
else:
    wrap_w, font_size = 17, 36

wrapped = textwrap.wrap(display_quote, width=wrap_w) or [display_quote]
if len(wrapped) > 10:
    font_size = max(30, int(font_size * 0.85))

f_quote = load_font(font_size, bold=True)
f_author = load_font(19, bold=True)

txt_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
td = ImageDraw.Draw(txt_layer)

line_h = int(font_size * 1.14)
total_h = len(wrapped) * line_h
start_y = max(75, (H - total_h) // 2 - 32)
left_x = 48

for i, line in enumerate(wrapped):
    td.text((left_x, start_y + i * line_h), line, fill=(18, 18, 20, 255), font=f_quote)

rotated_txt = txt_layer.rotate(4.2, resample=Image.BICUBIC, center=(240, H // 2), expand=False)
canvas.alpha_composite(rotated_txt)

ad = ImageDraw.Draw(canvas)
author_y = min(H - 52, start_y + total_h + 24)
ad.text((left_x + 6, author_y), f"— {raw_author.upper()}", fill=(35, 38, 44, 255), font=f_author)

canvas.convert("RGB").save(out_path, "PNG", optimize=True)
