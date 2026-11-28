const fs = require('fs');
const path = require('path');
const os = require('os');
const config = require('../../config');
const { db, settings, saveDB, saveSettings, getUser } = require('../../lib/database');
const { getTarget, mention, fmt, runtime } = require('../../lib/utils');

const list = [];
const reg = (name, desc, fn) => list.push({ name, category: 'owner', ownerOnly: true, description: desc, execute: fn });

// System & Bot Identity
reg('setbotname', 'Ubah nama tampilan bot', async ({ sock, m, text, prefix }) => {
  if (!text) return sock.sendMessage(m.chat, { text: `Contoh: *${prefix}setbotname XENIUS AI PRO*` }, { quoted: m });
  config.botName = text.trim(); settings.botName = config.botName; saveSettings();
  await sock.sendMessage(m.chat, { text: `✅ Nama bot diubah menjadi *${config.botName}*` }, { quoted: m });
});
reg('setownername', 'Ubah nama owner bot', async ({ sock, m, text }) => {
  if (!text) return;
  config.ownerName = text.trim(); settings.ownerName = config.ownerName; saveSettings();
  await sock.sendMessage(m.chat, { text: `✅ Nama owner diubah menjadi *${config.ownerName}*` }, { quoted: m });
});
reg('addowner', 'Tambah nomor owner tambahan', async ({ sock, m, text }) => {
  const num = text.replace(/\D/g, ''); if (!num) return;
  settings.extraOwners = settings.extraOwners || [];
  if (!settings.extraOwners.includes(num)) settings.extraOwners.push(num);
  saveSettings();
  await sock.sendMessage(m.chat, { text: `👑 Nomor *${num}* ditambahkan sebagai co-owner.` }, { quoted: m });
});
reg('delowner', 'Hapus nomor co-owner', async ({ sock, m, text }) => {
  const num = text.replace(/\D/g, '');
  settings.extraOwners = (settings.extraOwners || []).filter(x => x !== num);
  saveSettings();
  await sock.sendMessage(m.chat, { text: `🗑️ Nomor *${num}* dihapus dari co-owner.` }, { quoted: m });
});
reg('listowner', 'Daftar owner utama & tambahan', async ({ sock, m }) => {
  const extra = settings.extraOwners || [];
  await sock.sendMessage(m.chat, { text: `👑 *DAFTAR OWNER*\n• Utama: ${config.ownerNumber.join(', ')}\n• Tambahan: ${extra.length ? extra.join(', ') : '-'}` }, { quoted: m });
});
reg('setapikey', 'Simpan API Key layanan: .setapikey <nama> <key>', async ({ sock, m, args, prefix }) => {
  const [svc, key] = args;
  if (!svc || !key) return sock.sendMessage(m.chat, { text: `Contoh: *${prefix}setapikey gemini AIzaSy...*` }, { quoted: m });
  settings.apiKeys = settings.apiKeys || {};
  settings.apiKeys[svc.toLowerCase()] = key.trim();
  saveSettings();
  await sock.sendMessage(m.chat, { text: `🔑 API Key untuk *${svc.toLowerCase()}* berhasil disimpan.` }, { quoted: m });
});
reg('delapikey', 'Hapus API Key tersimpan', async ({ sock, m, args }) => {
  if (!args[0]) return;
  if (settings.apiKeys) delete settings.apiKeys[args[0].toLowerCase()];
  saveSettings();
  await sock.sendMessage(m.chat, { text: `🗑️ API Key *${args[0]}* dihapus.` }, { quoted: m });
});
reg('listapikey', 'Lihat daftar layanan API Key terpasang', async ({ sock, m }) => {
  const keys = Object.keys(settings.apiKeys || {});
  await sock.sendMessage(m.chat, { text: keys.length ? `🔑 *API KEYS TERPASANG*\n${keys.map(k => `• ${k}: ✅`).join('\n')}` : 'Belum ada API key kustom tersimpan.' }, { quoted: m });
});

