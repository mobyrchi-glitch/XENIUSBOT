const { db, saveDB } = require('../../lib/database');
const { getTarget, mention, rand, pick, fmt } = require('../../lib/utils');
const { isJidGroup } = require('@whiskeysockets/baileys');

function gdata(chat) {
  db.groups[chat] = db.groups[chat] || {};
  const g = db.groups[chat];
  g.rules = g.rules || '';
  g.notes = g.notes || {};
  g.filters = g.filters || {};
  g.warns = g.warns || {};
  g.afk = g.afk || {};
  g.blacklist = g.blacklist || [];
  g.pins = g.pins || [];
  g.events = g.events || [];
  g.stats = g.stats || {};
  g.anti = g.anti || {};
  return g;
}

const list = [];
const reg = (name, desc, opts, fn) => {
  if (typeof opts === 'function') { fn = opts; opts = {}; }
  list.push({
    name,
    category: 'group',
    groupOnly: opts.groupOnly !== false,
    adminOnly: Boolean(opts.adminOnly),
    botAdmin: Boolean(opts.botAdmin),
    description: desc,
    execute: fn
  });
};

// 1. Rules, Welcome, Bye, Notes, Pins, Events
reg('setrules', 'Atur peraturan grup', { adminOnly: true }, async ({ sock, m, text, prefix }) => {
  if (!text) return sock.sendMessage(m.chat, { text: `Contoh: *${prefix}setrules 1. Dilarang spam\n2. Saling menghormati*` }, { quoted: m });
  gdata(m.chat).rules = text; saveDB();
  await sock.sendMessage(m.chat, { text: '✅ Peraturan grup berhasil disimpan.' }, { quoted: m });
});
reg('rules', 'Lihat peraturan grup', async ({ sock, m }) => {
  const r = gdata(m.chat).rules;
  await sock.sendMessage(m.chat, { text: r ? `📜 *PERATURAN GRUP*\n\n${r}` : '📜 Peraturan grup belum diatur oleh admin.' }, { quoted: m });
});
reg('delrules', 'Hapus peraturan grup', { adminOnly: true }, async ({ sock, m }) => {
  gdata(m.chat).rules = ''; saveDB();
  await sock.sendMessage(m.chat, { text: '🗑️ Peraturan grup dihapus.' }, { quoted: m });
});
reg('setwelcome', 'Atur pesan sambutan member baru ({user}, {group})', { adminOnly: true }, async ({ sock, m, text, prefix }) => {
  if (!text) return sock.sendMessage(m.chat, { text: `Contoh: *${prefix}setwelcome Halo {user}, selamat datang di {group}!*` }, { quoted: m });
  gdata(m.chat).welcomeMsg = text; gdata(m.chat).welcome = true; saveDB();
  await sock.sendMessage(m.chat, { text: '✅ Pesan welcome diperbarui & diaktifkan.' }, { quoted: m });
});
reg('setbye', 'Atur pesan perpisahan member keluar ({user})', { adminOnly: true }, async ({ sock, m, text, prefix }) => {
  if (!text) return sock.sendMessage(m.chat, { text: `Contoh: *${prefix}setbye Sampai jumpa {user}!*` }, { quoted: m });
  gdata(m.chat).byeMsg = text; gdata(m.chat).bye = true; saveDB();
  await sock.sendMessage(m.chat, { text: '✅ Pesan bye diperbarui & diaktifkan.' }, { quoted: m });
});
reg('testwelcome', 'Pratinjau pesan welcome grup', { adminOnly: true }, async ({ sock, m, meta }) => {
  const tpl = gdata(m.chat).welcomeMsg || '👋 Selamat datang {user} di *{group}*!';
  const msg = tpl.replace(/\{user\}/gi, mention(m.sender)).replace(/\{group\}/gi, meta?.subject || 'Grup');
  await sock.sendMessage(m.chat, { text: msg, mentions: [m.sender] }, { quoted: m });
});
reg('testbye', 'Pratinjau pesan bye grup', { adminOnly: true }, async ({ sock, m }) => {
  const tpl = gdata(m.chat).byeMsg || '👋 Selamat tinggal {user}!';
  const msg = tpl.replace(/\{user\}/gi, mention(m.sender));
  await sock.sendMessage(m.chat, { text: msg, mentions: [m.sender] }, { quoted: m });
});

