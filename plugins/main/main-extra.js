const fs = require('fs');
const path = require('path');
const config = require('../../config');
const { db, settings } = require('../../lib/database');
const { fmt, runtime, mention } = require('../../lib/utils');
const { plugins } = require('../../handler');
const getAllCommands = () => [...plugins.values()];
const getCategories = () => { const c = {}; for (const p of plugins.values()) (c[p.category] = c[p.category] || []).push(p); return c; };

const list = [];
const reg = (name, desc, fn) => list.push({ name, category: 'main', description: desc, execute: fn });

reg('help', 'Panduan cepat penggunaan bot Xenius AI', async ({ sock, m, prefix }) => {
  const total = getAllCommands().length;
  await sock.sendMessage(m.chat, {
    text: `⬡ *PANDUAN XENIUS AI (${fmt(total)} FITUR)*\n\n• *${prefix}menu* — Buka menu lengkap\n• *${prefix}allmenu* — Daftar seluruh perintah per kategori\n• *${prefix}searchcmd <kata>* — Cari nama perintah\n• *${prefix}cmdinfo <perintah>* — Detail cara pakai perintah\n• *${prefix}profile* — Lihat level, koin, & statistik RPG\n• *${prefix}ai <tanya>* — Tanya kecerdasan buatan\n• *${prefix}sticker* — Ubah gambar/video menjadi stiker`
  }, { quoted: m });
});

reg('allmenu', 'Tampilkan daftar perintah lengkap per kategori', async ({ sock, m, prefix }) => {
  const cats = getCategories();
  const lines = [`⬡ *ALL MENU — ${config.botName}*\nTotal: *${fmt(getAllCommands().length)}* perintah\n`];
  for (const [cat, cmds] of Object.entries(cats)) {
    lines.push(`▸ *${cat.toUpperCase()} (${cmds.length})*`);
    lines.push(cmds.slice(0, 35).map(c => `${prefix}${c.name}`).join(', ') + (cmds.length > 35 ? ` ... (+${cmds.length - 35} lagi)` : ''));
    lines.push('');
  }
  await sock.sendMessage(m.chat, { text: lines.join('\n').trim() }, { quoted: m });
});

reg('searchcmd', 'Cari perintah berdasarkan kata kunci: .searchcmd <kata>', async ({ sock, m, text, prefix }) => {
  const q = text.trim().toLowerCase();
  if (!q) return sock.sendMessage(m.chat, { text: `Contoh: *${prefix}searchcmd tebak*` }, { quoted: m });
  const hits = getAllCommands().filter(c => c.name.includes(q) || (c.description || '').toLowerCase().includes(q));
  await sock.sendMessage(m.chat, {
    text: hits.length
      ? `🔍 *HASIL PENCARIAN "${q}" (${hits.length})*\n${hits.slice(0, 40).map(c => `• *${prefix}${c.name}* [${c.category}] — ${c.description || '-'}`).join('\n')}`
      : `Tidak ditemukan perintah yang cocok dengan *${q}*.`
  }, { quoted: m });
});

reg('cmdinfo', 'Lihat informasi & deskripsi sebuah perintah', async ({ sock, m, args, prefix }) => {
  const q = (args[0] || '').replace(/^\./, '').toLowerCase();
  const c = getAllCommands().find(x => x.name === q || (x.aliases || []).includes(q));
  if (!c) return sock.sendMessage(m.chat, { text: `Perintah tidak ditemukan. Gunakan *${prefix}searchcmd*` }, { quoted: m });
  await sock.sendMessage(m.chat, {
    text: `ℹ️ *DETAIL PERINTAH*\n• Nama      : *${prefix}${c.name}*\n• Kategori  : ${c.category}\n• Deskripsi : ${c.description || '-'}\n• Cooldown  : ${c.cooldown || 2} detik\n• Khusus    : ${c.ownerOnly ? 'Owner' : c.adminOnly ? 'Admin Grup' : c.groupOnly ? 'Grup' : 'Semua User'}`
  }, { quoted: m });
});

reg('totalfitur', 'Hitung total seluruh perintah aktif per kategori', async ({ sock, m }) => {
  const cats = getCategories();
  const rows = Object.entries(cats).sort((a, b) => b[1].length - a[1].length)
    .map(([k, v], i) => `${i + 1}. *${k.toUpperCase()}*: ${fmt(v.length)} fitur`);
  await sock.sendMessage(m.chat, {
    text: `📊 *REKAP FITUR XENIUS AI*\nTotal Keseluruhan: *${fmt(getAllCommands().length)} FITUR*\n\n${rows.join('\n')}`
  }, { quoted: m });
});

