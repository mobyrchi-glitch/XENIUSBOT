const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, execFileSync } = require('child_process');

const HAS_LOCAL_FFMPEG = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

function gifToAnimatedWebp(gifBuf) {
  return new Promise((resolve, reject) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xenius-wink-'));
    const inGif = path.join(dir, 'wink.gif');
    const outWebp = path.join(dir, 'wink.webp');
    fs.writeFileSync(inGif, gifBuf);

    const ffArgs = [
      '-y', '-i', inGif,
      '-vf', 'fps=12,scale=320:320:force_original_aspect_ratio=decrease,pad=320:320:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
      '-vcodec', 'libwebp',
      '-lossless', '0',
      '-q:v', '60',
      '-loop', '0',
      '-an',
      outWebp
    ];

    const bin = HAS_LOCAL_FFMPEG ? 'ffmpeg' : 'proot-distro';
    const args = HAS_LOCAL_FFMPEG ? ffArgs : ['login', 'ubuntu', '--', 'ffmpeg', ...ffArgs];

    execFile(bin, args, { maxBuffer: 15 * 1024 * 1024 }, (err) => {
      try {
        if (err || !fs.existsSync(outWebp)) {
          return reject(err || new Error('Konversi WebP gagal'));
        }
        resolve(fs.readFileSync(outWebp));
      } finally {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
      }
    });
  });
}

module.exports = [
  {
    name: 'wink',
    aliases: ['kedip', 'animewink'],
    category: 'anime',
    description: 'Kirim stiker/GIF reaksi karakter anime mengedipkan mata',
    async execute({ sock, m, text, reply }) {
      const chat = m.key.remoteJid;
      try {
        let gifUrl = '';
        try {
          const r1 = await fetch('https://api.waifu.pics/sfw/wink');
          const j1 = await r1.json();
          gifUrl = j1?.url || '';
        } catch {}

        if (!gifUrl) {
          const r2 = await fetch('https://nekos.best/api/v2/wink');
          const j2 = await r2.json();
          gifUrl = j2?.results?.[0]?.url || '';
        }

        if (!gifUrl) {
          throw new Error('Gagal mengambil GIF wink dari server anime.');
        }

        const mediaRes = await fetch(gifUrl);
        const buf = Buffer.from(await mediaRes.arrayBuffer());

        if (String(text || '').trim().toLowerCase() === 'img') {
          return await sock.sendMessage(
            chat,
            { image: buf, caption: '😉 *Anime Wink!*' },
            { quoted: m }
          );
        }

        const webpBuf = await gifToAnimatedWebp(buf);
        await sock.sendMessage(
          chat,
          { sticker: webpBuf, packname: 'XENIUS ANIME', author: 'Wink 😉' },
          { quoted: m }
        );
      } catch (e) {
        await reply(`❌ Gagal memuat .wink: ${e.message}`);
      }
    }
  }
];