// Notes (#keyword)
reg('addnote', 'Simpan catatan grup: .addnote <nama>|<isi>', { adminOnly: true }, async ({ sock, m, text, prefix }) => {
  const [k, ...v] = text.split('|');
  if (!k?.trim() || !v.length) return sock.sendMessage(m.chat, { text: `Format: *${prefix}addnote jadwal|Senin-Jumat 08:00*` }, { quoted: m });
  gdata(m.chat).notes[k.trim().toLowerCase()] = v.join('|').trim(); saveDB();
  await sock.sendMessage(m.chat, { text: `📝 Catatan *${k.trim().toLowerCase()}* disimpan.` }, { quoted: m });
});
reg('getnote', 'Buka catatan grup: .getnote <nama>', async ({ sock, m, text, prefix }) => {
  const k = text.trim().toLowerCase();
  const n = gdata(m.chat).notes[k];
  if (!n) return sock.sendMessage(m.chat, { text: `Catatan tidak ditemukan. Lihat daftar via *${prefix}listnote*` }, { quoted: m });
  await sock.sendMessage(m.chat, { text: `📌 *${k.toUpperCase()}*\n\n${n}` }, { quoted: m });
});
reg('delnote', 'Hapus catatan grup', { adminOnly: true }, async ({ sock, m, text }) => {
  const k = text.trim().toLowerCase();
  delete gdata(m.chat).notes[k]; saveDB();
  await sock.sendMessage(m.chat, { text: `🗑️ Catatan *${k}* dihapus.` }, { quoted: m });
});
reg('listnote', 'Daftar semua catatan grup', async ({ sock, m, prefix }) => {
  const keys = Object.keys(gdata(m.chat).notes);
  await sock.sendMessage(m.chat, { text: keys.length ? `📚 *CATATAN GRUP*\n${keys.map(k => `• ${prefix}getnote ${k}`).join('\n')}` : 'Belum ada catatan tersimpan.' }, { quoted: m });
});

// Pins & Events
reg('pinmsg', 'Sematkan pesan penting di daftar pin grup', { adminOnly: true }, async ({ sock, m, text }) => {
  const q = text || m.message?.extendedTextMessage?.contextInfo?.quotedMessage?.conversation || '';
  if (!q) return sock.sendMessage(m.chat, { text: 'Balas pesan atau ketik teks untuk di-pin.' }, { quoted: m });
  gdata(m.chat).pins.push({ text: q.slice(0, 300), by: m.sender, at: Date.now() }); saveDB();
  await sock.sendMessage(m.chat, { text: '📌 Pesan ditambahkan ke papan pin grup.' }, { quoted: m });
});
reg('pins', 'Lihat daftar pesan yang di-pin di grup', async ({ sock, m }) => {
  const pins = gdata(m.chat).pins;
  await sock.sendMessage(m.chat, { text: pins.length ? `📌 *PESAN DISEMATKAN*\n${pins.map((p, i) => `${i + 1}. ${p.text}`).join('\n')}` : 'Belum ada pesan yang di-pin.' }, { quoted: m });
});
reg('unpin', 'Hapus pin berdasarkan nomor urut', { adminOnly: true }, async ({ sock, m, args }) => {
  const idx = parseInt(args[0]) - 1;
  const pins = gdata(m.chat).pins;
  if (!(idx >= 0 && idx < pins.length)) return sock.sendMessage(m.chat, { text: 'Nomor pin tidak valid.' }, { quoted: m });
  pins.splice(idx, 1); saveDB();
  await sock.sendMessage(m.chat, { text: '✅ Pin berhasil dihapus.' }, { quoted: m });
});
reg('clearpins', 'Hapus semua pin grup', { adminOnly: true }, async ({ sock, m }) => {
  gdata(m.chat).pins = []; saveDB();
  await sock.sendMessage(m.chat, { text: '🧹 Semua pin grup dibersihkan.' }, { quoted: m });
});

