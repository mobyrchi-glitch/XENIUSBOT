const { getMediaMsg, downloadMedia, hash, rand } = require('../../lib/utils');
let Jimp = null; try { Jimp = require('jimp'); } catch (_) {}

const clamp255 = v => Math.max(0, Math.min(255, Math.round(v)));
const mix = (c, n = 35) => i => i.color([{ apply: 'mix', params: [c, n] }]);

function scanRGB(img, fn) {
  const { width: w, height: h } = img.bitmap;
  img.scan(0, 0, w, h, function (x, y, idx) {
    const d = this.bitmap.data;
    const [r, g, b] = fn(d[idx], d[idx + 1], d[idx + 2], x, y, w, h);
    d[idx] = clamp255(r); d[idx + 1] = clamp255(g); d[idx + 2] = clamp255(b);
  });
  return img;
}

const EXTRA_FILTERS = [
  ['matrix', 'Efek matriks hijau neon', i => scanRGB(i, (r, g, b) => [r * 0.1, (r + g + b) * 0.48, b * 0.12])],
  ['thermal', 'Kamera termal panas', i => scanRGB(i, (r, g, b) => {
    const l = (r + g + b) / 3;
    return l < 85 ? [0, l * 2, 255 - l] : l < 170 ? [(l - 85) * 3, 255, 0] : [255, 255 - (l - 170) * 3, 0];
  })],
  ['nightvision', 'Penglihatan malam hijau', i => scanRGB(i, (r, g, b) => {
    const l = (r * 0.3 + g * 0.59 + b * 0.11) * 1.25;
    return [l * 0.15, l, l * 0.2];
  })],
  ['xray', 'Efek sinar-X negatif biru', i => scanRGB(i, (r, g, b) => {
    const l = 255 - (r + g + b) / 3;
    return [l * 0.5, l * 0.85, l * 1.15];
  })],
  ['gameboy', 'Palet hijau klasik GameBoy', i => scanRGB(i, (r, g, b) => {
    const l = (r + g + b) / 3;
    if (l < 64) return [15, 56, 15];
    if (l < 128) return [48, 98, 48];
    if (l < 192) return [139, 172, 15];
    return [155, 188, 15];
  })],
  ['blueprint', 'Cetak biru arsitektur', i => scanRGB(i, (r, g, b) => {
    const l = (r + g + b) / 3;
    return [l * 0.25, l * 0.55 + 40, l * 0.65 + 110];
  })],
  ['crimson', 'Nuansa merah gelap dramatis', i => scanRGB(i, (r, g, b) => [r * 1.25 + 20, g * 0.45, b * 0.45])],
  ['emerald', 'Nuansa zamrud mewah', i => scanRGB(i, (r, g, b) => [r * 0.4, g * 1.2 + 15, b * 0.65])],
  ['sapphire', 'Nuansa safir biru dalam', i => scanRGB(i, (r, g, b) => [r * 0.4, g * 0.65, b * 1.25 + 20])],
  ['amber', 'Nuansa emas hangat amber', i => scanRGB(i, (r, g, b) => [r * 1.2 + 20, g * 0.95 + 10, b * 0.35])],
  ['violetglow', 'Cahaya ungu neon Xenius', i => scanRGB(i, (r, g, b) => [r * 1.15 + 25, g * 0.55, b * 1.3 + 30])],
  ['pastel', 'Warna pastel lembut', i => i.brightness(0.12).contrast(-0.18).color([{ apply: 'saturate', params: [-15] }])],
  ['dramatic', 'Kontras tinggi dramatis', i => i.contrast(0.55).color([{ apply: 'saturate', params: [-20] }])],
  ['dreamy', 'Efek lembut mimpi', i => i.blur(2).brightness(0.1).color([{ apply: 'mix', params: ['#ffd1dc', 20] }])],
  ['glitchrgb', 'Pergeseran kanal warna RGB', i => {
    const c = i.clone();
    const { width: w, height: h } = i.bitmap;
    i.scan(0, 0, w, h, function (x, y, idx) {
      const rx = Math.min(w - 1, x + 8), bx = Math.max(0, x - 8);
      this.bitmap.data[idx] = c.bitmap.data[(y * w + rx) * 4];
      this.bitmap.data[idx + 2] = c.bitmap.data[(y * w + bx) * 4 + 2];
    });
    return i;
  }],
  ['scanline', 'Garis monitor CRT retro', i => scanRGB(i, (r, g, b, x, y) => (y % 3 === 0 ? [r * 0.55, g * 0.55, b * 0.55] : [r, g, b]))],
  ['gridlines', 'Overlay kisi-kisi kotak', i => scanRGB(i, (r, g, b, x, y) => ((x % 32 === 0 || y % 32 === 0) ? [139, 92, 246] : [r, g, b]))],
  ['vignette', 'Gelap di tepi foto (vignette)', i => scanRGB(i, (r, g, b, x, y, w, h) => {
    const dx = (x - w / 2) / (w / 2), dy = (y - h / 2) / (h / 2);
    const f = Math.max(0.25, 1 - (dx * dx + dy * dy) * 0.55);
    return [r * f, g * f, b * f];
  })],
  ['spotlight', 'Sorotan lampu tengah', i => scanRGB(i, (r, g, b, x, y, w, h) => {
    const dx = (x - w / 2) / (w / 2), dy = (y - h / 2) / (h / 2);
    const f = Math.max(0.12, 1 - (dx * dx + dy * dy) * 0.85);
    return [r * f, g * f, b * f];
  })],
  ['solarize', 'Efek solarisasi cahaya', i => scanRGB(i, (r, g, b) => [r > 128 ? 255 - r : r, g > 128 ? 255 - g : g, b > 128 ? 255 - b : b])],
  ['duored', 'Duotone hitam-merah', i => scanRGB(i, (r, g, b) => { const t = (r + g + b) / 765; return [t * 240, t * 25, t * 35]; })],
  ['duogold', 'Duotone hitam-emas', i => scanRGB(i, (r, g, b) => { const t = (r + g + b) / 765; return [t * 255, t * 205, t * 40]; })],
  ['duocyan', 'Duotone biru tua-cyan', i => scanRGB(i, (r, g, b) => { const t = (r + g + b) / 765; return [10 + t * 20, 20 + t * 210, 50 + t * 205]; })],
  ['duopink', 'Duotone ungu-pink', i => scanRGB(i, (r, g, b) => { const t = (r + g + b) / 765; return [45 + t * 210, 10 + t * 95, 70 + t * 145]; })],
  ['sketch', 'Sketsa pensil abu-abu', i => i.greyscale().contrast(0.65).brightness(0.15)],
  ['comic', 'Gaya komik kontras', i => i.posterize(6).contrast(0.35).color([{ apply: 'saturate', params: [35] }])],
  ['retro80', 'Warna retro tahun 80-an', i => i.color([{ apply: 'mix', params: ['#ff0080', 22] }, { apply: 'mix', params: ['#00ffff', 15] }]).contrast(0.15)],
  ['arctic', 'Nuansa dingin kutub es', i => mix('#a5f3fc', 35)(i)],
  ['sahara', 'Nuansa pasir hangat gurun', i => mix('#f59e0b', 30)(i)],
  ['lavender', 'Nuansa bunga lavender', i => mix('#c084fc', 32)(i)],
  ['mint', 'Nuansa hijau mint segar', i => mix('#6ee7b7', 30)(i)],
  ['rose', 'Nuansa mawar merah muda', i => mix('#fda4af', 32)(i)],
  ['coffee', 'Nuansa cokelat kopi hangat', i => i.sepia().color([{ apply: 'mix', params: ['#4b3621', 35] }])],
  ['midnight', 'Nuansa biru tengah malam', i => mix('#1e1b4b', 45)(i)],
  ['goldframe', 'Bingkai emas elegan', (i, J) => { const b = 20; return new J(i.bitmap.width + 2 * b, i.bitmap.height + 2 * b, 0xD4AF37FF).composite(i, b, b); }],
  ['whiteframe', 'Bingkai putih galeri', (i, J) => { const b = 28; return new J(i.bitmap.width + 2 * b, i.bitmap.height + 2 * b, 0xFFFFFFFF).composite(i, b, b); }],
  ['blackframe', 'Bingkai hitam sinematik', (i, J) => { const b = 28; return new J(i.bitmap.width + 2 * b, i.bitmap.height + 2 * b, 0x090516FF).composite(i, b, b); }],
  ['neonframe', 'Bingkai ganda violet-cyan', (i, J) => {
    const o1 = new J(i.bitmap.width + 16, i.bitmap.height + 16, 0x06B6D4FF).composite(i, 8, 8);
    return new J(o1.bitmap.width + 16, o1.bitmap.height + 16, 0x8B5CF6FF).composite(o1, 8, 8);
  }],
  ['cinema', 'Letterbox hitam sinematik atas-bawah', (i, J) => {
    const barH = Math.max(24, Math.round(i.bitmap.height * 0.12));
    return new J(i.bitmap.width, i.bitmap.height + 2 * barH, 0x000000FF).composite(i, 0, barH);
  }],
  ['portrait', 'Crop rasio potret 4:5', i => i.cover(800, 1000)],
  ['story', 'Crop rasio Story 9:16', i => i.cover(720, 1280)],
  ['banner', 'Crop rasio Banner 3:1', i => i.cover(1200, 400)],
  ['avatar', 'Crop avatar 256x256 lingkaran', i => i.cover(256, 256).circle()],
  ['tiny', 'Perkecil ke ikon 64x64', i => i.cover(64, 64)],
  ['pixel4', 'Pikselasi sangat halus (4px)', i => i.pixelate(4)],
  ['pixel24', 'Pikselasi kasar retro (24px)', i => i.pixelate(24)],
  ['blurheavy', 'Blur kuat privasi (18px)', i => i.blur(18)],
  ['tiltleft', 'Miringkan kiri 15 derajat', i => i.rotate(15)],
  ['tiltright', 'Miringkan kanan 15 derajat', i => i.rotate(-15)],
  ['flipboth', 'Balik horizontal dan vertikal', i => i.flip(true, true)]
];

