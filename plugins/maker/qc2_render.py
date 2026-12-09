import sys
import os
import math
import textwrap
from collections import deque, Counter
from PIL import Image, ImageDraw, ImageFont, ImageFilter

raw_quote = sys.argv[1].strip() if len(sys.argv) > 1 else ""
raw_author = sys.argv[2].strip() if len(sys.argv) > 2 and sys.argv[2].strip() else "ARYA FIRMANSYAH"
out_path = sys.argv[3]
char_path = sys.argv[4].strip() if len(sys.argv) > 4 else ""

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

def color_dist(c1, c2):
    return math.sqrt((c1[0] - c2[0]) ** 2 + (c1[1] - c2[1]) ** 2 + (c1[2] - c2[2]) ** 2)

def has_existing_transparency(rgba):
    alpha = rgba.getchannel("A")
    hist = alpha.histogram()
    total_px = rgba.width * rgba.height
    transparent_px = sum(hist[:30])
    return transparent_px > (total_px * 0.08)

def prepare_character_cutout(img):
    rgba = img.convert("RGBA")

    # Jika gambar sudah memiliki channel transparan asli (PNG render), langsung crop rapi
    if has_existing_transparency(rgba):
        bbox = rgba.getbbox()
        if bbox:
            rgba = rgba.crop(bbox)
        return rgba

    # Coba rembg jika terpasang
    try:
        from rembg import remove
        res = remove(rgba)
        bbox = res.getbbox()
        return res.crop(bbox) if bbox else res
    except Exception:
        pass

    # Fallback: smart border flood-fill + soft alpha feathering
    max_side = 900
    if max(rgba.size) > max_side:
        ratio = max_side / max(rgba.size)
        rgba = rgba.resize((int(rgba.width * ratio), int(rgba.height * ratio)), Image.LANCZOS)

    w, h = rgba.size
    px = rgba.load()

    border_samples = []
    for x in range(0, w, 2):
        border_samples.append(px[x, 0][:3])
        border_samples.append(px[x, min(2, h - 1)][:3])
    for y in range(0, int(h * 0.85), 2):
        border_samples.append(px[0, y][:3])
        border_samples.append(px[w - 1, y][:3])

    quantized = [((c[0] // 12) * 12, (c[1] // 12) * 12, (c[2] // 12) * 12) for c in border_samples]
    top_colors = [c for c, _ in Counter(quantized).most_common(3)] or [(255, 255, 255)]

    def min_bg_dist(rgb):
        return min(color_dist(rgb, bg) for bg in top_colors)

    visited = [[False] * w for _ in range(h)]
    q = deque()

    for x in range(w):
        for y in (0, 1):
            if y < h and min_bg_dist(px[x, y][:3]) <= 46:
                visited[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, 1, w - 2, w - 1):
            if 0 <= x < w and min_bg_dist(px[x, y][:3]) <= 46 and not visited[y][x]:
                visited[y][x] = True
                q.append((x, y))

    hard_tol = 40.0
    soft_tol = 64.0

    while q:
        cx, cy = q.popleft()
        r, g, b, _ = px[cx, cy]
        d = min_bg_dist((r, g, b))
        if d <= hard_tol:
            px[cx, cy] = (r, g, b, 0)
        else:
            alpha = int(((d - hard_tol) / (soft_tol - hard_tol)) * 255)
            px[cx, cy] = (r, g, b, max(0, min(255, alpha)))

        for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                nd = min_bg_dist(px[nx, ny][:3])
                if nd <= soft_tol:
                    visited[ny][nx] = True
                    q.append((nx, ny))

    r_ch, g_ch, b_ch, a_ch = rgba.split()
    a_ch = a_ch.filter(ImageFilter.GaussianBlur(radius=0.7))
    rgba = Image.merge("RGBA", (r_ch, g_ch, b_ch, a_ch))

    bbox = rgba.getbbox()
    return rgba.crop(bbox) if bbox else rgba

canvas = Image.new("RGBA", (W, H), (255, 255, 255, 255))

# Tempel karakter anime di sisi kanan (x: 425..890)
if char_path and os.path.exists(char_path):
    try:
        raw_char = Image.open(char_path)
        cutout = prepare_character_cutout(raw_char)

        max_w = 465
        target_h = 855
        scale = target_h / max(1, cutout.height)
        target_w = int(cutout.width * scale)

        if target_w > max_w:
            scale = max_w / max(1, cutout.width)
            target_w = max_w
            target_h = int(cutout.height * scale)

        cutout = cutout.resize((target_w, target_h), Image.LANCZOS)
        paste_x = max(425, W - target_w - 10)
        paste_y = max(25, H - target_h)
        canvas.alpha_composite(cutout, (paste_x, paste_y))
    except Exception as e:
        sys.stderr.write(f"Char render warn: {e}\n")

# Teks quotes tebal miring di sisi kiri
quote_clean = raw_quote if raw_quote else "di bilang terang jugak gak, di bilang redup jugak gak"
display_quote = quote_clean if (quote_clean.startswith('"') or quote_clean.startswith('“')) else f'“{quote_clean}”'

wrapped = textwrap.wrap(display_quote, width=12) or [display_quote]
font_size = 62 if len(wrapped) <= 6 else (50 if len(wrapped) <= 9 else 40)
f_quote = load_font(font_size, bold=True)
f_author = load_font(21, bold=True)

txt_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
td = ImageDraw.Draw(txt_layer)

line_h = int(font_size * 1.12)
total_h = len(wrapped) * line_h
start_y = max(85, (H - total_h) // 2 - 35)
left_x = 48

for i, line in enumerate(wrapped):
    td.text((left_x, start_y + i * line_h), line, fill=(18, 18, 20, 255), font=f_quote)

rotated_txt = txt_layer.rotate(4.5, resample=Image.BICUBIC, center=(255, H // 2), expand=False)
canvas.alpha_composite(rotated_txt)

ad = ImageDraw.Draw(canvas)
author_y = min(H - 55, start_y + total_h + 26)
ad.text((left_x + 8, author_y), f"— {raw_author.upper()}", fill=(35, 38, 44, 255), font=f_author)

canvas.convert("RGB").save(out_path, "PNG", optimize=True)