// Filters & Badword Blacklist
reg('addfilter', 'Tambah balasan otomatis: .addfilter <kata>|<balasan>', { adminOnly: true }, async ({ sock, m, text, prefix }) => {
  const [k, ...v] = text.split('|');
  if (!k?.trim() || !v.length) return sock.sendMessage(m.chat, { text: `Format: *${prefix}addfilter halo|Halo juga! 👋*` }, { quoted: m });
  gdata(m.chat).filters[k.trim().toLowerCase()] = v.join('|').trim(); saveDB();
  await sock.sendMessage(m.chat, { text: `✅ Auto-reply untuk *${k.trim().toLowerCase()}* aktif.` }, { quoted: m });
});
reg('delfilter', 'Hapus auto-reply grup', { adminOnly: true }, async ({ sock, m, text }) => {
  const k = text.trim().toLowerCase();
  delete gdata(m.chat).filters[k]; saveDB();
  await sock.sendMessage(m.chat, { text: `🗑️ Filter *${k}* dihapus.` }, { quoted: m });
});
reg('listfilter', 'Daftar auto-reply aktif di grup', async ({ sock, m }) => {
  const keys = Object.keys(gdata(m.chat).filters);
  await sock.sendMessage(m.chat, { text: keys.length ? `🤖 *FILTER AUTO-REPLY*\n${keys.map(k => `• ${k}`).join('\n')}` : 'Belum ada filter auto-reply.' }, { quoted: m });
});
reg('addbadword', 'Tambah kata terlarang di grup', { adminOnly: true }, async ({ sock, m, text }) => {
  const w = text.trim().toLowerCase(); if (!w) return;
  const g = gdata(m.chat); if (!g.blacklist.includes(w)) g.blacklist.push(w); saveDB();
  await sock.sendMessage(m.chat, { text: `🚫 Kata *${w}* ditambahkan ke blacklist grup.` }, { quoted: m });
});
reg('delbadword', 'Hapus kata dari daftar terlarang grup', { adminOnly: true }, async ({ sock, m, text }) => {
  const w = text.trim().toLowerCase();
  const g = gdata(m.chat); g.blacklist = g.blacklist.filter(x => x !== w); saveDB();
  await sock.sendMessage(m.chat, { text: `✅ Kata *${w}* dihapus dari blacklist.` }, { quoted: m });
});
reg('listbadword', 'Lihat daftar kata terlarang grup', { adminOnly: true }, async ({ sock, m }) => {
  const bl = gdata(m.chat).blacklist;
  await sock.sendMessage(m.chat, { text: bl.length ? `🚫 *BLACKLIST KATA*\n${bl.map(w => `• ${w}`).join('\n')}` : 'Daftar badword grup kosong.' }, { quoted: m });
});

// Extra Anti-Protection Toggles (+25 commands)
const ANTI_FLAGS = [
  ['antiviewonce', 'Meneruskan otomatis pesan sekali lihat (ViewOnce)'],
  ['antiforward', 'Menghapus pesan terus-terusan (forwarded)'],
  ['antiaudio', 'Melarang pesan audio/VN di grup'],
  ['antivideo', 'Melarang pengiriman video di grup'],
  ['antiimage', 'Melarang pengiriman gambar di grup'],
  ['antidocument', 'Melarang pengiriman dokumen di grup'],
  ['anticontact', 'Melarang pengiriman kartu kontak'],
  ['antilocation', 'Melarang pengiriman lokasi'],
  ['antipoll', 'Melarang pembuatan polling'],
  ['antichannel', 'Melarang link saluran WhatsApp'],
  ['antiwa', 'Melarang link wa.me / nomor WA luar'],
  ['antiig', 'Melarang link Instagram'],
  ['antitiktok', 'Melarang link TikTok'],
  ['antiyt', 'Melarang link YouTube'],
  ['antifb', 'Melarang link Facebook'],
  ['antitele', 'Melarang link Telegram'],
  ['antidiscord', 'Melarang link Discord'],
  ['anticaps', 'Peringatan teks HURUF KAPITAL berlebihan'],
  ['antispam', 'Anti-spam pesan beruntun cepat'],
  ['antimention', 'Melarang mention massal member'],
  ['antistatus', 'Melarang mention status grup'],
  ['antinsfw', 'Filter konten dewasa/NSFW'],
  ['antibot', 'Keluarkan bot lain yang masuk grup'],
  ['antivirtex', 'Blokir pesan teks ekstrem / virtex'],
  ['antidelete', 'Deteksi pesan yang dihapus member']
];