reg('status', 'Cek status server, uptime, & performa bot', async ({ sock, m }) => {
  const mem = (process.memoryUsage().rss / 1048576).toFixed(1);
  await sock.sendMessage(m.chat, {
    text: `⚡ *STATUS ${config.botName}*\n• Status   : 🟢 Online\n• Uptime   : ${runtime(process.uptime())}\n• RAM      : ${mem} MB\n• Fitur    : ${fmt(getAllCommands().length)} aktif\n• Users    : ${fmt(Object.keys(db.users || {}).length)}\n• Mode     : ${settings.selfMode ? 'Self' : 'Public'}`
  }, { quoted: m });
});

reg('owner', 'Tampilkan kontak & info Owner bot', async ({ sock, m }) => {
  await sock.sendMessage(m.chat, {
    text: `👑 *OWNER ${config.botName}*\n• Nama  : ${config.ownerName}\n• Nomor : ${config.ownerNumber.map(n => `wa.me/${n}`).join('\n')}\n• Gaya  : Menu ${settings.menuStyle || 'v1'}`
  }, { quoted: m });
});

reg('rulesbot', 'Syarat & ketentuan penggunaan bot', async ({ sock, m }) => {
  await sock.sendMessage(m.chat, {
    text: `📜 *ATURAN PENGGUNAAN BOT*\n1. Dilarang melakukan spam perintah berlebihan.\n2. Dilarang menelepon nomor bot.\n3. Gunakan fitur AI & downloader secara bijak.\n4. Pelanggaran berat dapat menyebabkan ban otomatis.`
  }, { quoted: m });
});

reg('changelog', 'Catatan pembaruan versi Xenius AI', async ({ sock, m }) => {
  await sock.sendMessage(m.chat, {
    text: `🚀 *CHANGELOG XENIUS AI v6.0*\n• 2.000+ perintah lengkap di 10 kategori\n• 19 Tema Menu kustom (.setmenu v1 - v19)\n• RPG, Gacha 200+ item, Pet, Dungeon, Bisnis\n• Primbon Jawa, Cek Kepribadian, & 125+ Maker\n• Terintegrasi Gemini AI & 80+ AI Prompt Tools`
  }, { quoted: m });
});

reg('report', 'Kirim laporan bug/kendala ke Owner: .report <pesan>', async ({ sock, m, text, prefix }) => {
  if (!text) return sock.sendMessage(m.chat, { text: `Contoh: *${prefix}report perintah .sticker error di grup*` }, { quoted: m });
  const ownerJid = `${config.ownerNumber[0]}@s.whatsapp.net`;
  try { await sock.sendMessage(ownerJid, { text: `📩 *LAPORAN USER*\nDari: ${mention(m.sender)}\nChat: ${m.chat}\nIsi: ${text}`, mentions: [m.sender] }); } catch (_) {}
  await sock.sendMessage(m.chat, { text: '✅ Laporanmu telah diteruskan ke Owner. Terima kasih!' }, { quoted: m });
});

reg('request', 'Kirim saran fitur baru ke Owner: .request <ide>', async ({ sock, m, text, prefix }) => {
  if (!text) return sock.sendMessage(m.chat, { text: `Contoh: *${prefix}request tambahkan mini game catur*` }, { quoted: m });
  const ownerJid = `${config.ownerNumber[0]}@s.whatsapp.net`;
  try { await sock.sendMessage(ownerJid, { text: `💡 *REQUEST FITUR*\nDari: ${mention(m.sender)}\nIde: ${text}`, mentions: [m.sender] }); } catch (_) {}
  await sock.sendMessage(m.chat, { text: '✅ Saran fitur berhasil dikirim ke Owner!' }, { quoted: m });
});

reg('donasi', 'Info dukungan & donasi pengembangan bot', async ({ sock, m }) => {
  await sock.sendMessage(m.chat, {
    text: `💖 *DUKUNG ${config.botName}*\nTerima kasih telah menggunakan bot ini!\nHubungi Owner (*${config.ownerNumber[0]}*) untuk info donasi atau upgrade akun ke *Premium* (Unlimited Limit & Bonus RPG).`
  }, { quoted: m });
});

reg('sewabot', 'Info sewa bot untuk grup WhatsApp', async ({ sock, m }) => {
  await sock.sendMessage(m.chat, {
    text: `🤖 *SEWA BOT GRUP*\nIngin memasukkan *${config.botName}* ke grupmu?\n• Fitur lengkap: Anti-link, Welcome/Bye, RPG, AI, Maker, Game Grup\n• Hubungi Owner: wa.me/${config.ownerNumber[0]}`
  }, { quoted: m });
});

reg('premium', 'Info keuntungan status Premium', async ({ sock, m, prefix }) => {
  await sock.sendMessage(m.chat, {
    text: `💎 *KEUNTUNGAN USER PREMIUM*\n• Limit perintah harian tanpa batas (∞)\n• Cooldown perintah lebih singkat\n• Bonus hadiah harian & gacha RPG\n• Cek status akunmu via *${prefix}profile*`
  }, { quoted: m });
});

