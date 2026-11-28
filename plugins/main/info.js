const os = require('os');
const config = require('../../config');
const { settings, db, saveSettings } = require('../../lib/database');
const { ms2time, fmt, pick } = require('../../lib/utils');

const M = (name, desc, fn, o = {}) => ({
  name, category: 'main', aliases: o.aliases, cooldown: o.cd, description: desc,
  async execute(ctx) {
    try { const out = await fn(ctx); const chunks = [].concat(out || []); for (const t of chunks) await ctx.sock.sendMessage(ctx.m.chat, { text: t }, { quoted: ctx.m }); }
    catch (e) { await ctx.sock.sendMessage(ctx.m.chat, { text: `⚠️ ${e.message}` }, { quoted: ctx.m }); }
  }
});
const cats = plugins => { const c = {}; for (const p of plugins.values()) (c[p.category] = c[p.category] || []).push(p); return c; };
const P = () => config.prefixes[0];

module.exports = [
  M('allmenu', 'Semua perintah, lengkap per kategori', ({ plugins, prefix }) => {
    const c = cats(plugins), parts = []; let cur = `📚 *SEMUA PERINTAH* (${plugins.size})\nGunakan *${prefix}cmdinfo <perintah>* untuk detail.\n`;
    for (const [k, l] of Object.entries(c).sort((a, b) => a[0].localeCompare(b[0]))) {
      const block = `\n*${k.toUpperCase()}* (${l.length})\n${l.map(p => p.name).sort().join(' • ')}\n`;
      if ((cur + block).length > 8000) { parts.push(cur); cur = ''; }
      cur += block;
    }
    parts.push(cur); return parts;
  }),
  M('totalfitur', 'Jumlah fitur terpasang per kategori', ({ plugins }) => { const c = cats(plugins); return `🧩 *TOTAL FITUR: ${plugins.size}*\n${Object.entries(c).sort((a, b) => b[1].length - a[1].length).map(([k, l]) => `• ${k}: ${l.length}`).join('\n')}`; }),
  M('rulesbot', 'Aturan pemakaian bot', () => `📜 *ATURAN ${config.botName.toUpperCase()}*\n1. Jangan spam perintah (ada cooldown).\n2. Dilarang memakai bot untuk menipu, melecehkan, atau melanggar hukum.\n3. Jangan menyalahgunakan fitur pencarian/stalker untuk menguntit orang.\n4. Pelanggaran berat → di-ban dari bot.\n5. Fitur hiburan (cek, primbon, ramalan) bukan nasihat nyata.`),
  M('tutorial', 'Cara memakai bot', ({ prefix }) => `📖 *TUTORIAL*\n1. Ketik *${prefix}menu* untuk melihat kategori.\n2. Ketik *${prefix}menu <kategori>* (mis. ${prefix}menu rpg).\n3. Cari perintah: *${prefix}cari <kata>*.\n4. Lihat cara pakai: *${prefix}cmdinfo <perintah>*.\n5. Mulai bermain RPG: *${prefix}profile* lalu *${prefix}daily*.\n6. Stiker: kirim/balas gambar dengan *${prefix}sticker*.\n7. Masalah? *${prefix}report <pesan>*.`),
  M('report', 'Laporkan bug ke owner', async ({ sock, m, text, user, prefix }) => {
    if (!text) return `Contoh: ${prefix}report .hunt error terus`;
    settings.requests.push({ type: 'report', from: m.sender, text: text.slice(0, 500), at: Date.now() }); saveSettings();
    for (const o of config.ownerNumber) await sock.sendMessage(o + '@s.whatsapp.net', { text: `🐞 *LAPORAN*\nDari: ${user.name} (+${m.sender.split('@')[0]})\n${text.slice(0, 500)}` }).catch(() => {});
    return '✅ Laporan terkirim ke owner. Terima kasih!';
  }, { cd: 60 }),
  M('request', 'Usul fitur baru ke owner', async ({ sock, m, text, user, prefix }) => {
    if (!text) return `Contoh: ${prefix}request tambah fitur tebak lagu`;
    settings.requests.push({ type: 'request', from: m.sender, text: text.slice(0, 500), at: Date.now() }); saveSettings();
    for (const o of config.ownerNumber) await sock.sendMessage(o + '@s.whatsapp.net', { text: `💡 *USUL FITUR*\nDari: ${user.name} (+${m.sender.split('@')[0]})\n${text.slice(0, 500)}` }).catch(() => {});
    return '✅ Usulmu terkirim ke owner.';
  }, { cd: 60 }),
  M('runtime', 'Lama bot menyala', () => `⏱️ Runtime: *${ms2time(process.uptime() * 1000)}*`),
  M('speed', 'Kecepatan respons bot', ({ m }) => { const t = Number(m.messageTimestamp?.low ?? m.messageTimestamp ?? 0) * 1000; const d = t ? Math.max(0, Date.now() - t) : 0; return `⚡ Latensi: *${d} ms*`; }),
  M('infobot', 'Informasi bot', ({ plugins }) => `🤖 *${config.botName}*\nOwner: ${config.ownerName}\nFitur: ${plugins.size}\nPengguna: ${fmt(Object.keys(db.users).length)}\nPrefix: ${config.prefixes.join('  ')}\nMode: ${settings.publicMode ? 'Publik' : 'Privat'}\nNode ${process.version} • ${os.platform()}`),
  M('about', 'Tentang bot', () => `✨ *${config.botName}* adalah bot WhatsApp serbaguna: utilitas, RPG, game, manajemen grup, AI, dan lainnya.\nDibuat dengan Baileys & Node.js.\nPemilik: ${config.ownerName}`),
  M('kategori', 'Daftar kategori', ({ plugins, prefix }) => `🗂️ *KATEGORI*\n${Object.entries(cats(plugins)).sort((a, b) => b[1].length - a[1].length).map(([k, l]) => `• ${prefix}menu ${k} (${l.length})`).join('\n')}`),
  M('faq', 'Pertanyaan yang sering diajukan', ({ prefix }) => `❓ *FAQ*\n*Bot tidak membalas?* Pastikan memakai prefix (${config.prefixes.join(' ')}) dan mode bot publik.\n*Perintah grup gagal?* Jadikan bot admin.\n*Fitur internet error?* Layanan eksternal bisa down; coba lagi nanti.\n*Koin hilang?* Cek ${prefix}balance. Data tersimpan lokal.\n*Fitur AI tidak jalan?* Owner perlu mengisi API key (${prefix}setapikey).`),
  M('changelog', 'Riwayat pembaruan', () => `📝 *CHANGELOG v6*\n• Loader mendukung banyak perintah per file\n• Hook antilink/AFK/game tanpa prefix\n• Database tertunda-simpan (lebih ringan)\n• Ratusan perintah baru di 18 kategori\n• Penjaga SSRF untuk fitur URL\n• .eval/.exec dikunci secara default`),
  M('support', 'Kontak dukungan', () => `🆘 Hubungi owner: ${config.ownerName} (+${config.ownerNumber[0]})\nAtau gunakan *${P()}report <pesan>*.`),
  M('tos', 'Syarat & privasi', () => `🔐 *PRIVASI*\nBot menyimpan: nama tampilan, data game (koin, level, inventaris), catatan pribadi, dan hitungan chat grup. Isi percakapan tidak disimpan. Data tersimpan lokal di perangkat pemilik bot dan dapat dihapus oleh owner.`),
  M('cekprefix', 'Prefix yang aktif', () => `🔣 Prefix: ${config.prefixes.map(p => `*${p}*`).join('  ')}`),
  M('cari', 'Cari perintah: .cari <kata>', ({ plugins, text, prefix }) => {
    const q = text.toLowerCase().trim(); if (!q) return `Contoh: ${prefix}cari sholat`;
    const r = [...plugins.values()].filter(p => p.name.includes(q) || (p.description || '').toLowerCase().includes(q) || (p.aliases || []).some(a => a.includes(q))).slice(0, 25);
    return r.length ? `🔎 *HASIL "${q}"* (${r.length})\n${r.map(p => `• ${prefix}${p.name} — ${(p.description || '').slice(0, 55)}`).join('\n')}` : 'Tidak ada perintah yang cocok.';
  }),
  M('cmdinfo', 'Detail sebuah perintah', ({ plugins, aliasMap, text, prefix }) => {
    const n = (text || '').toLowerCase().replace(/^[.!/#]/, ''); const p = plugins.get(n) || plugins.get(require('../../handler').aliasMap.get(n));
    if (!p) return `Perintah tidak ditemukan. Coba ${prefix}cari <kata>`;
    return `ℹ️ *${prefix}${p.name}*\nKategori : ${p.category}\nDeskripsi: ${p.description || '-'}\nAlias    : ${(p.aliases || []).join(', ') || '-'}\nSyarat   : ${[p.ownerOnly && 'owner', p.adminOnly && 'admin grup', p.groupOnly && 'grup', p.privateOnly && 'chat pribadi', p.botAdmin && 'bot admin'].filter(Boolean).join(', ') || 'siapa saja'}\nCooldown : ${p.cooldown ? p.cooldown + ' dtk' : '-'}`;
  }),
  M('randomcmd', 'Saran perintah acak untuk dicoba', ({ plugins, prefix }) => { const p = pick([...plugins.values()]); return `🎲 Coba: *${prefix}${p.name}*\n${p.description || ''}`; }),
  M('donasi', 'Dukung pengembang', () => `💝 Dukungan bisa dibicarakan langsung dengan owner: ${config.ownerName} (+${config.ownerNumber[0]}). Tidak ada tautan donasi resmi yang dicantumkan di bot ini; waspada penipuan yang mengatasnamakan bot.`),
  M('sc', 'Info script bot', () => `📦 Script: ${config.botName}\nBahasa: Node.js (Baileys)\nUntuk mendapatkan script, hubungi owner: ${config.ownerName}.`),
  M('feedback', 'Kirim saran/kritik ke owner', async ({ sock, m, text, user }) => { if (!text) return 'Contoh: .feedback botnya mantap tapi menunya panjang'; for (const o of config.ownerNumber) await sock.sendMessage(o + '@s.whatsapp.net', { text: `💬 *FEEDBACK*\nDari: ${user.name}\n${text.slice(0, 500)}` }).catch(() => {}); return '✅ Terima kasih atas masukanmu!'; }, { cd: 60 })
];