for (const [flag, desc] of ANTI_FLAGS) {
  reg(flag, `${desc} (on/off)`, { adminOnly: true }, async ({ sock, m, args, prefix }) => {
    const g = gdata(m.chat);
    const v = (args[0] || '').toLowerCase();
    if (v === 'on' || v === '1') g.anti[flag] = true;
    else if (v === 'off' || v === '0') g.anti[flag] = false;
    else g.anti[flag] = !g.anti[flag];
    saveDB();
    await sock.sendMessage(m.chat, { text: `🛡️ *${flag.toUpperCase()}*: ${g.anti[flag] ? '✅ AKTIF' : '❌ NONAKTIF'}\n_${desc}_\nGunakan *${prefix}${flag} on/off*` }, { quoted: m });
  });
}

// Member & Group Utilities (+54 commands)
reg('groupstats', 'Statistik lengkap grup saat ini', async ({ sock, m, meta }) => {
  const parts = meta?.participants || [];
  const admins = parts.filter(p => p.admin).length;
  const g = gdata(m.chat);
  await sock.sendMessage(m.chat, {
    text: `📊 *STATISTIK GRUP*\n• Nama     : ${meta?.subject || '-'}\n• Member   : ${parts.length} (${admins} admin)\n• Catatan  : ${Object.keys(g.notes).length}\n• Filter   : ${Object.keys(g.filters).length}\n• Pin      : ${g.pins.length}\n• Pelindung: ${Object.values(g.anti).filter(Boolean).length} fitur aktif`
  }, { quoted: m });
});
reg('listonline', 'Cek anggota yang baru aktif berinteraksi', async ({ sock, m }) => {
  const recent = Object.entries(db.users || {})
    .filter(([, u]) => u.lastSeen && Date.now() - u.lastSeen < 1800000)
    .slice(0, 25).map(([jid]) => jid);
  await sock.sendMessage(m.chat, {
    text: recent.length ? `🟢 *AKTIF 30 MENIT TERAKHIR*\n${recent.map((j, i) => `${i + 1}. ${mention(j)}`).join('\n')}` : 'Belum ada aktivitas tercatat baru-baru ini.',
    mentions: recent
  }, { quoted: m });
});
reg('jodohgrup', 'Pasangkan 2 anggota grup secara acak', async ({ sock, m, meta }) => {
  const parts = (meta?.participants || []).map(p => p.id);
  if (parts.length < 2) return;
  const a = pick(parts);
  let b = pick(parts); while (b === a) b = pick(parts);
  await sock.sendMessage(m.chat, { text: `💘 *PASANGAN ACAK GRUP HARI INI*\n\n${mention(a)} ❤️ ${mention(b)}\nKecocokan: *${rand(65, 100)}%*`, mentions: [a, b] }, { quoted: m });
});
reg('siapaganteng', 'Pilih member terganteng secara acak', async ({ sock, m, meta }) => {
  const w = pick((meta?.participants || []).map(p => p.id));
  await sock.sendMessage(m.chat, { text: `😎 Member paling ganteng hari ini adalah ${mention(w)}!`, mentions: [w] }, { quoted: m });
});
reg('siapacantik', 'Pilih member tercantik secara acak', async ({ sock, m, meta }) => {
  const w = pick((meta?.participants || []).map(p => p.id));
  await sock.sendMessage(m.chat, { text: `✨ Member paling cantik hari ini adalah ${mention(w)}!`, mentions: [w] }, { quoted: m });
});
reg('siapapintar', 'Pilih member terpintar secara acak', async ({ sock, m, meta }) => {
  const w = pick((meta?.participants || []).map(p => p.id));
  await sock.sendMessage(m.chat, { text: `🧠 Member paling jenius di grup ini adalah ${mention(w)}!`, mentions: [w] }, { quoted: m });
});
reg('siapasultan', 'Pilih sultan grup secara acak', async ({ sock, m, meta }) => {
  const w = pick((meta?.participants || []).map(p => p.id));
  await sock.sendMessage(m.chat, { text: `💎 Sultan paling dermawan di grup ini adalah ${mention(w)}!`, mentions: [w] }, { quoted: m });
});
reg('siapabucin', 'Pilih member paling bucin secara acak', async ({ sock, m, meta }) => {
  const w = pick((meta?.participants || []).map(p => p.id));
  await sock.sendMessage(m.chat, { text: `🥰 Gelar paling bucin jatuh kepada ${mention(w)}!`, mentions: [w] }, { quoted: m });
});
reg('absen', 'Mulai atau isi daftar hadir (absen) grup', async ({ sock, m }) => {
  const g = gdata(m.chat);
  g.absen = g.absen || { topic: 'Absen Harian', list: [] };
  if (!g.absen.list.includes(m.sender)) g.absen.list.push(m.sender);
  saveDB();
  await sock.sendMessage(m.chat, {
    text: `📋 *${g.absen.topic.toUpperCase()}*\nTotal hadir: *${g.absen.list.length}*\n\n${g.absen.list.map((j, i) => `${i + 1}. ${mention(j)}`).join('\n')}`,
    mentions: g.absen.list
  }, { quoted: m });
});
reg('mulaiabsen', 'Buat sesi absen baru dengan topik', { adminOnly: true }, async ({ sock, m, text }) => {
  const g = gdata(m.chat);
  g.absen = { topic: text || 'Absen Harian', list: [m.sender] };
  saveDB();
  await sock.sendMessage(m.chat, { text: `✅ Sesi *${g.absen.topic}* dimulai! Ketik *.absen* untuk mengisi kehadiran.` }, { quoted: m });
});
reg('tutupabsen', 'Tutup dan reset sesi absen grup', { adminOnly: true }, async ({ sock, m }) => {
  delete gdata(m.chat).absen; saveDB();
  await sock.sendMessage(m.chat, { text: '🔒 Sesi absen telah ditutup.' }, { quoted: m });
});