const list = EXTRA_FILTERS.map(([name, desc, fn]) => ({
  name,
  category: 'maker',
  cooldown: 4,
  description: desc,
  async execute({ sock, m, prefix }) {
    if (!Jimp) return sock.sendMessage(m.chat, { text: '⚠️ Modul `jimp` belum terpasang.' }, { quoted: m });
    const media = getMediaMsg(m, ['imageMessage']);
    if (!media) return sock.sendMessage(m.chat, { text: `🖼️ Kirim atau balas gambar dengan *${prefix}${name}*` }, { quoted: m });
    try {
      let img = await Jimp.read(await downloadMedia(media.node, 'image'));
      if (Math.max(img.bitmap.width, img.bitmap.height) > 1024) img.scaleToFit(1024, 1024);
      const res = (await fn(img, Jimp)) || img;
      await sock.sendMessage(m.chat, { image: await res.getBufferAsync(Jimp.MIME_PNG), caption: `✅ ${name}` }, { quoted: m });
    } catch (e) {
      await sock.sendMessage(m.chat, { text: `⚠️ Gagal memproses gambar: ${e.message}` }, { quoted: m });
    }
  }
}));

async function renderCard(sock, m, run) {
  if (!Jimp) return sock.sendMessage(m.chat, { text: '⚠️ Modul `jimp` belum terpasang.' }, { quoted: m });
  try {
    const img = await run(Jimp);
    await sock.sendMessage(m.chat, { image: await img.getBufferAsync(Jimp.MIME_PNG) }, { quoted: m });
  } catch (e) {
    await sock.sendMessage(m.chat, { text: `⚠️ Gagal membuat gambar: ${e.message}` }, { quoted: m });
  }
}

