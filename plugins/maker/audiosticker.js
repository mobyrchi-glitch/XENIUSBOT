const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, execFileSync } = require('child_process');

const MAX_DURATION = 25;
const SESSION_TTL = 60 * 1000; // 60 detik
const photoSessions = new Map();

function hasLocalFfmpeg() {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const USE_LOCAL_FFMPEG = hasLocalFfmpeg();

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const bin = USE_LOCAL_FFMPEG ? 'ffmpeg' : 'proot-distro';
    const finalArgs = USE_LOCAL_FFMPEG
      ? args
      : ['login', 'ubuntu', '--', 'ffmpeg', ...args];

    execFile(bin, finalArgs, { maxBuffer: 25 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const msg = String(stderr || err.message || '');
        return reject(new Error(msg.slice(-300)));
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

async function probeMedia(filePath) {
  let info = '';
  try {
    const res = await runFfmpeg(['-i', filePath]);
    info = res.stderr;
  } catch (e) {
    info = e.message || '';
  }
  const m = info.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/i);
  const duration = m
    ? Number(m[1]) * 3600 + Number(m[2]) * 60 + parseFloat(m[3])
    : 0;
  const hasAudio = /Stream\s+#\d+:\d+.*:\s*Audio:/i.test(info);
  return { duration, hasAudio };
}

function parsePackAuthor(text, fallbackAuthor) {
  const clean = String(text || '').trim();
  if (!clean) {
    return { packname: 'XENIUS AI', author: fallbackAuthor || 'Bot WhatsApp' };
  }
  const parts = clean.split('|');
  const packname = (parts[0] || '').trim() || 'XENIUS AI';
  const author = (parts.slice(1).join('|') || '').trim() || fallbackAuthor || 'Bot WhatsApp';
  return { packname, author };
}

function addWebpExif(webpBuffer, packname, author) {
  const json = JSON.stringify({
    'sticker-pack-id': `com.xenius.audiosticker.${Date.now()}`,
    'sticker-pack-name': packname,
    'sticker-pack-publisher': author,
    'emojis': ['🎵', '✨']
  });
  const jsonBuf = Buffer.from(json, 'utf8');
  const exifHeader = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00
  ]);
  exifHeader.writeUInt32LE(jsonBuf.length, 14);
  const exifPayload = Buffer.concat([exifHeader, jsonBuf]);
  const pad = exifPayload.length % 2 === 1 ? Buffer.from([0x00]) : Buffer.alloc(0);
  const exifChunk = Buffer.concat([
    Buffer.from('EXIF', 'ascii'),
    (() => {
      const lenBuf = Buffer.alloc(4);
      lenBuf.writeUInt32LE(exifPayload.length, 0);
      return lenBuf;
    })(),
    exifPayload,
    pad
  ]);

  if (webpBuffer.slice(0, 4).toString('ascii') !== 'RIFF' || webpBuffer.slice(8, 12).toString('ascii') !== 'WEBP') {
    return webpBuffer;
  }

  let out = Buffer.from(webpBuffer);
  const firstChunk = out.slice(12, 16).toString('ascii');
  if (firstChunk === 'VP8X' && out.length >= 30) {
    out[20] = out[20] | 0x08; // Aktifkan flag EXIF pada header VP8X
  }

  const combined = Buffer.concat([out, exifChunk]);
  combined.writeUInt32LE(combined.length - 8, 4);
  return combined;
}

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'xenius-asticker-'));
}

function cleanupDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {}
}