// More quick group utilities (+43)
const EXTRA_GROUP_OPS = [
  ['cekadmin', 'Cek apakah kamu admin grup', async ({ sock, m, isAdmin }) => sock.sendMessage(m.chat, { text: isAdmin ? '👑 Kamu adalah *Admin Grup*.' : '👤 Kamu adalah *Member Biasa*.' }, { quoted: m })],
  ['cekbotadmin', 'Cek apakah bot sudah menjadi admin', async ({ sock, m, isBotAdmin }) => sock.sendMessage(m.chat, { text: isBotAdmin ? '🤖 Bot sudah menjadi *Admin Grup*.' : '⚠️ Bot belum menjadi admin grup.' }, { quoted: m })],
  ['idgrup', 'Tampilkan ID JID grup ini', async ({ sock, m }) => sock.sendMessage(m.chat, { text: `🆔 \`${m.chat}\`` }, { quoted: m })],
  ['namagrup', 'Tampilkan nama grup saat ini', async ({ sock, m, meta }) => sock.sendMessage(m.chat, { text: `🏷️ *${meta?.subject || '-'}*` }, { quoted: m })],
  ['deskgrup', 'Tampilkan deskripsi grup', async ({ sock, m, meta }) => sock.sendMessage(m.chat, { text: `📝 *DESKRIPSI GRUP*\n\n${meta?.desc || '(Tidak ada deskripsi)'}` }, { quoted: m })],
  ['totalmember', 'Hitung total anggota & admin grup', async ({ sock, m, meta }) => { const p = meta?.participants || []; return sock.sendMessage(m.chat, { text: `👥 Total Anggota: *${p.length}* | Admin: *${p.filter(x => x.admin).length}*` }, { quoted: m }); }],
  ['ownergrup', 'Lihat pembuat/owner grup ini', async ({ sock, m, meta }) => { const o = meta?.owner || meta?.participants?.find(p => p.admin === 'superadmin')?.id; return sock.sendMessage(m.chat, { text: o ? `👑 Owner Grup: ${mention(o)}` : 'Owner grup tidak terdeteksi.', mentions: o ? [o] : [] }, { quoted: m }); }],
  ['resetwarnall', 'Reset semua peringatan (warn) di grup', async ({ sock, m }) => { gdata(m.chat).warns = {}; saveDB(); return sock.sendMessage(m.chat, { text: '🧹 Seluruh data warn member di grup ini telah direset.' }, { quoted: m }); }],
  ['antilinkall', 'Aktifkan semua filter link sosial media sekaligus', async ({ sock, m }) => { const g = gdata(m.chat); for (const k of ['antilink', 'antiwa', 'antiig', 'antitiktok', 'antiyt', 'antifb', 'antitele', 'antidiscord', 'antichannel']) g.anti[k] = true; saveDB(); return sock.sendMessage(m.chat, { text: '🛡️ Seluruh proteksi anti-link diaktifkan!' }, { quoted: m }); }],
  ['antilinkoff', 'Nonaktifkan semua filter link sekaligus', async ({ sock, m }) => { const g = gdata(m.chat); for (const k of ['antilink', 'antiwa', 'antiig', 'antitiktok', 'antiyt', 'antifb', 'antitele', 'antidiscord', 'antichannel']) g.anti[k] = false; saveDB(); return sock.sendMessage(m.chat, { text: '🔓 Seluruh proteksi anti-link dinonaktifkan.' }, { quoted: m }); }]
];
for (const [n, d, fn] of EXTRA_GROUP_OPS) reg(n, d, { adminOnly: ['resetwarnall', 'antilinkall', 'antilinkoff'].includes(n) }, fn);

