import sys
import os
import json
import subprocess
from PIL import Image, ImageOps, ImageEnhance

img_path = sys.argv[1] if len(sys.argv) > 1 else ""

def parse_emv_tlv(payload):
    idx = 0
    tags = {}
    n = len(payload)
    while idx + 4 <= n:
        tag = payload[idx:idx+2]
        len_str = payload[idx+2:idx+4]
        if not len_str.isdigit():
            break
        val_len = int(len_str)
        val = payload[idx+4:idx+4+val_len]
        tags[tag] = val
        idx += 4 + val_len
    return tags

def try_decode_file(path):
    # 1. zbarimg (cepat & ringan di Termux)
    try:
        res = subprocess.run(
            ["zbarimg", "--raw", "-q", path],
            capture_output=True, text=True, timeout=8
        )
        for line in res.stdout.splitlines():
            line = line.strip()
            if line.startswith("000201"):
                return line
    except Exception:
        pass

    # 2. pyzbar jika terpasang
    try:
        from pyzbar.pyzbar import decode as zbar_decode
        im = Image.open(path)
        for obj in zbar_decode(im):
            txt = obj.data.decode("utf-8", errors="ignore").strip()
            if txt.startswith("000201"):
                return txt
    except Exception:
        pass

    # 3. OpenCV QRCodeDetector jika terpasang
    try:
        import cv2
        img_cv = cv2.imread(path)
        if img_cv is not None:
            det = cv2.QRCodeDetector()
            txt, _, _ = det.detectAndDecode(img_cv)
            if txt and txt.strip().startswith("000201"):
                return txt.strip()
    except Exception:
        pass

    return ""

if not img_path or not os.path.exists(img_path):
    print(json.dumps({"ok": False, "error": "File gambar tidak ditemukan"}))
    sys.exit(0)

payload = try_decode_file(img_path)

# Jika gagal pada gambar mentah (misal screenshot kecil), coba tingkatkan kontras & ukuran
if not payload:
    tmp_proc = img_path + "_prep.png"
    try:
        im = Image.open(img_path).convert("L")
        if max(im.size) < 900:
            scale = 900 / max(1, max(im.size))
            im = im.resize((int(im.width * scale), int(im.height * scale)), Image.LANCZOS)
        im = ImageOps.autocontrast(im)
        im = ImageEnhance.Contrast(im).enhance(1.6)
        im.save(tmp_proc, "PNG")
        payload = try_decode_file(tmp_proc)
    except Exception:
        pass
    finally:
        if os.path.exists(tmp_proc):
            try:
                os.unlink(tmp_proc)
            except Exception:
                pass

if not payload or not payload.startswith("000201"):
    print(json.dumps({
        "ok": False,
        "error": "QRIS tidak terbaca dari gambar. Pastikan kode QR terlihat jelas, tidak terpotong, dan tidak buram."
    }))
    sys.exit(0)

tags = parse_emv_tlv(payload)
print(json.dumps({
    "ok": True,
    "payload": payload,
    "merchant": tags.get("59", "Merchant QRIS").strip(),
    "city": tags.get("60", "").strip(),
    "type": "Dinamis" if tags.get("01") == "12" else "Statis"
}))
