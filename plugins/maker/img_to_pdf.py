import sys
import os
import json
from PIL import Image, ImageOps

def main():
    if len(sys.argv) < 3:
        print(json.dumps({"ok": False, "error": "Argumen tidak lengkap"}))
        return

    out_pdf = sys.argv[1]
    img_paths = [p for p in sys.argv[2:] if os.path.exists(p)]

    if not img_paths:
        print(json.dumps({"ok": False, "error": "Tidak ada file gambar valid"}))
        return

    pages = []
    target_width = 1654  # Lebar standar A4 @ 200 DPI
    resample_filter = getattr(Image, "Resampling", Image).LANCZOS

    for p in img_paths:
        try:
            im = Image.open(p)
            im = ImageOps.exif_transpose(im)

            if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
                bg = Image.new("RGB", im.size, (255, 255, 255))
                im_rgba = im.convert("RGBA")
                bg.paste(im_rgba, mask=im_rgba.split()[3])
                im = bg
            elif im.mode != "RGB":
                im = im.convert("RGB")

            w, h = im.size
            if w > 0 and h > 0 and w != target_width:
                scale = target_width / float(w)
                new_h = max(1, int(round(h * scale)))
                im = im.resize((target_width, new_h), resample_filter)

            pages.append(im)
        except Exception as e:
            print(json.dumps({"ok": False, "error": f"Gagal memproses {os.path.basename(p)}: {e}"}))
            return

    if not pages:
        print(json.dumps({"ok": False, "error": "Gagal menyiapkan halaman PDF"}))
        return

    os.makedirs(os.path.dirname(os.path.abspath(out_pdf)), exist_ok=True)
    pages[0].save(
        out_pdf,
        "PDF",
        resolution=150.0,
        save_all=True,
        append_images=pages[1:]
    )

    print(json.dumps({
        "ok": True,
        "pages": len(pages),
        "size_bytes": os.path.getsize(out_pdf)
    }))

if __name__ == "__main__":
    main()
