const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile, execFileSync } = require("child_process");

const HAS_LOCAL_FFMPEG = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const bin = HAS_LOCAL_FFMPEG ? "ffmpeg" : "proot-distro";
    const finalArgs = HAS_LOCAL_FFMPEG ? args : ["login", "ubuntu", "--", "ffmpeg", ...args];
    execFile(bin, finalArgs, { maxBuffer: 25 * 1024 * 1024 }, (err, _out, stderr) => {
      if (err) return reject(new Error(String(stderr || err.message).slice(-300)));
      resolve();
    });
  });
}

function stripExistingExif(webpBuf) {
  if (
    webpBuf.length < 12 ||
    webpBuf.slice(0, 4).toString("ascii") !== "RIFF" ||
    webpBuf.slice(8, 12).toString("ascii") !== "WEBP"
  ) {
    return webpBuf;
  }
  const chunks = [];
  let pos = 12;
  while (pos + 8 <= webpBuf.length) {
    const fourCC = webpBuf.slice(pos, pos + 4).toString("ascii");
    const size = webpBuf.readUInt32LE(pos + 4);
    const padded = size + (size % 2);
    const end = Math.min(webpBuf.length, pos + 8 + padded);
    if (fourCC !== "EXIF") {
      chunks.push(webpBuf.slice(pos, end));
    }
    pos += 8 + padded;
  }
  const body = Buffer.concat(chunks);
  const riff = Buffer.alloc(12);
  riff.write("RIFF", 0, "ascii");
  riff.writeUInt32LE(4 + body.length, 4);
  riff.write("WEBP", 8, "ascii");
  return Buffer.concat([riff, body]);
}

function addWebpExif(rawWebpBuffer, packname, author) {
  const webpBuffer = stripExistingExif(rawWebpBuffer);
  if (
    webpBuffer.length < 16 ||
    webpBuffer.slice(0, 4).toString("ascii") !== "RIFF" ||
    webpBuffer.slice(8, 12).toString("ascii") !== "WEBP"
  ) {
    return webpBuffer;
  }

  const json = JSON.stringify({
    "sticker-pack-id": `com.xenius.sticker.${Date.now()}`,
    "sticker-pack-name": packname,
    "sticker-pack-publisher": author,
    "emojis": ["✨"]
  });
  const jsonBuf = Buffer.from(json, "utf8");
  const exifHeader = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00
  ]);
  exifHeader.writeUInt32LE(jsonBuf.length, 14);
  const exifPayload = Buffer.concat([exifHeader, jsonBuf]);
  const pad = exifPayload.length % 2 === 1 ? Buffer.from([0x00]) : Buffer.alloc(0);

  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32LE(exifPayload.length, 0);
  const exifChunk = Buffer.concat([Buffer.from("EXIF", "ascii"), lenBuf, exifPayload, pad]);

  const firstChunk = webpBuffer.slice(12, 16).toString("ascii");
  if (firstChunk === "VP8X" && webpBuffer.length >= 30) {
    const out = Buffer.from(webpBuffer);
    out[20] = out[20] | 0x08;
    const combined = Buffer.concat([out, exifChunk]);
    combined.writeUInt32LE(combined.length - 8, 4);
    return combined;
  }

  // Bungkus VP8 / VP8L sederhana ke dalam container VP8X agar EXIF sah di Android WhatsApp
  const vp8xChunk = Buffer.alloc(18);
  vp8xChunk.write("VP8X", 0, "ascii");
  vp8xChunk.writeUInt32LE(10, 4);
  vp8xChunk[8] = 0x08; // Flag EXIF
  vp8xChunk[12] = 0xff; // 512 - 1 (24-bit LE)
  vp8xChunk[13] = 0x01;
  vp8xChunk[14] = 0x00;
  vp8xChunk[15] = 0xff; // 512 - 1 (24-bit LE)
  vp8xChunk[16] = 0x01;
  vp8xChunk[17] = 0x00;

  const payloadChunks = webpBuffer.slice(12);
  const totalBodyLen = 4 + vp8xChunk.length + payloadChunks.length + exifChunk.length;
  const riffHeader = Buffer.alloc(12);
  riffHeader.write("RIFF", 0, "ascii");
  riffHeader.writeUInt32LE(totalBodyLen, 4);
  riffHeader.write("WEBP", 8, "ascii");

  return Buffer.concat([riffHeader, vp8xChunk, payloadChunks, exifChunk]);
}