async function buildPhotoStickerAndAudio(photoBuf, audioBuf, packname, author) {
  const dir = makeTempDir();
  try {
    const imgIn = path.join(dir, 'photo.jpg');
    const audIn = path.join(dir, 'audio_in');
    const webpOut = path.join(dir, 'sticker.webp');
    const mp3Out = path.join(dir, 'audio.mp3');

    fs.writeFileSync(imgIn, photoBuf);
    fs.writeFileSync(audIn, audioBuf);

    const { duration } = await probeMedia(audIn);
    if (duration > MAX_DURATION + 0.5) {
      throw new Error(`Durasi audio/VN (${Math.ceil(duration)}d) melebihi batas maksimal ${MAX_DURATION} detik!`);
    }

    // 1. Konversi Foto -> Stiker WebP 512x512 + EXIF Pack | Author
    await runFfmpeg([
      '-y', '-i', imgIn,
      '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
      '-vcodec', 'libwebp',
      '-lossless', '0',
      '-q:v', '80',
      '-preset', 'default',
      '-an', '-vsync', '0',
      webpOut
    ]);

    // 2. Normalisasi Audio/VN maksimal 25 detik
    await runFfmpeg([
      '-y', '-i', audIn,
      '-t', String(MAX_DURATION),
      '-vn', '-acodec', 'libmp3lame', '-ab', '128k',
      mp3Out
    ]);

    const stickerBuf = addWebpExif(fs.readFileSync(webpOut), packname, author);
    const audioOutBuf = fs.readFileSync(mp3Out);
    return { stickerBuf, audioOutBuf };
  } finally {
    cleanupDir(dir);
  }
}

async function buildVideoStickerAndAudio(videoBuf, packname, author) {
  const dir = makeTempDir();
  try {
    const vidIn = path.join(dir, 'video.mp4');
    const webpOut = path.join(dir, 'anim.webp');
    const mp3Out = path.join(dir, 'sound.mp3');

    fs.writeFileSync(vidIn, videoBuf);

    const { duration, hasAudio } = await probeMedia(vidIn);
    if (duration > MAX_DURATION + 0.5) {
      throw new Error(`Durasi video (${Math.ceil(duration)}d) melebihi batas maksimal ${MAX_DURATION} detik!`);
    }

    // 1. Video -> Stiker GIF (Animated WebP)
    await runFfmpeg([
      '-y', '-i', vidIn,
      '-t', String(MAX_DURATION),
      '-vf', 'fps=10,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
      '-vcodec', 'libwebp',
      '-lossless', '0',
      '-q:v', '65',
      '-loop', '0',
      '-preset', 'default',
      '-an', '-vsync', '0',
      webpOut
    ]);

    let rawWebp = fs.readFileSync(webpOut);
    // Kompres ulang otomatis jika ukuran stiker animasi melebihi 950 KB
    if (rawWebp.length > 950 * 1024) {
      await runFfmpeg([
        '-y', '-i', vidIn,
        '-t', String(MAX_DURATION),
        '-vf', 'fps=8,scale=384:384:force_original_aspect_ratio=decrease,pad=384:384:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
        '-vcodec', 'libwebp',
        '-lossless', '0',
        '-q:v', '50',
        '-loop', '0',
        '-preset', 'default',
        '-an', '-vsync', '0',
        webpOut
      ]);
      rawWebp = fs.readFileSync(webpOut);
    }

    const stickerBuf = addWebpExif(rawWebp, packname, author);

    // 2. Ekstrak suara dari video (jika video memiliki audio)
    let audioOutBuf = null;
    if (hasAudio) {
      try {
        await runFfmpeg([
          '-y', '-i', vidIn,
          '-t', String(MAX_DURATION),
          '-vn', '-acodec', 'libmp3lame', '-ab', '128k',
          mp3Out
        ]);
        audioOutBuf = fs.readFileSync(mp3Out);
      } catch (_) {}
    }

    return { stickerBuf, audioOutBuf };
  } finally {
    cleanupDir(dir);
  }
}

const GUIDE_TEXT = [
  '🎵 *AUDIO STICKER*',
  '',
  '*VERSI FOTO*',
  '1. Kirim/Reply foto dengan *.audiosticker*',
  '2. Sesi dibuka selama *60 detik*',
  '3. Reply audio / VN (maks 25d) dengan *.audiosticker*',
  '',
  '*VERSI VIDEO*',
  '• Kirim/Reply video (maks 25d) dengan *.audiosticker*',
  '• Otomatis jadi stiker GIF + suara dari video',
  '• Custom: *.audiosticker Pack | Author*'
].join('\n');

