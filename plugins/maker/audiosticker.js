const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, execFileSync } = require('child_process');

const MAX_DURATION = 25;
const SESSION_TTL = 60 * 1000; // 60 detik
const MAX_STICKER_BYTES = 480 * 1024; // <= 480 KB agar auto-play di WhatsApp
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

function runFfmpeg(args, fullLog = false) {
  return new Promise((resolve, reject) => {
    const bin = USE_LOCAL_FFMPEG ? 'ffmpeg' : 'proot-distro';
    const finalArgs = USE_LOCAL_FFMPEG
      ? args
      : ['login', 'ubuntu', '--', 'ffmpeg', ...args];

    execFile(bin, finalArgs, { maxBuffer: 30 * 1024 * 1024 }, (err, stdout, stderr) => {
      const outStr = String(stdout || '');
      const errStr = String(stderr || '');
      if (err) {
        return reject(new Error(fullLog ? errStr : errStr.slice(-350) || err.message));
      }
      resolve({ stdout: outStr, stderr: errStr });
    });
  });
}

async function probeDuration(filePath) {
  let info = '';
  try {
    const res = await runFfmpeg(['-i', filePath], true);
    info = res.stderr;
  } catch (e) {
    info = e.message || '';
  }
  const m = info.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/i);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + parseFloat(m[3]) : 0;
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
    'emojis': ['🎵', '🔊']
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

  const out = Buffer.from(webpBuffer);
  const firstChunk = out.slice(12, 16).toString('ascii');
  if (firstChunk === 'VP8X' && out.length >= 30) {
    out[20] = out[20] | 0x08;
  }

  const combined = Buffer.concat([out, exifChunk]);
  combined.writeUInt32LE(combined.length - 8, 4);
  return combined;
}

async function encodeOpusAudio(inputPath, outDir) {
  const oggOut = path.join(outDir, 'sticker_audio.ogg');
  const m4aOut = path.join(outDir, 'sticker_audio.m4a');
  const opusArgs = [
    '-y', '-i', inputPath,
    '-t', String(MAX_DURATION),
    '-vn', '-c:a', 'libopus', '-b:a', '48k', '-ar', '48000', '-ac', '1',
    '-f', 'ogg',
    oggOut
  ];

  for (const useProot of [true, false]) {
    try {
      if (useProot) {
        await new Promise((resolve, reject) => {
          execFile('proot-distro', ['login', 'ubuntu', '--', 'ffmpeg', ...opusArgs], { maxBuffer: 25 * 1024 * 1024 }, (err) => {
            if (err) return reject(err);
            resolve();
          });
        });
      } else {
        await runFfmpeg(opusArgs);
      }
      if (fs.existsSync(oggOut)) {
        const buf = fs.readFileSync(oggOut);
        if (buf.length >= 256 && buf.includes(Buffer.from('OpusHead'))) {
          return { buffer: buf, mimetype: 'audio/ogg; codecs=opus' };
        }
      }
    } catch {}
  }

  try {
    await runFfmpeg([
      '-y', '-i', inputPath,
      '-t', String(MAX_DURATION),
      '-vn', '-c:a', 'aac', '-b:a', '64k', '-ar', '44100', '-ac', '1',
      '-movflags', '+faststart', '-f', 'mp4',
      m4aOut
    ]);
    if (fs.existsSync(m4aOut) && fs.statSync(m4aOut).size >= 256) {
      return { buffer: fs.readFileSync(m4aOut), mimetype: 'audio/mp4' };
    }
  } catch {}

  return null;
}

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'xenius-asticker-'));
}

function cleanupDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {}
}

async function buildPhotoAudioSticker(photoBuf, audioBuf, packname, author) {
  const dir = makeTempDir();
  try {
    const imgIn = path.join(dir, 'photo.jpg');
    const audIn = path.join(dir, 'audio_in');
    const webpOut = path.join(dir, 'sticker.webp');

    fs.writeFileSync(imgIn, photoBuf);
    fs.writeFileSync(audIn, audioBuf);

    const duration = await probeDuration(audIn);
    if (duration > MAX_DURATION + 0.5) {
      throw new Error(`Durasi audio/VN (${Math.ceil(duration)}d) melebihi batas maksimal ${MAX_DURATION} detik!`);
    }

    await runFfmpeg([
      '-y', '-i', imgIn,
      '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
      '-vcodec', 'libwebp',
      '-lossless', '0',
      '-q:v', '80',
      '-preset', 'default',
      '-an',
      webpOut
    ]);

    const encodedAudio = await encodeOpusAudio(audIn, dir);
    if (!encodedAudio) {
      throw new Error('File audio/VN tidak terbaca atau kosong.');
    }

    const stickerBuf = addWebpExif(fs.readFileSync(webpOut), packname, author);
    return {
      stickerBuf,
      audioOutBuf: encodedAudio.buffer,
      audioMimetype: encodedAudio.mimetype,
      seconds: Math.min(MAX_DURATION, Math.max(1, Math.round(duration || 1)))
    };
  } finally {
    cleanupDir(dir);
  }
}