const GENERATORS = [
  ['neontext', 'Banner teks Cyber Neon Violet', (J, t) => J.loadFont(J.FONT_SANS_64_WHITE).then(f => new J(900, 300, 0x090516FF).print(f, 30, 110, { text: t.slice(0, 40), alignmentX: J.HORIZONTAL_ALIGN_CENTER }, 840))],
  ['cybercard', 'Kartu pengumuman Cyber Cyan', (J, t) => J.loadFont(J.FONT_SANS_32_BLACK).then(f => new J(800, 320, 0x06B6D4FF).print(f, 40, 120, { text: t.slice(0, 90), alignmentX: J.HORIZONTAL_ALIGN_CENTER }, 720))],
  ['goldcard', 'Kartu ucapan emas mewah', (J, t) => J.loadFont(J.FONT_SANS_32_BLACK).then(f => new J(800, 320, 0xFBBF24FF).print(f, 40, 120, { text: t.slice(0, 90), alignmentX: J.HORIZONTAL_ALIGN_CENTER }, 720))],
  ['darknote', 'Catatan minimalis latar gelap', (J, t) => J.loadFont(J.FONT_SANS_32_WHITE).then(f => new J(720, 420, 0x111827FF).print(f, 40, 60, { text: t.slice(0, 220), alignmentX: J.HORIZONTAL_ALIGN_LEFT }, 640))],
  ['whitenote', 'Catatan bersih latar putih', (J, t) => J.loadFont(J.FONT_SANS_32_BLACK).then(f => new J(720, 420, 0xF9FAFBFF).print(f, 40, 60, { text: t.slice(0, 220), alignmentX: J.HORIZONTAL_ALIGN_LEFT }, 640))],
  ['crimsonbanner', 'Banner peringatan merah', (J, t) => J.loadFont(J.FONT_SANS_64_WHITE).then(f => new J(900, 280, 0x991B1BFF).print(f, 30, 100, { text: t.slice(0, 36), alignmentX: J.HORIZONTAL_ALIGN_CENTER }, 840))],
  ['emeraldbanner', 'Banner sukses hijau zamrud', (J, t) => J.loadFont(J.FONT_SANS_64_WHITE).then(f => new J(900, 280, 0x065F46FF).print(f, 30, 100, { text: t.slice(0, 36), alignmentX: J.HORIZONTAL_ALIGN_CENTER }, 840))],
  ['stamp', 'Stempel teks kotak tebal', (J, t) => J.loadFont(J.FONT_SANS_64_WHITE).then(f => new J(600, 200, 0xDC2626FF).print(f, 20, 65, { text: t.toUpperCase().slice(0, 18), alignmentX: J.HORIZONTAL_ALIGN_CENTER }, 560))],
  ['noiseimg', 'Gambar tekstur noise acak', (J, t) => {
    const h = hash(t || String(Date.now()));
    const img = new J(256, 256, 0x000000FF);
    return img.scan(0, 0, 256, 256, function (x, y, idx) {
      const v = ((x * 37 + y * 91 + h) ^ (x * y)) & 255;
      this.bitmap.data[idx] = v; this.bitmap.data[idx + 1] = (v * 2) & 255; this.bitmap.data[idx + 2] = 255 - v;
    });
  }],
  ['checkerboard', 'Gambar pola papan catur', (J) => {
    const img = new J(512, 512, 0xFFFFFFFF);
    return img.scan(0, 0, 512, 512, function (x, y, idx) {
      const dark = ((Math.floor(x / 64) + Math.floor(y / 64)) % 2) === 0;
      const c = dark ? 20 : 240;
      this.bitmap.data[idx] = c; this.bitmap.data[idx + 1] = c; this.bitmap.data[idx + 2] = c;
    });
  }]
];

for (const [name, desc, fn] of GENERATORS) {
  list.push({
    name,
    category: 'maker',
    cooldown: 4,
    description: desc,
    async execute({ sock, m, text, prefix }) {
      const t = text || 'XENIUS AI';
      if (!text && !['noiseimg', 'checkerboard'].includes(name)) {
        return sock.sendMessage(m.chat, { text: `Contoh: *${prefix}${name} Halo Dunia*` }, { quoted: m });
      }
      return renderCard(sock, m, J => fn(J, t));
    }
  });
}

module.exports = list;
