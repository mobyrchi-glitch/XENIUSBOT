const dns = require('dns').promises;
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { execFile } = require('child_process');
const { cmd } = require('../../lib/factories');
const { fetchJSON, fetchText, fetchBuffer, getTarget, getMediaMsg, downloadMedia, fmt, jidNum } = require('../../lib/utils');
const { assertPublicUrl } = require('../../lib/safeurl');
const C = (...a) => cmd('tools', ...a);

const WMO = { 0: 'Cerah ☀️', 1: 'Cerah berawan 🌤️', 2: 'Berawan sebagian ⛅', 3: 'Mendung ☁️', 45: 'Berkabut 🌫️', 48: 'Kabut beku 🌫️', 51: 'Gerimis ringan 🌦️', 53: 'Gerimis 🌦️', 55: 'Gerimis lebat 🌧️', 56: 'Gerimis beku', 57: 'Gerimis beku lebat', 61: 'Hujan ringan 🌧️', 63: 'Hujan sedang 🌧️', 65: 'Hujan lebat 🌧️', 66: 'Hujan beku', 67: 'Hujan beku lebat', 71: 'Salju ringan ❄️', 73: 'Salju sedang ❄️', 75: 'Salju lebat ❄️', 77: 'Butiran salju', 80: 'Hujan lokal ringan 🌦️', 81: 'Hujan lokal sedang 🌧️', 82: 'Hujan lokal lebat ⛈️', 85: 'Hujan salju ringan', 86: 'Hujan salju lebat', 95: 'Badai petir ⛈️', 96: 'Badai petir + hujan es ⛈️', 99: 'Badai petir + hujan es lebat ⛈️' };
const net = (e, what) => { throw new Error(`Gagal mengambil ${what}: ${e.message}. Cek koneksi internet bot.`); };