// Toggles & Modes
const OWNER_TOGGLES = [
  ['autoread', 'Otomatis centang biru pesan masuk'],
  ['autotyping', 'Tampilkan status sedang mengetik saat proses'],
  ['autorecord', 'Tampilkan status merekam suara'],
  ['anticall', 'Tolak otomatis panggilan masuk ke bot'],
  ['gconly', 'Batasi bot hanya merespons di dalam grup'],
  ['pconly', 'Batasi bot hanya merespons di private chat'],
  ['maintenance', 'Aktifkan mode perbaikan (hanya owner)'],
  ['autostatusread', 'Otomatis lihat status WhatsApp kontak'],
  ['levelupnotif', 'Kirim notifikasi saat user naik level RPG'],
  ['errorreport', 'Kirim log error perintah langsung ke chat']
];
for (const [key, desc] of OWNER_TOGGLES) {
  reg(key, `${desc} (on/off)`, async ({ sock, m, args }) => {
    const v = (args[0] || '').toLowerCase();
    settings[key] = v === 'on' ? true : v === 'off' ? false : !settings[key];
    saveSettings();
    await sock.sendMessage(m.chat, { text: `⚙️ *${key.toUpperCase()}*: ${settings[key] ? '✅ ON' : '❌ OFF'}\n_${desc}_` }, { quoted: m });
  });
}