async function buildVideoAudioSticker(videoBuf, packname, author) {
  const dir = makeTempDir();
  try {
    const vidIn = path.join(dir, 'video.mp4');
    const webpOut = path.join(dir, 'anim.webp');

    fs.writeFileSync(vidIn, videoBuf);

    const duration = await probeDuration(vidIn);
    if (duration > MAX_DURATION + 0.5) {
      throw new Error(`Durasi video (${Math.ceil(duration)}d) melebihi batas maksimal ${MAX_DURATION} detik!`);
    }

    const presets = [
      { fps: 10, size: 420, q: 58 },
      { fps: 8,  size: 320, q: 42 },
      { fps: 7,  size: 270, q: 32 },
      { fps: 6,  size: 224, q: 25 }
    ];

    let rawWebp = null;
    for (const p of presets) {
      await runFfmpeg([
        '-y', '-i', vidIn,
        '-t', String(MAX_DURATION),
        '-vf', `fps=${p.fps},scale=${p.size}:${p.size}:force_original_aspect_ratio=decrease,pad=${p.size}:${p.size}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`,
        '-vcodec', 'libwebp',
        '-lossless', '0',
        '-q:v', String(p.q),
        '-loop', '0',
        '-preset', 'default',
        '-an',
        webpOut
      ]);
      rawWebp = fs.readFileSync(webpOut);
      if (rawWebp.length <= MAX_STICKER_BYTES) break;
    }

    const stickerBuf = addWebpExif(rawWebp, packname, author);
    let audioOutBuf = null;
    let audioMimetype = 'audio/ogg; codecs=opus';
    try {
      const enc = await encodeOpusAudio(vidIn, dir);
      if (enc) {
        audioOutBuf = enc.buffer;
        audioMimetype = enc.mimetype;
      }
    } catch (_) {}

    return {
      stickerBuf,
      audioOutBuf,
      audioMimetype,
      seconds: Math.min(MAX_DURATION, Math.max(1, Math.round(duration || 1)))
    };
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
  '• Otomatis jadi stiker GIF + suara tertanam di stiker',
  '• Custom: *.audiosticker Pack | Author*'
].join('\n');

module.exports = [
  {
    name: 'audiosticker',
    aliases: ['asticker', 'stikeraudio', 'saudio'],
    category: 'maker',
    description: 'Buat stiker foto/video dengan suara menempel langsung di dalam stiker',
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

      // 1. Kirim/Reply FOTO -> buka sesi 60 detik
      if (media?.type === 'image' && media.base64) {
        if (existing?.timer) clearTimeout(existing.timer);
        const timer = setTimeout(() => photoSessions.delete(sessionKey), SESSION_TTL);
        photoSessions.set(sessionKey, {
          photoBuf: Buffer.from(media.base64, 'base64'),
          packname: meta.packname,
          author: meta.author,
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

      // 2. Reply AUDIO / VN -> tanamkan suara langsung ke stiker foto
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
          const { stickerBuf, audioOutBuf, audioMimetype, seconds } = await buildPhotoAudioSticker(
            existing.photoBuf,
            audioBuf,
            finalPack,
            finalAuthor
          );
          await sock.sendMessage(
            chat,
            {
              sticker: stickerBuf,
              audio: audioOutBuf,
              seconds,
              mimetype: audioMimetype,
              packname: finalPack,
              author: finalAuthor
            },
            { quoted: m }
          );
        } catch (e) {
          await reply(`❌ Gagal membuat Audio Sticker: ${e.message}`);
        }
        return;
      }

      // 3. Kirim/Reply VIDEO -> langsung jadi 1 stiker GIF + suara menempel di dalam stiker
      if (media?.type === 'video' && media.base64) {
        if (media.seconds && media.seconds > MAX_DURATION) {
          return reply(`⚠️ Durasi video (${media.seconds}d) melebihi batas maksimal *${MAX_DURATION} detik*!`);
        }

        await reply('⏳ Mengubah video menjadi Stiker GIF + Suara...');
        try {
          const videoBuf = Buffer.from(media.base64, 'base64');
          const { stickerBuf, audioOutBuf, audioMimetype, seconds } = await buildVideoAudioSticker(
            videoBuf,
            meta.packname,
            meta.author
          );
          await sock.sendMessage(
            chat,
            {
              sticker: stickerBuf,
              audio: audioOutBuf,
              seconds,
              mimetype: audioMimetype,
              packname: meta.packname,
              author: meta.author
            },
            { quoted: m }
          );
          if (!audioOutBuf) {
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
