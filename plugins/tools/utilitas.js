const crypto = require('crypto');
const moment = require('moment-timezone');
const { reply, textOrQuoted, rand, get } = require('../../lib/util');

const MORSE = { a:'.-',b:'-...',c:'-.-.',d:'-..',e:'.',f:'..-.',g:'--.',h:'....',i:'..',j:'.---',k:'-.-',l:'.-..',m:'--',n:'-.',o:'---',p:'.--.',q:'--.-',r:'.-.',s:'...',t:'-',u:'..-',v:'...-',w:'.--',x:'-..-',y:'-.--',z:'--..',0:'-----',1:'.----',2:'..---',3:'...--',4:'....-',5:'.....',6:'-....',7:'--...',8:'---..',9:'----.' };
const MORSE_REV = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));

const hashCmd = (name, algo) => ({
  name, category: 'tools', description: `Hash ${algo.toUpperCase()} dari teks`,
  async execute({ sock, m, text, prefix }) {
    const t = textOrQuoted(m, text);
    if (!t) return reply(sock, m, `Contoh: *${prefix}${name} halo dunia*`);
    reply(sock, m, `🔐 *${algo.toUpperCase()}*\n\`${crypto.createHash(algo).update(t).digest('hex')}\``);
  }
});

const UNITS = {
  panjang: { mm: 0.001, cm: 0.01, m: 1, km: 1000, inch: 0.0254, ft: 0.3048, mil: 1609.344 },
  berat: { mg: 0.000001, g: 0.001, kg: 1, ton: 1000, oz: 0.0283495, lb: 0.453592 }
};

