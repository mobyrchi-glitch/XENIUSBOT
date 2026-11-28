// Maker & Filter Gambar — memakai Jimp (pure JS, aman di Termux). Hanya JPG/PNG (stiker WebP tidak didukung Jimp).
const { getMediaMsg, downloadMedia, hash } = require('../../lib/utils');
let Jimp = null; try { Jimp = require('jimp'); } catch (_) {}

const mix = (c, n = 35) => i => i.color([{ apply: 'mix', params: [c, n] }]);
const num = (t, d, lo, hi) => { const v = parseFloat(t); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const lerp = (a, b, t) => Math.round(a + (b - a) * t);

function roundCorners(img, r) {
  const { width: w, height: h } = img.bitmap;
  img.scan(0, 0, w, h, function (x, y, idx) {
    const cx = x < r ? r : x >= w - r ? w - r - 1 : null;
    const cy = y < r ? r : y >= h - r ? h - r - 1 : null;
    if (cx !== null && cy !== null && (x - cx) ** 2 + (y - cy) ** 2 > r * r) this.bitmap.data[idx + 3] = 0;
  });
}
function mapLuma(img, c1, c2) {
  img.greyscale().scan(0, 0, img.bitmap.width, img.bitmap.height, function (x, y, idx) {
    const t = this.bitmap.data[idx] / 255, d = this.bitmap.data;
    d[idx] = lerp(c1[0], c2[0], t); d[idx + 1] = lerp(c1[1], c2[1], t); d[idx + 2] = lerp(c1[2], c2[2], t);
  });
}
const KERNEL = {
  sharpen: [[0, -1, 0], [-1, 5, -1], [0, -1, 0]],
  emboss: [[-2, -1, 0], [-1, 1, 1], [0, 1, 2]],
  edge: [[-1, -1, -1], [-1, 8, -1], [-1, -1, -1]]
};

// [nama, deskripsi, fungsi(img, arg, J)] — fungsi mengubah img in-place atau mengembalikan Jimp baru
const FILTERS = [
  ['greyscale', 'Hitam-putih', i => i.greyscale()],
  ['invert', 'Balik warna', i => i.invert()],
  ['sepia', 'Nuansa sepia', i => i.sepia()],
  ['blur', 'Blur (arg 1-20)', (i, a) => i.blur(Math.round(num(a, 5, 1, 20)))],
  ['pixelate', 'Pikselasi (arg ukuran)', (i, a) => i.pixelate(Math.round(num(a, 10, 2, 60)))],
  ['flip', 'Balik horizontal', i => i.flip(true, false)],
  ['flipv', 'Balik vertikal', i => i.flip(false, true)],
  ['mirror', 'Cermin kiri ke kanan', (i, a, J) => { const { width: w, height: h } = i.bitmap; const l = i.clone().crop(0, 0, Math.floor(w / 2), h); i.composite(l.clone().flip(true, false), Math.ceil(w / 2), 0); return i; }],
  ['mirrorv', 'Cermin atas ke bawah', i => { const { width: w, height: h } = i.bitmap; const t = i.clone().crop(0, 0, w, Math.floor(h / 2)); i.composite(t.clone().flip(false, true), 0, Math.ceil(h / 2)); return i; }],
  ['rotate', 'Putar (arg derajat)', (i, a) => i.rotate(num(a, 90, -360, 360))],
  ['rotateleft', 'Putar kiri 90°', i => i.rotate(90)],
  ['rotateright', 'Putar kanan 90°', i => i.rotate(-90)],
  ['rotate180', 'Putar 180°', i => i.rotate(180)],
  ['vaporwave', 'Gaya vaporwave', i => i.color([{ apply: 'saturate', params: [40] }, { apply: 'mix', params: ['#ff71ce', 25] }, { apply: 'mix', params: ['#01cdfe', 12] }])],
  ['brighten', 'Lebih terang', (i, a) => i.brightness(num(a, 0.25, 0, 1))],
  ['darken', 'Lebih gelap', (i, a) => i.brightness(-num(a, 0.25, 0, 1))],
  ['contrast', 'Kontras naik', (i, a) => i.contrast(num(a, 0.4, 0, 1))],
  ['lowcontrast', 'Kontras turun', (i, a) => i.contrast(-num(a, 0.4, 0, 1))],
  ['posterize', 'Posterisasi', (i, a) => i.posterize(Math.round(num(a, 5, 2, 20)))],
  ['dither', 'Dither 565', i => i.dither565()],
  ['normalize', 'Normalisasi warna', i => i.normalize()],
  ['fade', 'Pudar transparan', (i, a) => i.opacity(num(a, 0.5, 0.1, 1))],
  ['gaussian', 'Blur Gaussian', (i, a) => i.gaussian(Math.round(num(a, 4, 1, 15)))],
  ['sharpen', 'Pertajam', i => i.convolute(KERNEL.sharpen)],
  ['emboss', 'Efek timbul', i => i.convolute(KERNEL.emboss)],
  ['edge', 'Deteksi tepi', i => i.greyscale().convolute(KERNEL.edge)],
  ['threshold', 'Hitam-putih tegas', (i, a) => i.greyscale().threshold({ max: Math.round(num(a, 128, 1, 254)) })],
  ['duotone', 'Duotone violet-cyan Xenius', i => mapLuma(i, [9, 5, 22], [6, 182, 212])],
  ['sunset', 'Nuansa senja', i => mix('#ff7e5f')(i)],
  ['ocean', 'Nuansa laut', i => mix('#0077be')(i)],
  ['forest', 'Nuansa hutan', i => mix('#228B22', 30)(i)],
  ['cyberpunk', 'Gaya cyberpunk', i => i.contrast(0.2).color([{ apply: 'mix', params: ['#8B5CF6', 25] }, { apply: 'mix', params: ['#06B6D4', 15] }])],
  ['neon', 'Warna neon', i => i.contrast(0.4).color([{ apply: 'saturate', params: [60] }])],
  ['warm', 'Tone hangat', i => mix('#ff9900', 20)(i)],
  ['cold', 'Tone dingin', i => mix('#3399ff', 20)(i)],
  ['vintage', 'Gaya jadul', i => i.sepia().color([{ apply: 'mix', params: ['#d2b48c', 15] }]).contrast(-0.1)],
  ['noir', 'Film noir', i => i.greyscale().contrast(0.4).brightness(-0.1)],
  ['redtint', 'Tint merah', i => mix('#ff0000', 40)(i)],
  ['greentint', 'Tint hijau', i => mix('#00ff00', 40)(i)],
  ['bluetint', 'Tint biru', i => mix('#0000ff', 40)(i)],
  ['yellowtint', 'Tint kuning', i => mix('#ffff00', 40)(i)],
  ['purpletint', 'Tint ungu', i => mix('#8B5CF6', 40)(i)],
  ['pinktint', 'Tint pink', i => mix('#ff69b4', 40)(i)],
  ['circle', 'Potong lingkaran', i => { const s = Math.min(i.bitmap.width, i.bitmap.height); return i.cover(s, s).circle(); }],
  ['round', 'Sudut membulat', i => { roundCorners(i, Math.round(Math.min(i.bitmap.width, i.bitmap.height) * 0.12)); return i; }],
  ['border', 'Bingkai (arg warna)', (i, a, J) => { const b = Math.max(8, Math.round(i.bitmap.width * 0.03)); const o = new J(i.bitmap.width + 2 * b, i.bitmap.height + 2 * b, J.cssColorToHex(a || '#8B5CF6')); return o.composite(i, b, b); }],
  ['polaroid', 'Bingkai polaroid', (i, a, J) => { const o = new J(i.bitmap.width + 60, i.bitmap.height + 160, 0xffffffff); return o.composite(i, 30, 30); }],
  ['thumbnail', 'Perkecil ke 256px', i => i.scaleToFit(256, 256)],
  ['hd', 'Perbesar 2x + pertajam', i => { const f = i.bitmap.width * 2 > 2048 ? 1.5 : 2; return i.scale(f).convolute(KERNEL.sharpen); }],
  ['square', 'Crop persegi 512', i => i.cover(512, 512)],
  ['wide', 'Crop 16:9', i => i.cover(1280, 720)],
  ['zoom', 'Zoom tengah 2x', i => { const { width: w, height: h } = i.bitmap; return i.crop(Math.floor(w / 4), Math.floor(h / 4), Math.floor(w / 2), Math.floor(h / 2)); }],
  ['saturate', 'Warna lebih pekat', (i, a) => i.color([{ apply: 'saturate', params: [num(a, 40, 1, 100)] }])],
  ['desaturate', 'Warna lebih pudar', (i, a) => i.color([{ apply: 'desaturate', params: [num(a, 50, 1, 100)] }])],
  ['hue', 'Geser hue (arg derajat)', (i, a) => i.color([{ apply: 'hue', params: [num(a, 90, -360, 360)] }])]
];

function filterCmd([name, desc, fn]) {
  return {
    name, category: 'maker', cooldown: 4, description: desc,
    async execute({ sock, m, text, prefix }) {
      if (!Jimp) return sock.sendMessage(m.chat, { text: '⚠️ Modul `jimp` belum terpasang. Jalankan `npm install`.' }, { quoted: m });
      const media = getMediaMsg(m, ['imageMessage']);
      if (!media) return sock.sendMessage(m.chat, { text: `🖼️ Kirim atau balas *gambar* (JPG/PNG) dengan *${prefix}${name}*${/arg/.test(desc) ? ' ' + desc.match(/\(arg ([^)]+)\)/)?.[1] : ''}` }, { quoted: m });
      try {
        let img = await Jimp.read(await downloadMedia(media.node, 'image'));
        if (Math.max(img.bitmap.width, img.bitmap.height) > 1024) img.scaleToFit(1024, 1024);
        const res = (await fn(img, text, Jimp)) || img;
        await sock.sendMessage(m.chat, { image: await res.getBufferAsync(Jimp.MIME_PNG), caption: `✅ ${name}` }, { quoted: m });
      } catch (e) {
        await sock.sendMessage(m.chat, { text: `⚠️ Gagal memproses gambar: ${e.message}` }, { quoted: m });
      }
    }
  };
}

async function textTool(sock, m, run) {
  if (!Jimp) return sock.sendMessage(m.chat, { text: '⚠️ Modul `jimp` belum terpasang. Jalankan `npm install`.' }, { quoted: m });
  try { const img = await run(Jimp); await sock.sendMessage(m.chat, { image: await img.getBufferAsync(Jimp.MIME_PNG) }, { quoted: m }); }
  catch (e) { await sock.sendMessage(m.chat, { text: `⚠️ Gagal: ${e.message}` }, { quoted: m }); }
}
const usage = (sock, m, t) => sock.sendMessage(m.chat, { text: t }, { quoted: m });

const TEXT_TOOLS = [
  { name: 'brat', description: 'Teks gaya brat (hijau lime)', async execute({ sock, m, text, prefix }) {
    if (!text) return usage(sock, m, `Contoh: ${prefix}brat halo dunia`);
    return textTool(sock, m, async J => {
      const t = text.toLowerCase().slice(0, 200);
      const f = await J.loadFont(t.length <= 14 ? J.FONT_SANS_128_BLACK : t.length <= 60 ? J.FONT_SANS_64_BLACK : J.FONT_SANS_32_BLACK);
      const img = new J(512, 512, 0x8ACE00FF);
      img.print(f, 24, 24, { text: t, alignmentX: J.HORIZONTAL_ALIGN_LEFT }, 464, 464);
      return img.blur(1);
    });
  } },
  { name: 'qc', description: 'Quote card (nama|teks)', async execute({ sock, m, text, prefix, user }) {
    const [a, b] = text.includes('|') ? text.split('|') : [user.name, text];
    if (!b || !b.trim()) return usage(sock, m, `Contoh: ${prefix}qc Budi|Semangat ya!`);
    return textTool(sock, m, async J => {
      const f = await J.loadFont(J.FONT_SANS_32_WHITE);
      const msg = b.trim().slice(0, 400), W = 640, mh = J.measureTextHeight(f, msg, W - 80);
      const img = new J(W, mh + 130, 0x090516FF);
      img.scan(0, 0, 10, img.bitmap.height, function (x, y, idx) { this.bitmap.data[idx] = 139; this.bitmap.data[idx + 1] = 92; this.bitmap.data[idx + 2] = 246; });
      img.print(f, 40, 24, a.trim().slice(0, 40)).print(f, 40, 80, msg, W - 80);
      return img;
    });
  } },
  { name: 'boxtext', description: 'Teks dalam kotak', async execute({ sock, m, text, prefix }) {
    if (!text) return usage(sock, m, `Contoh: ${prefix}boxtext Xenius AI`);
    return textTool(sock, m, async J => {
      const f = await J.loadFont(J.FONT_SANS_64_WHITE), t = text.slice(0, 120);
      const h = J.measureTextHeight(f, t, 720);
      const img = new J(800, h + 80, 0x8B5CF6FF);
      return img.print(f, 40, 40, { text: t, alignmentX: J.HORIZONTAL_ALIGN_CENTER }, 720);
    });
  } },
  { name: 'meme', description: 'Meme (atas|bawah) pada gambar', async execute({ sock, m, text, prefix }) {
    const media = getMediaMsg(m, ['imageMessage']);
    if (!media || !text) return usage(sock, m, `Balas gambar: ${prefix}meme teks atas|teks bawah`);
    return textTool(sock, m, async J => {
      const img = await J.read(await downloadMedia(media.node, 'image')); img.scaleToFit(800, 800);
      const [top, bot] = text.split('|'); const fw = await J.loadFont(J.FONT_SANS_32_WHITE), fb = await J.loadFont(J.FONT_SANS_32_BLACK);
      const W = img.bitmap.width - 20, H = img.bitmap.height;
      const draw = (t, y) => { if (!t) return; for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) img.print(fb, 10 + dx, y + dy, { text: t.trim().toUpperCase(), alignmentX: J.HORIZONTAL_ALIGN_CENTER }, W); img.print(fw, 10, y, { text: t.trim().toUpperCase(), alignmentX: J.HORIZONTAL_ALIGN_CENTER }, W); };
      draw(top, 8); draw(bot, H - 70); return img;
    });
  } },
  { name: 'caption', description: 'Tambah teks di bawah gambar', async execute({ sock, m, text, prefix }) {
    const media = getMediaMsg(m, ['imageMessage']);
    if (!media || !text) return usage(sock, m, `Balas gambar: ${prefix}caption teksmu`);
    return textTool(sock, m, async J => {
      const img = await J.read(await downloadMedia(media.node, 'image')); img.scaleToFit(800, 800);
      const f = await J.loadFont(J.FONT_SANS_32_BLACK), W = img.bitmap.width, h = J.measureTextHeight(f, text, W - 40) + 40;
      const out = new J(W, img.bitmap.height + h, 0xffffffff).composite(img, 0, 0);
      return out.print(f, 20, img.bitmap.height + 20, { text, alignmentX: J.HORIZONTAL_ALIGN_CENTER }, W - 40);
    });
  } },
  { name: 'watermark', description: 'Watermark teks di pojok kanan bawah', async execute({ sock, m, text, prefix }) {
    const media = getMediaMsg(m, ['imageMessage']);
    if (!media || !text) return usage(sock, m, `Balas gambar: ${prefix}watermark @namamu`);
    return textTool(sock, m, async J => {
      const img = await J.read(await downloadMedia(media.node, 'image')); img.scaleToFit(1024, 1024);
      const f = await J.loadFont(J.FONT_SANS_32_WHITE), w = J.measureText(f, text);
      return img.print(f, Math.max(10, img.bitmap.width - w - 16), img.bitmap.height - 48, text);
    });
  } },
  { name: 'warnaimg', description: 'Gambar warna polos (hex/nama)', async execute({ sock, m, text, prefix }) {
    if (!text) return usage(sock, m, `Contoh: ${prefix}warnaimg #8B5CF6`);
    return textTool(sock, m, async J => new J(512, 512, J.cssColorToHex(text.trim())));
  } },
  { name: 'gradient', description: 'Gradasi dua warna (warna1 warna2)', async execute({ sock, m, args, prefix }) {
    if (args.length < 2) return usage(sock, m, `Contoh: ${prefix}gradient #8B5CF6 #06B6D4`);
    return textTool(sock, m, async J => {
      const a = J.intToRGBA(J.cssColorToHex(args[0])), b = J.intToRGBA(J.cssColorToHex(args[1]));
      const img = new J(512, 512, 0xffffffff);
      return img.scan(0, 0, 512, 512, function (x, y, idx) { const t = (x + y) / 1022, d = this.bitmap.data; d[idx] = lerp(a.r, b.r, t); d[idx + 1] = lerp(a.g, b.g, t); d[idx + 2] = lerp(a.b, b.b, t); d[idx + 3] = 255; });
    });
  } },
  { name: 'identicon', description: 'Avatar piksel unik dari teks', async execute({ sock, m, text, prefix, user }) {
    const seed = text || user.name; const h = hash(seed), h2 = hash(seed + '2');
    return textTool(sock, m, async J => {
      const col = [(h & 255) | 64, ((h >> 8) & 255) | 64, ((h >> 16) & 255) | 64];
      const img = new J(5, 5, 0x090516FF);
      for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) if (((h2 >> (y * 3 + x)) & 1) === 1) { const c = J.rgbaToInt(col[0], col[1], col[2], 255); img.setPixelColor(c, x, y); img.setPixelColor(c, 4 - x, y); }
      return img.resize(512, 512, J.RESIZE_NEAREST_NEIGHBOR);
    });
  } },
  { name: 'palette', description: 'Ambil 5 warna dominan dari gambar', async execute({ sock, m, prefix }) {
    const media = getMediaMsg(m, ['imageMessage']); if (!media) return usage(sock, m, `Balas gambar dengan ${prefix}palette`);
    if (!Jimp) return usage(sock, m, '⚠️ Modul `jimp` belum terpasang.');
    try {
      const img = (await Jimp.read(await downloadMedia(media.node, 'image'))).resize(48, 48);
      const bins = new Map();
      img.scan(0, 0, 48, 48, function (x, y, idx) { const d = this.bitmap.data; const k = [d[idx], d[idx + 1], d[idx + 2]].map(v => (v >> 5) << 5).join(','); bins.set(k, (bins.get(k) || 0) + 1); });
      const top = [...bins.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k.split(',').map(Number));
      const hex = top.map(c => '#' + c.map(v => (v + 16).toString(16).padStart(2, '0')).join('').toUpperCase());
      const sw = new Jimp(500, 100, 0xffffffff); top.forEach((c, i) => sw.scan(i * 100, 0, 100, 100, function (x, y, idx) { const d = this.bitmap.data; d[idx] = Math.min(255, c[0] + 16); d[idx + 1] = Math.min(255, c[1] + 16); d[idx + 2] = Math.min(255, c[2] + 16); }));
      await sock.sendMessage(m.chat, { image: await sw.getBufferAsync(Jimp.MIME_PNG), caption: `🎨 *PALET DOMINAN*\n${hex.join('\n')}` }, { quoted: m });
    } catch (e) { await usage(sock, m, `⚠️ Gagal: ${e.message}`); }
  } }
].map(x => ({ category: 'maker', cooldown: 4, ...x }));

module.exports = [...FILTERS.map(filterCmd), ...TEXT_TOOLS];