module.exports = [
  C('cuaca', '<nama kota>', async t => {
    const g = await fetchJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(t)}&count=1&language=id`).catch(e => net(e, 'lokasi'));
    const p = g?.results?.[0]; if (!p) throw new Error(`Kota "${t}" tidak ditemukan.`);
    const w = await fetchJSON(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=3`).catch(e => net(e, 'cuaca'));
    const c = w.current, d = w.daily;
    const days = d.time.map((day, i) => `• ${day}: ${WMO[d.weather_code[i]] || '-'} ${Math.round(d.temperature_2m_min[i])}–${Math.round(d.temperature_2m_max[i])}°C, hujan ${d.precipitation_probability_max[i] ?? '-'}%`).join('\n');
    return `🌦️ *CUACA ${p.name.toUpperCase()}${p.admin1 ? ', ' + p.admin1 : ''}, ${p.country || ''}*\n${WMO[c.weather_code] || '-'}\n🌡️ ${c.temperature_2m}°C (terasa ${c.apparent_temperature}°C)\n💧 Kelembapan ${c.relative_humidity_2m}% • 🌬️ Angin ${c.wind_speed_10m} km/j\n━━━━━━━━━━━━━━\n${days}\n_Sumber: Open-Meteo_`;
  }, { desc: 'Cuaca & prakiraan 3 hari' }),
  {
    name: 'gempa', category: 'tools', description: 'Gempa terkini (BMKG)',
    async execute({ sock, m }) {
      try {
        const d = (await fetchJSON('https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json')).Infogempa.gempa;
        const t = `🌋 *GEMPA TERKINI (BMKG)*\n• Waktu     : ${d.Tanggal}, ${d.Jam}\n• Magnitudo : *${d.Magnitude}*\n• Kedalaman : ${d.Kedalaman}\n• Lokasi    : ${d.Wilayah}\n• Koordinat : ${d.Lintang}, ${d.Bujur}\n• Potensi   : ${d.Potensi}\n${d.Dirasakan ? `• Dirasakan : ${d.Dirasakan}\n` : ''}_Sumber: BMKG_`;
        if (d.Shakemap) { try { return await sock.sendMessage(m.chat, { image: await fetchBuffer(`https://data.bmkg.go.id/DataMKG/TEWS/${d.Shakemap}`), caption: t }, { quoted: m }); } catch (_) {} }
        await sock.sendMessage(m.chat, { text: t }, { quoted: m });
      } catch (e) { await sock.sendMessage(m.chat, { text: `⚠️ Gagal mengambil data BMKG: ${e.message}` }, { quoted: m }); }
    }
  },
  C('kurs', '<jumlah> <dari> <ke>  (mis. 100 usd idr)', async t => {
    const [v, a, b] = t.split(/\s+/); const n = parseFloat(v); if (isNaN(n) || !a || !b) throw new Error('Contoh: kurs 100 usd idr');
    const r = (await fetchJSON('https://open.er-api.com/v6/latest/USD').catch(e => net(e, 'kurs'))).rates; const A = a.toUpperCase(), B = b.toUpperCase();
    if (!r?.[A] || !r?.[B]) throw new Error('Kode mata uang tidak dikenal (pakai kode ISO, mis. USD, IDR, EUR).');
    return `💱 ${fmt(n)} ${A} = *${(n / r[A] * r[B]).toLocaleString('id-ID', { maximumFractionDigits: 2 })} ${B}*\n_Kurs referensi, bukan kurs jual-beli bank._`;
  }, { desc: 'Kurs mata uang' }),
  {
    name: 'qr', category: 'tools', description: 'Buat QR Code dari teks/URL',
    async execute({ sock, m, text, prefix }) {
      if (!text) return sock.sendMessage(m.chat, { text: `Contoh: ${prefix}qr https://contoh.com` }, { quoted: m });
      if (text.length > 900) return sock.sendMessage(m.chat, { text: 'Teks terlalu panjang (maks 900 karakter).' }, { quoted: m });
      try {
        let buf; try { buf = await require('qrcode').toBuffer(text, { width: 512, margin: 2 }); } catch (_) { buf = await fetchBuffer(`https://api.qrserver.com/v1/create-qr-code/?size=512x512&data=${encodeURIComponent(text)}`); }
        await sock.sendMessage(m.chat, { image: buf, caption: '✅ QR Code siap.' }, { quoted: m });
      } catch (e) { await sock.sendMessage(m.chat, { text: `⚠️ Gagal membuat QR: ${e.message}` }, { quoted: m }); }
    }
  },
  C('ipinfo', '<alamat IP>', async t => {
    if (!/^[0-9a-fA-F:.]{3,45}$/.test(t.trim())) throw new Error('Masukkan alamat IP yang valid.');
    const d = await fetchJSON(`https://ipapi.co/${t.trim()}/json/`).catch(e => net(e, 'info IP')); if (d.error) throw new Error(d.reason || 'IP tidak ditemukan.');
    return `🌐 *IP ${d.ip}*\n• Lokasi : ${d.city}, ${d.region}, ${d.country_name}\n• ISP/Org: ${d.org}\n• Zona   : ${d.timezone}\n• Koordinat: ${d.latitude}, ${d.longitude}\n_Lokasi IP hanya perkiraan kasar._`;
  }),
  C('shorturl', '<url>', async t => { if (!/^https?:\/\/\S+$/i.test(t.trim())) throw new Error('URL harus diawali http:// atau https://'); const r = await fetchText(`https://is.gd/create.php?format=simple&url=${encodeURIComponent(t.trim())}`).catch(e => net(e, 'short link')); return `🔗 ${r.trim()}`; }, { desc: 'Pendekkan URL (is.gd)' }),
  C('pingweb', '<url/domain>', async t => {
    const url = await assertPublicUrl(t.trim()); const t0 = Date.now();
    const r = await axios.get(url, { timeout: 10000, maxRedirects: 3, validateStatus: () => true, responseType: 'text', maxContentLength: 2e6 }).catch(e => { throw new Error(`Tidak dapat dijangkau: ${e.message}`); });
    return `${r.status < 400 ? '🟢' : '🔴'} *${url}*\nStatus: ${r.status}\nWaktu respons: ${Date.now() - t0} ms`;
  }, { desc: 'Cek website online/offline' }),
  C('dnslookup', '<domain>', async t => {
    const d = t.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0]; if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) throw new Error('Domain tidak valid.');
    const q = async (fn, ...a) => dns[fn](d, ...a).catch(() => []);
    const [A, AAAA, MX, NS, TXT] = await Promise.all([q('resolve4'), q('resolve6'), q('resolveMx'), q('resolveNs'), q('resolveTxt')]);
    if (![A, AAAA, MX, NS, TXT].some(x => x.length)) throw new Error('Tidak ada record DNS ditemukan.');
    return `🧭 *DNS ${d}*\nA: ${A.join(', ') || '-'}\nAAAA: ${AAAA.slice(0, 2).join(', ') || '-'}\nMX: ${MX.map(x => x.exchange).join(', ') || '-'}\nNS: ${NS.join(', ') || '-'}\nTXT: ${TXT.slice(0, 2).map(x => x.join('')).join(' | ').slice(0, 200) || '-'}`;
  }),
  {
    name: 'getpp', aliases: ['pp'], category: 'tools', description: 'Ambil foto profil (reply/mention, atau diri sendiri)',
    async execute({ sock, m, args }) {
      const jid = getTarget(m, args) || m.sender;
      try { const url = await sock.profilePictureUrl(jid, 'image'); await sock.sendMessage(m.chat, { image: await fetchBuffer(url), caption: `🖼️ Foto profil @${jidNum(jid)}`, mentions: [jid] }, { quoted: m }); }
      catch { await sock.sendMessage(m.chat, { text: 'Foto profil tidak tersedia atau disembunyikan oleh pemiliknya.' }, { quoted: m }); }
    }
  },
  {
    name: 'toimg', aliases: ['toimage'], category: 'tools', description: 'Ubah stiker (statis) jadi gambar',
    async execute({ sock, m, prefix }) {
      const media = getMediaMsg(m, ['stickerMessage']);
      if (!media) return sock.sendMessage(m.chat, { text: `Balas stiker dengan *${prefix}toimg*` }, { quoted: m });
      const tmp = process.env.TMPDIR || '/tmp', id = Date.now(), inp = path.join(tmp, `x_${id}.webp`), out = path.join(tmp, `x_${id}.png`);
      try {
        fs.writeFileSync(inp, await downloadMedia(media.node, 'sticker'));
        await new Promise((res, rej) => execFile('ffmpeg', ['-y', '-i', inp, out], err => (err ? rej(new Error('ffmpeg gagal (stiker animasi tidak didukung / ffmpeg belum terpasang)')) : res())));
        await sock.sendMessage(m.chat, { image: fs.readFileSync(out), caption: '✅ Berhasil' }, { quoted: m });
      } catch (e) { await sock.sendMessage(m.chat, { text: `⚠️ ${e.message}` }, { quoted: m }); }
      finally { for (const f of [inp, out]) try { fs.unlinkSync(f); } catch (_) {} }
    }
  }
];