function parseMeta(text, fallbackAuthor) {
  const clean = String(text || "").trim();
  if (!clean) {
    return { packname: "XENIUS AI", author: fallbackAuthor || "Bot WhatsApp" };
  }
  const [p1, ...rest] = clean.split("|");
  return {
    packname: (p1 || "").trim() || "XENIUS AI",
    author: (rest.join("|") || "").trim() || fallbackAuthor || "Bot WhatsApp"
  };
}

async function videoToWebp(vidBuf) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xenius-vstk-"));
  const inFile = path.join(dir, "in.mp4");
  const outFile = path.join(dir, "out.webp");
  fs.writeFileSync(inFile, vidBuf);
  try {
    const presets = [
      { fps: 12, size: 420, q: 60 },
      { fps: 10, size: 340, q: 45 },
      { fps: 8,  size: 280, q: 35 },
      { fps: 7,  size: 240, q: 25 }
    ];
    let lastBuf = null;
    for (const p of presets) {
      await runFfmpeg([
        "-y", "-i", inFile,
        "-t", "10",
        "-vf", `fps=${p.fps},scale=${p.size}:${p.size}:force_original_aspect_ratio=decrease,pad=${p.size}:${p.size}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`,
        "-vcodec", "libwebp",
        "-lossless", "0",
        "-q:v", String(p.q),
        "-loop", "0",
        "-preset", "default",
        "-an",
        outFile
      ]);
      if (fs.existsSync(outFile) && fs.statSync(outFile).size > 100) {
        lastBuf = fs.readFileSync(outFile);
        if (lastBuf.length <= 490 * 1024) break;
      }
    }
    if (!lastBuf || lastBuf.length < 100) {
      throw new Error("Hasil konversi video ke WebP kosong.");
    }
    return lastBuf;
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

module.exports = [
  {
    name: "sticker",
    aliases: ["s", "stiker", "sgif", "stickergif", "stikergif", "swm", "wm"],
    category: "maker",
    description: "Ubah gambar atau video/GIF menjadi stiker WhatsApp",
    async execute({ sock, m, text, reply }) {
      const chat = m.key.remoteJid;
      const sender = m.key.participant || chat;
      const sessionKey = `${chat}:${sender}`;

      const media = (() => {
        if (m.media) return m.media;
        if (sock?._media) return sock._media;
        const store = global.__xeniusMedia;
        if (!store) return null;
        const entry = store.get(sessionKey) || store.get(chat);
        if (entry && Date.now() - entry.ts < 15000) {
          store.delete(sessionKey);
          store.delete(chat);
          return entry.media;
        }
        return null;
      })();

      if (media?.tooLarge) {
        return reply("⚠️ Ukuran media terlalu besar (maksimal 25 MB).");
      }

      if (!media || !media.base64 || !["image", "video", "sticker"].includes(media.type)) {
        return reply("🖼️ Kirim atau balas gambar/video dengan perintah *.sticker* / *.s*");
      }

      const meta = parseMeta(text, m.pushName);
      try {
        let finalSticker;
        if (media.type === "image") {
          const res = await fetch("http://127.0.0.1:8766/action", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "makeSticker",
              imageBase64: media.base64,
              packname: meta.packname,
              author: meta.author
            })
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok || !json.ok || !json.webpBase64) {
            throw new Error(json.error || "Gagal memproses gambar stiker.");
          }
          finalSticker = Buffer.from(json.webpBase64, "base64");
        } else if (media.type === "video") {
          const rawWebp = await videoToWebp(Buffer.from(media.base64, "base64"));
          finalSticker = addWebpExif(rawWebp, meta.packname, meta.author);
        } else {
          finalSticker = addWebpExif(Buffer.from(media.base64, "base64"), meta.packname, meta.author);
        }

        await sock.sendMessage(
          chat,
          {
            sticker: finalSticker,
            packname: meta.packname,
            author: meta.author
          },
          { quoted: m }
        );
      } catch (e) {
        await reply(`❌ Gagal membuat stiker: ${e.message}`);
      }
    }
  }
];