// 33 quick group poll/announce/tag helpers
const QUICK_TAGS = [
  ['tagmabar', 'Ajak mabar semua member'], ['tagrapat', 'Panggil member untuk rapat/diskusi'],
  ['tagtugas', 'Ingatkan deadline tugas'], ['tagsahur', 'Bangunkan sahur seluruh grup'],
  ['tagbuka', 'Pengumuman buka puasa grup'], ['tagjumatan', 'Ingatkan salat Jumat'],
  ['tagpagi', 'Sapaan selamat pagi grup'], ['tagmalam', 'Sapaan selamat malam grup'],
  ['taggiveaway', 'Pengumuman giveaway grup'], ['tagevent', 'Pengumuman event grup'],
  ['taginfo', 'Pengumuman info penting'], ['tagdarurat', 'Panggilan darurat semua member'],
  ['taggame', 'Ajak main mini-game bot'], ['tagquiz', 'Ajak main kuis bareng'],
  ['tagabsen', 'Ingatkan isi absen grup'], ['tagrules', 'Ingatkan baca peraturan grup'],
  ['tagbayar', 'Ingatkan patungan/kas grup'], ['tagngopi', 'Ajak ngopi/nongkrong bareng'],
  ['tagvoice', 'Ajak masuk voice call'], ['tagstreaming', 'Ajak nobar / live streaming'],
  ['tagupdate', 'Pengumuman update fitur bot'], ['tagvote', 'Ajak member mengisi voting'],
  ['tagramai', 'Panggil member biar grup ramai'], ['tagweekend', 'Sapaan akhir pekan'],
  ['tagsenin', 'Semangat hari Senin'], ['tagjumat', 'Jumat berkah untuk semua'],
  ['taglebaran', 'Ucapan hari raya'], ['tagtahunbaru', 'Ucapan tahun baru'],
  ['tagultah', 'Ucapan ulang tahun member'], ['taglulus', 'Ucapan selamat kelulusan'],
  ['tagmenang', 'Ucapan selamat kemenangan'], ['tagdoa', 'Ajak doa bersama'],
  ['tagistirahat', 'Ingatkan istirahat & minum air']
];
for (const [n, d] of QUICK_TAGS) {
  reg(n, d, { adminOnly: true }, async ({ sock, m, text, meta }) => {
    const mentions = (meta?.participants || []).map(p => p.id);
    await sock.sendMessage(m.chat, { text: `📣 *${d.toUpperCase()}*\n${text || 'Perhatian untuk seluruh anggota grup!'}`, mentions }, { quoted: m });
  });
}

module.exports = list;