module.exports = [
  {
    name: 'audiosticker',
    aliases: ['asticker', 'stikeraudio', 'saudio'],
    category: 'maker',
    description: 'Buat stiker foto/video dengan audio (maks 25d) + custom Pack | Author',
    async execute({ sock, m, text, reply }) {
      const chat = m.key.remoteJid;
      const sender = m.key.participant || chat;
      const sessionKey = `${chat}:${sender}`;
      const media = m.media;
      const meta = parsePackAuthor(text, m.pushName);

      if (media?.tooLarge) {
        return reply('⚠️ Ukuran media terlalu besar (maksimal 25 MB).');
      }

      const existing = photoSessions.get(sessionKey);
      const isSessionValid = existing && (Date.now() - existing.createdAt <= SESSION_TTL);
      if (existing && !isSessionValid) {
        clearTimeout(existing.timer);
        photoSessions.delete(sessionKey);
      }

      // 1. Jika mengirim/reply FOTO -> buka sesi 60 detik
      if (media?.type === 'image' && media.base64) {
        if (existing?.timer) clearTimeout(existing.timer);
        const timer = setTimeout(() => photoSessions.delete(sessionKey), SESSION_TTL);
        photoSessions.set(sessionKey, {
          photoBuf: Buffer.from(media.base64, 'base64'),
          packname: meta.packname,
          author: meta.author,
          hasCustomText: Boolean(text && text.trim()),
          createdAt: Date.now(),
          timer
        });
        return reply(
          `📸 *Foto tersimpan!*\n` +
          `• *Pack:* ${meta.packname}\n` +
          `• *Author:* ${meta.author}\n\n` +
          `⏳ Sesi dibuka selama *60 detik*. Sekarang kirim atau reply *audio / VN (maks 25d)* dengan perintah *.audiosticker*`
        );
      }

      // 2. Jika mengirim/reply AUDIO / VN -> gabungkan dengan foto di sesi
      if (media?.type === 'audio' && media.base64) {
        if (!isSessionValid) {
          return reply('⚠️ Tidak ada sesi foto aktif (atau sesi 60 detik sudah habis).\nKirim/Reply foto dengan *.audiosticker* terlebih dahulu!');
        }
        if (media.seconds && media.seconds > MAX_DURATION) {
          return reply(`⚠️ Durasi audio/VN (${media.seconds}d) melebihi batas maksimal *${MAX_DURATION} detik*!`);
        }

        clearTimeout(existing.timer);
        photoSessions.delete(sessionKey);

        const finalPack = text && text.trim() ? meta.packname : existing.packname;
        const finalAuthor = text && text.trim() ? meta.author : existing.author;

        await reply('⏳ Membuat Audio Sticker (Foto + Audio)...');
        try {
          const audioBuf = Buffer.from(media.base64, 'base64');
          const { stickerBuf, audioOutBuf } = await buildPhotoStickerAndAudio(
            existing.photoBuf,
            audioBuf,
            finalPack,
            finalAuthor
          );
          await sock.sendMessage(chat, { sticker: stickerBuf, packname: finalPack, author: finalAuthor }, { quoted: m });
          await sock.sendMessage(chat, { audio: audioOutBuf, ptt: Boolean(media.ptt) }, { quoted: m });
        } catch (e) {
          await reply(`❌ Gagal membuat Audio Sticker: ${e.message}`);
        }
        return;
      }

      // 3. Jika mengirim/reply VIDEO -> langsung stiker GIF + suara dari video
      if (media?.type === 'video' && media.base64) {
        if (media.seconds && media.seconds > MAX_DURATION) {
          return reply(`⚠️ Durasi video (${media.seconds}d) melebihi batas maksimal *${MAX_DURATION} detik*!`);
        }

        await reply('⏳ Mengubah video menjadi Stiker GIF + Suara...');
        try {
          const videoBuf = Buffer.from(media.base64, 'base64');
          const { stickerBuf, audioOutBuf } = await buildVideoStickerAndAudio(
            videoBuf,
            meta.packname,
            meta.author
          );
          await sock.sendMessage(chat, { sticker: stickerBuf, packname: meta.packname, author: meta.author }, { quoted: m });
          if (audioOutBuf) {
            await sock.sendMessage(chat, { audio: audioOutBuf, ptt: false }, { quoted: m });
          } else {
            await reply('ℹ️ Stiker GIF terkirim (video tidak memiliki trek suara).');
          }
        } catch (e) {
          await reply(`❌ Gagal membuat Audio Sticker dari video: ${e.message}`);
        }
        return;
      }

      return reply(GUIDE_TEXT);
    }
  }
];