// Economy, Premium, Ban & Database Admin
reg('addprem', 'Beri status Premium ke user (@tag/nomor) [hari=30]', async ({ sock, m, args }) => {
  const target = getTarget(m); const days = Math.max(1, parseInt(args[1]) || 30);
  const u = getUser(target); u.premium = true; u.premiumUntil = Date.now() + days * 86400000; saveDB();
  await sock.sendMessage(m.chat, { text: `💎 ${mention(target)} sekarang *PREMIUM* selama *${days} hari*!`, mentions: [target] }, { quoted: m });
});
reg('delprem', 'Cabut status Premium user', async ({ sock, m }) => {
  const target = getTarget(m); const u = getUser(target); u.premium = false; u.premiumUntil = 0; saveDB();
  await sock.sendMessage(m.chat, { text: `🗑️ Status Premium ${mention(target)} dicabut.`, mentions: [target] }, { quoted: m });
});
reg('listprem', 'Daftar pengguna Premium aktif', async ({ sock, m }) => {
  const prems = Object.entries(db.users || {}).filter(([, u]) => u.premium);
  await sock.sendMessage(m.chat, {
    text: prems.length ? `💎 *DAFTAR USER PREMIUM (${prems.length})*\n${prems.map(([j], i) => `${i + 1}. ${mention(j)}`).join('\n')}` : 'Belum ada user premium.',
    mentions: prems.map(([j]) => j)
  }, { quoted: m });
});
reg('ban', 'Blokir user dari penggunaan bot', async ({ sock, m, text }) => {
  const target = getTarget(m); const u = getUser(target); u.banned = true; u.banReason = text || 'Melanggar aturan bot'; saveDB();
  await sock.sendMessage(m.chat, { text: `⛔ ${mention(target)} diblokir dari bot.`, mentions: [target] }, { quoted: m });
});
reg('unban', 'Buka blokir user dari bot', async ({ sock, m }) => {
  const target = getTarget(m); const u = getUser(target); u.banned = false; delete u.banReason; saveDB();
  await sock.sendMessage(m.chat, { text: `✅ Blokir ${mention(target)} dibuka.`, mentions: [target] }, { quoted: m });
});
reg('listban', 'Daftar user yang sedang di-ban', async ({ sock, m }) => {
  const bans = Object.entries(db.users || {}).filter(([, u]) => u.banned);
  await sock.sendMessage(m.chat, {
    text: bans.length ? `⛔ *DAFTAR USER BANNED (${bans.length})*\n${bans.map(([j], i) => `${i + 1}. ${mention(j)}`).join('\n')}` : 'Tidak ada user yang di-ban.',
    mentions: bans.map(([j]) => j)
  }, { quoted: m });
});
reg('addmoney', 'Tambah saldo koin user: .addmoney @user <jumlah>', async ({ sock, m, args }) => {
  const target = getTarget(m); const amt = Math.max(1, parseInt(args.find(a => /^\d+$/.test(a))) || 1000);
  const u = getUser(target); u.money = (u.money || 0) + amt; saveDB();
  await sock.sendMessage(m.chat, { text: `💰 +${fmt(amt)} koin ditambahkan ke ${mention(target)} (Total: ${fmt(u.money)}).`, mentions: [target] }, { quoted: m });
});
reg('addlimit', 'Tambah limit command user: .addlimit @user <jumlah>', async ({ sock, m, args }) => {
  const target = getTarget(m); const amt = Math.max(1, parseInt(args.find(a => /^\d+$/.test(a))) || 20);
  const u = getUser(target); u.limit = (u.limit || 0) + amt; saveDB();
  await sock.sendMessage(m.chat, { text: `🎟️ +${fmt(amt)} limit ditambahkan ke ${mention(target)} (Total: ${fmt(u.limit)}).`, mentions: [target] }, { quoted: m });
});
reg('addxp', 'Tambah XP user: .addxp @user <jumlah>', async ({ sock, m, args }) => {
  const target = getTarget(m); const amt = Math.max(1, parseInt(args.find(a => /^\d+$/.test(a))) || 500);
  const u = getUser(target); u.xp = (u.xp || 0) + amt; saveDB();
  await sock.sendMessage(m.chat, { text: `⭐ +${fmt(amt)} XP ditambahkan ke ${mention(target)}.`, mentions: [target] }, { quoted: m });
});
reg('resetuser', 'Reset seluruh data RPG & profil 1 user', async ({ sock, m }) => {
  const target = getTarget(m); delete db.users[target]; saveDB();
  await sock.sendMessage(m.chat, { text: `🧹 Data ${mention(target)} berhasil direset.`, mentions: [target] }, { quoted: m });
});
reg('resetlimitall', 'Reset limit harian semua user ke 30', async ({ sock, m }) => {
  for (const u of Object.values(db.users || {})) u.limit = 30;
  saveDB();
  await sock.sendMessage(m.chat, { text: '🔄 Limit seluruh pengguna berhasil direset ke 30.' }, { quoted: m });
});
reg('dbstats', 'Lihat ukuran & statistik database JSON', async ({ sock, m }) => {
  const dbPath = path.join(process.cwd(), 'database', 'db.json');
  const size = fs.existsSync(dbPath) ? (fs.statSync(dbPath).size / 1024).toFixed(1) : '0';
  await sock.sendMessage(m.chat, {
    text: `🗄️ *DATABASE STATS*\n• Users  : ${Object.keys(db.users || {}).length}\n• Groups : ${Object.keys(db.groups || {}).length}\n• Ukuran : ${size} KB`
  }, { quoted: m });
});
reg('backupdb', 'Kirim file cadangan database/db.json ke chat', async ({ sock, m }) => {
  saveDB();
  const dbPath = path.join(process.cwd(), 'database', 'db.json');
  if (!fs.existsSync(dbPath)) return sock.sendMessage(m.chat, { text: 'File db.json belum ada.' }, { quoted: m });
  await sock.sendMessage(m.chat, { document: fs.readFileSync(dbPath), mimetype: 'application/json', fileName: `xenius-backup-${Date.now()}.json` }, { quoted: m });
});
reg('cleartemp', 'Bersihkan folder file sementara (temp)', async ({ sock, m }) => {
  const dir = path.join(process.cwd(), 'temp');
  let n = 0;
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) { try { fs.unlinkSync(path.join(dir, f)); n++; } catch (_) {} }
  }
  await sock.sendMessage(m.chat, { text: `🧹 ${n} file sementara dihapus.` }, { quoted: m });
});
reg('gc', 'Jalankan manual garbage collector Node.js', async ({ sock, m }) => {
  if (global.gc) global.gc();
  const used = (process.memoryUsage().rss / 1048576).toFixed(1);
  await sock.sendMessage(m.chat, { text: `♻️ RAM saat ini: *${used} MB*` }, { quoted: m });
});
reg('sysinfo', 'Info lengkap OS, CPU, RAM, & Uptime server', async ({ sock, m }) => {
  const mem = process.memoryUsage();
  await sock.sendMessage(m.chat, {
    text: `🖥️ *SYSTEM INFO*\n• Platform : ${os.platform()} (${os.arch()})\n• Node.js  : ${process.version}\n• CPU      : ${os.cpus()[0]?.model || 'ARM64'} (${os.cpus().length} core)\n• RAM Bot  : ${(mem.rss / 1048576).toFixed(1)} MB\n• RAM Free : ${(os.freemem() / 1048576).toFixed(0)} / ${(os.totalmem() / 1048576).toFixed(0)} MB\n• Uptime   : ${runtime(process.uptime())}`
  }, { quoted: m });
});
reg('listgroup', 'Lihat semua grup yang diikuti bot', async ({ sock, m }) => {
  const groups = await sock.groupFetchAllParticipating();
  const entries = Object.values(groups || {});
  await sock.sendMessage(m.chat, {
    text: `🏘️ *DAFTAR GRUP (${entries.length})*\n${entries.slice(0, 40).map((g, i) => `${i + 1}. *${g.subject}* (${g.participants?.length || 0} member)`).join('\n')}`
  }, { quoted: m });
});
reg('setbio', 'Ubah bio profil WhatsApp bot', async ({ sock, m, text }) => {
  if (!text) return;
  await sock.updateProfileStatus(text.slice(0, 139));
  await sock.sendMessage(m.chat, { text: '✅ Bio WhatsApp bot diperbarui.' }, { quoted: m });
});
reg('setppbot', 'Ubah foto profil WhatsApp bot (balas gambar)', async ({ sock, m }) => {
  const { getMediaMsg, downloadMedia } = require('../../lib/utils');
  const media = getMediaMsg(m, ['imageMessage']);
  if (!media) return sock.sendMessage(m.chat, { text: 'Balas gambar untuk dijadikan PP bot.' }, { quoted: m });
  const buf = await downloadMedia(media.node, 'image');
  await sock.updateProfilePicture(sock.user.id, buf);
  await sock.sendMessage(m.chat, { text: '✅ Foto profil bot diperbarui.' }, { quoted: m });
});
reg('block', 'Blokir nomor di WhatsApp bot', async ({ sock, m }) => {
  const target = getTarget(m);
  await sock.updateBlockStatus(target, 'block');
  await sock.sendMessage(m.chat, { text: `🚫 Nomor ${target.split('@')[0]} diblokir di WhatsApp.` }, { quoted: m });
});
reg('unblock', 'Buka blokir nomor di WhatsApp bot', async ({ sock, m }) => {
  const target = getTarget(m);
  await sock.updateBlockStatus(target, 'unblock');
  await sock.sendMessage(m.chat, { text: `✅ Blokir nomor ${target.split('@')[0]} dibuka.` }, { quoted: m });
});
reg('join', 'Masukkan bot ke grup via link undangan', async ({ sock, m, text }) => {
  const code = (text.match(/chat\.whatsapp\.com\/([0-9A-Za-z]{20,24})/) || [])[1];
  if (!code) return sock.sendMessage(m.chat, { text: 'Kirim link undangan grup WhatsApp yang valid.' }, { quoted: m });
  await sock.groupAcceptInvite(code);
  await sock.sendMessage(m.chat, { text: '✅ Bot berhasil bergabung ke grup!' }, { quoted: m });
});
reg('leaveall', 'Keluar dari semua grup (konfirmasi: .leaveall confirm)', async ({ sock, m, args }) => {
  if (args[0] !== 'confirm') return sock.sendMessage(m.chat, { text: '⚠️ Ketik *.leaveall confirm* untuk keluar dari semua grup.' }, { quoted: m });
  const groups = Object.keys(await sock.groupFetchAllParticipating());
  for (const id of groups) { try { await sock.groupLeave(id); } catch (_) {} }
  await sock.sendMessage(m.chat, { text: `👋 Keluar dari ${groups.length} grup.` }, { quoted: m });
});
reg('getplugin', 'Kirim file source plugin ke chat: .getplugin <kategori/nama.js>', async ({ sock, m, text }) => {
  const p = path.join(process.cwd(), 'plugins', text.trim());
  if (!text.trim() || !fs.existsSync(p)) return sock.sendMessage(m.chat, { text: 'File plugin tidak ditemukan.' }, { quoted: m });
  await sock.sendMessage(m.chat, { document: fs.readFileSync(p), mimetype: 'application/javascript', fileName: path.basename(p) }, { quoted: m });
});
reg('listplugins', 'Lihat daftar seluruh file plugin aktif', async ({ sock, m }) => {
  const root = path.join(process.cwd(), 'plugins');
  const files = [];
  for (const d of fs.readdirSync(root)) {
    const dp = path.join(root, d);
    if (fs.statSync(dp).isDirectory()) {
      for (const f of fs.readdirSync(dp)) if (f.endsWith('.js')) files.push(`${d}/${f}`);
    }
  }
  await sock.sendMessage(m.chat, { text: `🧩 *DAFTAR FILE PLUGIN (${files.length})*\n${files.map(f => `• ${f}`).join('\n')}` }, { quoted: m });
});

module.exports = list;