module.exports = [
  {
    name: 'kalkulator', aliases: ['calc', 'hitung'], category: 'tools', description: 'Kalkulator ekspresi matematika',
    async execute({ sock, m, text, prefix }) {
      if (!text) return reply(sock, m, `Contoh: *${prefix}kalkulator (12+8)*3/4*\nOperator: + - * / % ^ ( )`);
      const expr = text.replace(/x/gi, '*').replace(/\^/g, '**').replace(/,/g, '.');
      if (!/^[0-9+\-*/%().\s]+$/.test(expr)) return reply(sock, m, '⚠️ Hanya angka dan operator + - * / % ^ ( ) yang diizinkan.');
      try {
        const result = Function(`"use strict"; return (${expr})`)();
        if (!isFinite(result)) throw new Error('hasil tidak valid');
        reply(sock, m, `🧮 *${text}* = *${result}*`);
      } catch (e) { reply(sock, m, '⚠️ Ekspresi tidak valid.'); }
    }
  },
  {
    name: 'suhu', category: 'tools', description: 'Konversi suhu C/F/K/R',
    async execute({ sock, m, args, prefix }) {
      const v = parseFloat(args[0]); const u = (args[1] || '').toLowerCase();
      if (isNaN(v) || !['c', 'f', 'k', 'r'].includes(u)) return reply(sock, m, `Contoh: *${prefix}suhu 100 c*  (satuan: c, f, k, r)`);
      const c = u === 'c' ? v : u === 'f' ? (v - 32) * 5 / 9 : u === 'k' ? v - 273.15 : v * 5 / 4;
      reply(sock, m, `🌡️ *Konversi Suhu*\n• Celsius : ${c.toFixed(2)} °C\n• Fahrenheit : ${(c * 9 / 5 + 32).toFixed(2)} °F\n• Kelvin : ${(c + 273.15).toFixed(2)} K\n• Reamur : ${(c * 4 / 5).toFixed(2)} °R`);
    }
  },
  {
    name: 'bmi', category: 'tools', description: 'Hitung Indeks Massa Tubuh',
    async execute({ sock, m, args, prefix }) {
      const bb = parseFloat(args[0]); const tb = parseFloat(args[1]);
      if (!bb || !tb) return reply(sock, m, `Contoh: *${prefix}bmi 60 170*  (berat kg, tinggi cm)`);
      const bmi = bb / Math.pow(tb / 100, 2);
      const cat = bmi < 18.5 ? 'Kurus' : bmi < 25 ? 'Normal' : bmi < 30 ? 'Gemuk' : 'Obesitas';
      reply(sock, m, `⚖️ *BMI*: ${bmi.toFixed(1)}\nKategori: *${cat}*\n_Ini hanya perkiraan umum, bukan diagnosis medis._`);
    }
  },
  {
    name: 'qr', aliases: ['qrcode'], category: 'tools', description: 'Buat QR Code dari teks',
    async execute({ sock, m, text, prefix }) {
      if (!text) return reply(sock, m, `Contoh: *${prefix}qr https://contoh.com*`);
      const url = `https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=${encodeURIComponent(text)}`;
      await sock.sendMessage(m.chat, { image: { url }, caption: '✅ QR Code berhasil dibuat.' }, { quoted: m });
    }
  },
  hashCmd('md5', 'md5'), hashCmd('sha1', 'sha1'), hashCmd('sha256', 'sha256'),
  {
    name: 'uuid', category: 'tools', description: 'Generate UUID v4',
    async execute({ sock, m, args }) {
      const n = Math.min(parseInt(args[0]) || 1, 10);
      reply(sock, m, '🆔 *UUID*\n' + Array.from({ length: n }, () => crypto.randomUUID()).join('\n'));
    }
  },
  {
    name: 'passgen', aliases: ['password'], category: 'tools', description: 'Generate password acak yang kuat',
    async execute({ sock, m, args }) {
      const len = Math.min(Math.max(parseInt(args[0]) || 16, 8), 64);
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*';
      let pw = ''; for (let i = 0; i < len; i++) pw += chars[crypto.randomInt(chars.length)];
      reply(sock, m, `🔑 *Password (${len} karakter)*\n\`${pw}\`\n_Simpan di tempat aman, jangan dibagikan._`);
    }
  },
  {
    name: 'base64', aliases: ['b64'], category: 'tools', description: 'Encode / decode Base64',
    async execute({ sock, m, args, prefix }) {
      const mode = (args[0] || '').toLowerCase(); const t = textOrQuoted(m, args.slice(1).join(' '));
      if (!['encode', 'decode'].includes(mode) || !t) return reply(sock, m, `Contoh:\n*${prefix}base64 encode halo*\n*${prefix}base64 decode aGFsbw==*`);
      reply(sock, m, mode === 'encode' ? Buffer.from(t).toString('base64') : Buffer.from(t, 'base64').toString('utf8'));
    }
  },
  {
    name: 'morse', category: 'tools', description: 'Teks ↔ kode morse',
    async execute({ sock, m, text, prefix }) {
      const t = textOrQuoted(m, text).toLowerCase();
      if (!t) return reply(sock, m, `Contoh: *${prefix}morse sos*  atau  *${prefix}morse ... --- ...*`);
      if (/^[.\-/\s]+$/.test(t)) return reply(sock, m, t.split(/\s*\/\s*|\s{3,}/).map(w => w.trim().split(/\s+/).map(c => MORSE_REV[c] || '?').join('')).join(' '));
      reply(sock, m, t.split('').map(c => c === ' ' ? '/' : (MORSE[c] || '')).filter(Boolean).join(' '));
    }
  },
  {
    name: 'note', aliases: ['catatan'], category: 'tools', description: 'Catatan pribadi (add/list/del)',
    async execute({ sock, m, args, prefix }) {
      const { getUser, saveDB } = require('../../lib/database');
      const u = getUser(m.sender); const act = (args[0] || '').toLowerCase();
      if (act === 'add' && args[1]) { u.notes.push(args.slice(1).join(' ')); saveDB(); return reply(sock, m, `📝 Catatan #${u.notes.length} disimpan.`); }
      if (act === 'del' && args[1]) { const i = parseInt(args[1]) - 1; if (!u.notes[i]) return reply(sock, m, '⚠️ Nomor catatan tidak ada.'); u.notes.splice(i, 1); saveDB(); return reply(sock, m, '🗑️ Catatan dihapus.'); }
      if (act === 'list') return reply(sock, m, u.notes.length ? '📒 *Catatanmu*\n' + u.notes.map((n, i) => `${i + 1}. ${n}`).join('\n') : 'Belum ada catatan.');
      reply(sock, m, `📒 *NOTE*\n${prefix}note add <teks>\n${prefix}note list\n${prefix}note del <nomor>`);
    }
  },
  {
    name: 'binary', aliases: ['biner'], category: 'tools', description: 'Teks ↔ biner',
    async execute({ sock, m, text, prefix }) {
      const t = textOrQuoted(m, text);
      if (!t) return reply(sock, m, `Contoh: *${prefix}binary halo*`);
      if (/^[01\s]+$/.test(t)) return reply(sock, m, t.trim().split(/\s+/).map(b => String.fromCharCode(parseInt(b, 2))).join(''));
      reply(sock, m, [...Buffer.from(t)].map(b => b.toString(2).padStart(8, '0')).join(' '));
    }
  },
  {
    name: 'reverse', aliases: ['balik'], category: 'tools', description: 'Balik urutan teks',
    async execute({ sock, m, text, prefix }) {
      const t = textOrQuoted(m, text);
      if (!t) return reply(sock, m, `Contoh: *${prefix}reverse halo*`);
      reply(sock, m, [...t].reverse().join(''));
    }
  },
  {
    name: 'caps', aliases: ['upper', 'lower', 'title'], category: 'tools', description: 'Ubah huruf besar/kecil/judul',
    async execute({ sock, m, text, command, prefix }) {
      const t = textOrQuoted(m, text);
      if (!t) return reply(sock, m, `Contoh: *${prefix}upper halo*  |  *${prefix}lower*  |  *${prefix}title*`);
      if (command === 'lower') return reply(sock, m, t.toLowerCase());
      if (command === 'title') return reply(sock, m, t.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()));
      reply(sock, m, t.toUpperCase());
    }
  },
  {
    name: 'hitungkata', aliases: ['wordcount'], category: 'tools', description: 'Hitung jumlah karakter, kata, dan baris',
    async execute({ sock, m, text }) {
      const t = textOrQuoted(m, text);
      if (!t) return reply(sock, m, 'Kirim atau balas teks yang ingin dihitung.');
      reply(sock, m, `📊 Karakter: *${t.length}*\nKata: *${t.trim().split(/\s+/).length}*\nBaris: *${t.split('\n').length}*`);
    }
  },
  {
    name: 'randomnum', aliases: ['acak'], category: 'tools', description: 'Angka acak dalam rentang',
    async execute({ sock, m, args, prefix }) {
      const a = parseInt(args[0]), b = parseInt(args[1]);
      if (isNaN(a) || isNaN(b) || a > b) return reply(sock, m, `Contoh: *${prefix}randomnum 1 100*`);
      reply(sock, m, `🎲 Hasil: *${rand(a, b)}*`);
    }
  },
  {
    name: 'tanggal', aliases: ['jam', 'waktu'], category: 'tools', description: 'Tanggal & jam WIB / WITA / WIT',
    async execute({ sock, m }) {
      const n = moment();
      reply(sock, m, `🕒 *Waktu Indonesia*\n• WIB  : ${n.tz('Asia/Jakarta').format('dddd, DD MMM YYYY HH:mm:ss')}\n• WITA : ${n.tz('Asia/Makassar').format('HH:mm:ss')}\n• WIT  : ${n.tz('Asia/Jayapura').format('HH:mm:ss')}`);
    }
  },
  {
    name: 'konversi', aliases: ['convert'], category: 'tools', description: 'Konversi satuan panjang & berat',
    async execute({ sock, m, args, prefix }) {
      const v = parseFloat(args[0]); const from = (args[1] || '').toLowerCase(); const to = (args[2] || '').toLowerCase();
      const grp = Object.values(UNITS).find(g => g[from] && g[to]);
      if (isNaN(v) || !grp) return reply(sock, m, `Contoh: *${prefix}konversi 5 km m*\nPanjang: ${Object.keys(UNITS.panjang).join(', ')}\nBerat: ${Object.keys(UNITS.berat).join(', ')}`);
      reply(sock, m, `📐 ${v} ${from} = *${(v * grp[from] / grp[to]).toLocaleString('id-ID', { maximumFractionDigits: 6 })} ${to}*`);
    }
  },
  {
    name: 'urlencode', category: 'tools', description: 'Encode / decode URL',
    async execute({ sock, m, args, prefix }) {
      const mode = (args[0] || '').toLowerCase(); const t = args.slice(1).join(' ');
      if (!['encode', 'decode'].includes(mode) || !t) return reply(sock, m, `Contoh: *${prefix}urlencode encode halo dunia*`);
      try { reply(sock, m, mode === 'encode' ? encodeURIComponent(t) : decodeURIComponent(t)); } catch (e) { reply(sock, m, '⚠️ Teks tidak valid.'); }
    }
  },
  {
    name: 'gempa', category: 'tools', description: 'Info gempa terbaru dari BMKG',
    async execute({ sock, m }) {
      try {
        const d = (await get('https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json')).Infogempa.gempa;
        reply(sock, m, `🌋 *GEMPA TERBARU (BMKG)*\n• Waktu : ${d.Tanggal}, ${d.Jam}\n• Magnitudo : ${d.Magnitude}\n• Kedalaman : ${d.Kedalaman}\n• Lokasi : ${d.Wilayah}\n• Koordinat : ${d.Lintang} ${d.Bujur}\n• Potensi : ${d.Potensi}`);
      } catch (e) { reply(sock, m, `⚠️ Gagal mengambil data BMKG: ${e.message}`); }
    }
  },
  {
    name: 'cuaca', category: 'tools', description: 'Cuaca kota (wttr.in)',
    async execute({ sock, m, text, prefix }) {
      if (!text) return reply(sock, m, `Contoh: *${prefix}cuaca Jakarta*`);
      try {
        const d = await get(`https://wttr.in/${encodeURIComponent(text)}?format=j1&lang=id`);
        const c = d.current_condition[0];
        reply(sock, m, `⛅ *Cuaca ${text}*\n• Kondisi : ${c.lang_id?.[0]?.value || c.weatherDesc[0].value}\n• Suhu : ${c.temp_C}°C (terasa ${c.FeelsLikeC}°C)\n• Kelembapan : ${c.humidity}%\n• Angin : ${c.windspeedKmph} km/jam`);
      } catch (e) { reply(sock, m, '⚠️ Kota tidak ditemukan atau layanan cuaca sedang gangguan.'); }
    }
  }
];