// Category shortcut menus (10) + Quick Info aliases (11) = 21 commands
const CAT_SHORTCUTS = [
  ['menuai', 'ai', 'Daftar perintah Kecerdasan Buatan (AI)'],
  ['menumaker', 'maker', 'Daftar perintah Edit Foto & Maker'],
  ['menutools', 'tools', 'Daftar perintah Kalkulator, Konversi & Utilitas'],
  ['menurpg', 'rpg', 'Daftar perintah RPG, Gacha, Pet & Ekonomi'],
  ['menuprimbon', 'primbon', 'Daftar perintah Primbon Jawa & Ramalan'],
  ['menucek', 'cek', 'Daftar perintah Tes & Cek Kepribadian'],
  ['menufun', 'fun', 'Daftar perintah Game, Kuis & Hiburan'],
  ['menugroup', 'group', 'Daftar perintah Administrasi Grup'],
  ['menuowner', 'owner', 'Daftar perintah Khusus Owner Bot'],
  ['menumain', 'main', 'Daftar perintah Utama & Informasi Bot']
];
for (const [cmdName, cat, desc] of CAT_SHORTCUTS) {
  reg(cmdName, desc, async ({ sock, m, prefix }) => {
    const cmds = getCategories()[cat] || [];
    await sock.sendMessage(m.chat, {
      text: `⬡ *MENU ${cat.toUpperCase()} (${cmds.length} FITUR)*\n\n${cmds.map(c => `${prefix}${c.name}`).join(', ')}`
    }, { quoted: m });
  });
}

const INFO_PAGES = [
  ['script', 'Info arsitektur & teknologi Xenius AI', '⚙️ *ARSITEKTUR XENIUS AI*\n• Runtime: Node.js + Baileys Multi-Device\n• Database: JSON Lokal Ringan (Termux & Pterodactyl Ready)\n• Modul: Modular Plugin Auto-Loader'],
  ['faq', 'Pertanyaan yang sering diajukan', '❓ *FAQ XENIUS AI*\n• *Kenapa AI error?* Owner perlu mengisi API Key via `.setapikey gemini KEY`.\n• *Cara jadi admin fitur grup?* Jadikan bot sebagai Admin Grup terlebih dahulu.'],
  ['credits', 'Kredit pengembang & pustaka pendukung', '🏆 *CREDITS*\n• Developer: ARYA FIRMANSYAH\n• Engine: @whiskeysockets/baileys, Jimp, Axios, Pino'],
  ['version', 'Versi rilis bot saat ini', '🏷️ *XENIUS AI BOT v6.0.0* — Full Modular Edition (2.000+ Commands)'],
  ['uptime', 'Waktu aktif bot sejak terakhir dijalankan', null],
  ['runtime', 'Durasi aktif proses bot', null],
  ['speed', 'Uji kecepatan respons bot', null],
  ['botinfo', 'Ringkasan identitas bot', null],
  ['listmenu', 'Daftar 19 tema tampilan menu (.setmenu)', '🎨 *19 TEMA MENU XENIUS*\nGunakan *.setmenu v1* sampai *.setmenu v19* untuk mengganti gaya tampilan menu utama.'],
  ['menustyle', 'Lihat tema menu yang sedang aktif', null],
  ['features', 'Ringkasan keunggulan utama bot', '✨ *KEUNGGULAN XENIUS AI*\n• 19 Tema Menu interaktif\n• 80+ Fitur AI & Prompt Assistant\n• 125+ Filter Foto & Card Maker\n• 670+ Fitur RPG, Gacha & Simulasi\n• 500+ Primbon & Cek Kepribadian']
];
for (const [n, d, body] of INFO_PAGES) {
  reg(n, d, async ({ sock, m }) => {
    if (body) return sock.sendMessage(m.chat, { text: body }, { quoted: m });
    if (n === 'uptime' || n === 'runtime') return sock.sendMessage(m.chat, { text: `⏱️ Bot aktif selama: *${runtime(process.uptime())}*` }, { quoted: m });
    if (n === 'speed') return sock.sendMessage(m.chat, { text: `⚡ Respons: *${Math.max(1, Date.now() - (m.messageTimestamp * 1000 || Date.now()))} ms*` }, { quoted: m });
    if (n === 'menustyle') return sock.sendMessage(m.chat, { text: `🎨 Tema menu aktif saat ini: *${settings.menuStyle || 'v1'}*` }, { quoted: m });
    return sock.sendMessage(m.chat, { text: `🤖 *${config.botName}* • Owner: *${config.ownerName}* • Total Fitur: *${fmt(getAllCommands().length)}*` }, { quoted: m });
  });
}

module.exports = list;
