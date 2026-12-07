const fs = require('fs');
const os = require('os');
const path = require('path');
const { exec } = require('child_process');
const config = require('../../config');
const { db, settings, saveDB, saveDBNow, getUser } = require('../../lib/database');
const { MENU_VARIANTS } = require('../../lib/menuThemes');
const H = () => require('../../handler'); // lazy: hindari dependensi melingkar
const { getTarget, jidNum, tag, fmt, ms2time, fetchJSON, getMediaMsg, downloadMedia, sleep, cut } = require('../../lib/utils');

const O = (name, desc, fn, o = {}) => ({
  name, category: 'owner', ownerOnly: true, aliases: o.aliases, privateOnly: o.priv, description: desc,
  async execute(ctx) {
    try { const out = await fn(ctx); if (typeof out === 'string') await ctx.sock.sendMessage(ctx.m.chat, { text: out }, { quoted: ctx.m }); }
    catch (e) { await ctx.sock.sendMessage(ctx.m.chat, { text: `⚠️ ${e.message || e}` }, { quoted: ctx.m }); }
  }
});
const usr = ({ m, args }) => { const j = getTarget(m, args); if (!j) throw new Error('Tandai/reply/tulis nomor target.'); return j; };
const amt = ({ args }) => { const n = parseInt([...args].reverse().find(a => /^-?\d+$/.test(a) && a.length < 12)); if (!Number.isFinite(n)) throw new Error('Tulis jumlahnya (angka).'); return n; };
const needDanger = () => { if (!config.enableDangerous) throw new Error('Dinonaktifkan demi keamanan. Set `enableDangerous: true` di config.js (hanya jika kamu paham risikonya).'); };
const ownJid = sock => jidNum(sock.user.id) + '@s.whatsapp.net';
async function sendAll(sock, jids, content, delay) { let ok = 0; for (const j of jids) { try { await sock.sendMessage(j, content); ok++; } catch (_) {} await sleep(delay); } return ok; }

module.exports = [
  O('public', 'Mode publik: semua orang bisa pakai bot', () => { settings.publicMode = true; require('../../lib/database').saveSettings(); return '🌐 Mode *PUBLIK* aktif.'; }),
  O('self', 'Mode privat: hanya owner', () => { settings.publicMode = false; require('../../lib/database').saveSettings(); return '🔒 Mode *SELF* aktif (hanya owner).'; }),
  O('listvmenu', 'Daftar tampilan menu v1-v19', () => `🎨 *VARIAN MENU*\n${Object.values(MENU_VARIANTS).map(v => `${v.id} — ${v.name}`).join('\n')}`),
  O('reload', 'Muat ulang semua plugin tanpa restart', () => { const p = H().loadPlugins(); return `♻️ ${p.size} perintah dimuat ulang.`; }),
  O('restart', 'Restart bot (butuh process manager / loop npm start)', async ({ sock, m }) => { await sock.sendMessage(m.chat, { text: '🔄 Memulai ulang…' }, { quoted: m }); saveDBNow(); setTimeout(() => process.exit(0), 800); }),
  O('shutdown', 'Matikan bot', async ({ sock, m }) => { await sock.sendMessage(m.chat, { text: '🛑 Bot dimatikan.' }, { quoted: m }); saveDBNow(); setTimeout(() => process.exit(0), 800); }),
  O('broadcast', 'Kirim ke SEMUA grup: .broadcast teks', async ({ sock, rawText }) => { if (!rawText) return 'Contoh: .broadcast Pengumuman…'; const g = Object.keys(await sock.groupFetchAllParticipating()); const ok = await sendAll(sock, g, { text: `📢 *BROADCAST*\n\n${rawText}` }, 2000); return `✅ Terkirim ke ${ok}/${g.length} grup.`; }, { aliases: ['bc'] }),
  O('bcuser', 'Broadcast ke pengguna bot (maks 100, jeda 4 dtk). Risiko dibanned WA bila berlebihan', async ({ sock, rawText }) => { if (!rawText) return 'Contoh: .bcuser teks'; const u = Object.keys(db.users).filter(j => j.endsWith('@s.whatsapp.net')).slice(0, 100); return `✅ Terkirim ke ${await sendAll(sock, u, { text: `📢 ${rawText}` }, 4000)}/${u.length} pengguna.`; }),
  O('eval', 'Jalankan JavaScript (nonaktif default)', async ctx => { needDanger(); const AF = Object.getPrototypeOf(async function () {}).constructor; const r = await new AF('ctx', 'with(ctx){ return (' + ctx.rawText + ') }')(ctx); return require('util').inspect(r, { depth: 1 }).slice(0, 3000); }),
  O('exec', 'Jalankan perintah shell (nonaktif default)', ctx => { needDanger(); return new Promise(res => exec(ctx.rawText, { timeout: 20000, maxBuffer: 1e6 }, (e, so, se) => res(cut(`${so}${se}${e ? '\n' + e.message : ''}` || '(kosong)', 3000)))); }),
  O('ram', 'Pemakaian memori', () => { const mu = process.memoryUsage(); return `🧠 *RAM*\nProses: ${(mu.rss / 1048576).toFixed(0)} MB (heap ${(mu.heapUsed / 1048576).toFixed(0)} MB)\nSistem: ${((os.totalmem() - os.freemem()) / 1048576).toFixed(0)} / ${(os.totalmem() / 1048576).toFixed(0)} MB`; }),
  O('addcoin', 'Tambah koin: .addcoin @user 1000', c => { const j = usr(c), n = amt(c); getUser(j).coins += n; saveDB(); return `✅ ${n >= 0 ? '+' : ''}${fmt(n)} X-Coin untuk ${tag(j)}. Saldo: ${fmt(getUser(j).coins)}`; }),
  O('delcoin', 'Kurangi koin', c => { const j = usr(c), n = Math.abs(amt(c)); const u = getUser(j); u.coins = Math.max(0, u.coins - n); saveDB(); return `✅ -${fmt(n)}. Saldo: ${fmt(u.coins)}`; }),
  O('setcoin', 'Set koin', c => { const j = usr(c), n = Math.max(0, amt(c)); getUser(j).coins = n; saveDB(); return `✅ Saldo diset ${fmt(n)}`; }),
  O('addxp', 'Tambah XP', c => { const j = usr(c), n = amt(c); const u = getUser(j); u.xp = Math.max(0, u.xp + n); saveDB(); return `✅ XP sekarang ${u.xp}`; }),
  O('addlevel', 'Tambah level', c => { const j = usr(c), n = amt(c); const u = getUser(j); u.level = Math.max(1, u.level + n); saveDB(); return `✅ Level sekarang ${u.level}`; }),
  O('setlevel', 'Set level', c => { const j = usr(c), n = Math.max(1, amt(c)); getUser(j).level = n; saveDB(); return `✅ Level diset ${n}`; }),
  O('resetuser', 'Reset data RPG pengguna', c => { const j = usr(c); delete db.users[j]; getUser(j); saveDB(); return '✅ Data pengguna direset.'; }),
  O('resetcooldown', 'Reset semua cooldown RPG pengguna', c => { const j = usr(c); getUser(j).cd = {}; saveDB(); return '✅ Cooldown direset.'; }),
  O('ban', 'Blokir pengguna dari bot', c => { const j = usr(c); if (config.ownerNumber.includes(jidNum(j))) return 'Tidak bisa ban owner.'; settings.banned[j] = Date.now(); require('../../lib/database').saveSettings(); return `🚫 ${tag(j)} diblokir dari bot.`; }),
  O('unban', 'Buka blokir', c => { const j = usr(c); delete settings.banned[j]; require('../../lib/database').saveSettings(); return `✅ ${tag(j)} dibuka.`; }),
  O('listban', 'Daftar pengguna terblokir', () => { const l = Object.keys(settings.banned); return l.length ? `🚫 *BANNED (${l.length})*\n${l.map(j => '• +' + jidNum(j)).join('\n')}` : 'Tidak ada.'; }),
  O('bangc', 'Blokir grup ini dari bot', ({ m }) => { settings.bannedGroups[m.chat] = Date.now(); require('../../lib/database').saveSettings(); return '🚫 Grup ini diblokir dari bot.'; }),
  O('unbangc', 'Buka blokir grup (jalankan dari grup lain/ID): .unbangc <id>', ({ m, text }) => { const id = text || m.chat; delete settings.bannedGroups[id]; require('../../lib/database').saveSettings(); return `✅ ${id} dibuka.`; }),
  O('listgc', 'Grup yang diikuti bot', async ({ sock }) => { const g = Object.values(await sock.groupFetchAllParticipating()); return `👥 *GRUP (${g.length})*\n${g.slice(0, 60).map((x, i) => `${i + 1}. ${x.subject} (${x.participants.length})\n   ${x.id}`).join('\n')}`; }),
  O('joingc', 'Bot gabung via link: .joingc <link>', async ({ sock, text }) => { const c = (text.match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/) || [])[1]; if (!c) return 'Contoh: .joingc https://chat.whatsapp.com/XXXX'; await sock.groupAcceptInvite(c); return '✅ Bergabung.'; }),
  O('leaveid', 'Bot keluar dari grup: .leaveid <idgrup>', async ({ sock, text }) => { if (!/@g\.us$/.test(text)) return 'Contoh: .leaveid 1203630xxxx@g.us'; await sock.groupLeave(text); return '👋 Keluar.'; }),
  O('setbotname', 'Ganti nama bot di tampilan', ({ text }) => { if (!text) return 'Contoh: .setbotname Nama'; config.botName = text.slice(0, 30); settings.botName = config.botName; require('../../lib/database').saveSettings(); return `✅ Nama bot: ${config.botName}`; }),
  O('statistik', 'Statistik bot', ({ plugins }) => `📊 *STATISTIK*\nPerintah dijalankan: ${fmt(db.stats.totalCommands || 0)}\nPengguna: ${fmt(Object.keys(db.users).length)}\nGrup tercatat: ${fmt(Object.keys(db.groups).length)}\nFitur terpasang: ${plugins.size}\nUptime: ${ms2time(process.uptime() * 1000)}`),
  O('cmdstats', 'Perintah paling sering dipakai', () => { const e = Object.entries(db.stats.cmd || {}).sort((a, b) => b[1] - a[1]).slice(0, 15); return e.length ? `🏆 *TOP PERINTAH*\n${e.map(([k, v], i) => `${i + 1}. .${k} — ${v}×`).join('\n')}` : 'Belum ada data.'; }),
  O('backup', 'Backup seluruh file terbaru bot (ZIP) & kirim ke chat', async ({ sock, m }) => {
    saveDBNow();
    await sock.sendMessage(m.chat, { text: '📦 Mengemas backup seluruh file terbaru Xenius AI...' }, { quoted: m });
    const rootDir = path.resolve(__dirname, '..', '..');
    const outZip = path.join(os.tmpdir(), `xenius-backup-${Date.now()}.zip`);
    const py = [
      'import os, zipfile, sys',
      'root, out = sys.argv[1], sys.argv[2]',
      'skip = {"node_modules", "session", ".git", ".npm", "target"}',
      'with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:',
      '    for r, dirs, files in os.walk(root):',
      '        dirs[:] = [d for d in dirs if d not in skip and not d.startswith("session_backup")]',
      '        for fn in files:',
      '            if fn.endswith((".zip", ".so", ".bak")) or ".sqlite3" in fn: continue',
      '            fp = os.path.join(r, fn)',
      '            zf.write(fp, os.path.join("xenius-bot", os.path.relpath(fp, root)))'
    ].join('\n');
    const b64 = Buffer.from(py).toString('base64');
    await new Promise((resolve, reject) => {
      exec(`python3 -c "import base64;exec(base64.b64decode('${b64}'))" "${rootDir}" "${outZip}"`, { timeout: 30000 }, (err) => {
        if (err) {
          exec(`cd "${path.dirname(rootDir)}" && zip -rq "${outZip}" "${path.basename(rootDir)}" -x "*/node_modules/*" "*/.git/*" "*/xenius-core/target/*" "*/whatsmeow-ffi/*.so" "*.sqlite3*" "*/.git/*" "*/xenius-core/target/*" "*/whatsmeow-ffi/*.so" "*.sqlite3*" "*/session/*" "*/session_backup*/*" "*.zip"`, { timeout: 30000 }, (err2) => {
            if (err2) reject(new Error('Gagal membuat ZIP backup.'));
            else resolve();
          });
        } else resolve();
      });
    });
    const buf = fs.readFileSync(outZip);
    fs.unlinkSync(outZip);
    await sock.sendMessage(m.chat, {
      document: buf,
      mimetype: 'application/zip',
      fileName: `xenius-bot-backup-${new Date().toISOString().slice(0, 10)}.zip`,
      caption: `✅ *BACKUP FULL XENIUS AI*\n• Ukuran : *${(buf.length / 1024).toFixed(1)} KB*\n• Isi : Seluruh script, plugin terbaru, config, aset & database (tanpa node_modules & session).`
    }, { quoted: m });
  }),
  O('cleartmp', 'Hapus file sementara bot', () => { const t = process.env.TMPDIR || '/tmp'; let n = 0; for (const f of fs.readdirSync(t)) if (/^(xenius_|x_)/.test(f)) { try { fs.unlinkSync(path.join(t, f)); n++; } catch (_) {} } return `🧹 ${n} file dihapus.`; }),
  O('listuser', 'Jumlah & top pengguna', () => { const u = Object.values(db.users).sort((a, b) => b.level - a.level).slice(0, 10); return `👤 Total pengguna: ${Object.keys(db.users).length}\n${u.map((x, i) => `${i + 1}. ${x.name} — Lv.${x.level}`).join('\n')}`; }),
  O('addcode', 'Buat kode redeem: .addcode KODE koin [maksPakai]', ({ args }) => { const [k, c, mx = 1] = args; if (!k || !parseInt(c)) return 'Contoh: .addcode PROMO100 5000 10'; settings.redeemCodes[k.toUpperCase()] = { coins: parseInt(c), max: parseInt(mx) || 1, used: [] }; require('../../lib/database').saveSettings(); return `✅ Kode *${k.toUpperCase()}*: ${fmt(parseInt(c))} koin, maks ${mx}×.`; }),
  O('delcode', 'Hapus kode redeem', ({ args }) => { delete settings.redeemCodes[(args[0] || '').toUpperCase()]; require('../../lib/database').saveSettings(); return '✅ Dihapus.'; }),
  O('listcode', 'Daftar kode redeem', () => { const e = Object.entries(settings.redeemCodes); return e.length ? e.map(([k, v]) => `• ${k}: ${fmt(v.coins)} koin (${v.used.length}/${v.max})`).join('\n') : 'Belum ada kode.'; }),
  O('setbio', 'Ganti bio bot', async ({ sock, text }) => { if (!text) return 'Contoh: .setbio Xenius AI online'; await sock.updateProfileStatus(text.slice(0, 139)); return '✅ Bio diganti.'; }),
  O('setppbot', 'Ganti foto profil bot (reply gambar)', async ({ sock, m }) => { const md = getMediaMsg(m, ['imageMessage']); if (!md) return 'Balas gambar dengan .setppbot'; await sock.updateProfilePicture(ownJid(sock), await downloadMedia(md.node, 'image')); return '✅ Foto profil diganti.'; }),
  O('delppbot', 'Hapus foto profil bot', async ({ sock }) => { await sock.removeProfilePicture(ownJid(sock)); return '✅ Dihapus.'; }),
  O('block', 'Blokir kontak di WhatsApp', async c => { await c.sock.updateBlockStatus(usr(c), 'block'); return '🚫 Diblokir.'; }),
  O('unblock', 'Buka blokir kontak', async c => { await c.sock.updateBlockStatus(usr(c), 'unblock'); return '✅ Dibuka.'; }),
  O('listblock', 'Daftar kontak diblokir', async ({ sock }) => { const l = await sock.fetchBlocklist(); return l.length ? l.map(j => '• +' + jidNum(j)).join('\n') : 'Kosong.'; }),
  O('autoread', 'Baca pesan otomatis on/off', ({ args }) => { settings.autoRead = /^on$/i.test(args[0]) ? true : /^off$/i.test(args[0]) ? false : !settings.autoRead; require('../../lib/database').saveSettings(); return `Auto-read: *${settings.autoRead ? 'ON' : 'OFF'}*`; }),
  O('autotyping', 'Indikator mengetik on/off', ({ args }) => { settings.autoTyping = /^on$/i.test(args[0]) ? true : /^off$/i.test(args[0]) ? false : !settings.autoTyping; require('../../lib/database').saveSettings(); return `Auto-typing: *${settings.autoTyping ? 'ON' : 'OFF'}*`; }),
  O('resetdb', 'HAPUS semua data pengguna & grup: .resetdb yakin', ({ args }) => { if (args[0] !== 'yakin') return '⚠️ Ini menghapus SEMUA data. Ketik: .resetdb yakin'; db.users = {}; db.groups = {}; db.guilds = {}; db.market = {}; saveDBNow(); return '🗑️ Database direset.'; }),
  O('uptime', 'Lama bot menyala', () => `⏱️ ${ms2time(process.uptime() * 1000)}`),
  O('host', 'Info host', () => `🖥️ ${os.type()} ${os.release()} (${os.arch()})\nCPU: ${os.cpus()[0]?.model || '-'} ×${os.cpus().length}\nNode: ${process.version}\nHostname: ${os.hostname()}`),
  O('say', 'Bot mengirim teks ke chat ID: .say <jid> <teks>', async ({ sock, args }) => { const [j, ...t] = args; if (!/@(s\.whatsapp\.net|g\.us)$/.test(j || '') || !t.length) return 'Contoh: .say 62812xxxx@s.whatsapp.net halo'; await sock.sendMessage(j, { text: t.join(' ') }); return '✅ Terkirim.'; }),
  O('sendto', 'Kirim pesan ke nomor: .sendto 62812xxxx teks', async ({ sock, args }) => { const n = (args[0] || '').replace(/\D/g, ''); if (n.length < 8 || args.length < 2) return 'Contoh: .sendto 62812xxxx halo'; await sock.sendMessage(n + '@s.whatsapp.net', { text: args.slice(1).join(' ') }); return '✅ Terkirim.'; }),
  O('react', 'Beri reaksi emoji pada pesan yang di-reply', async ({ sock, m, text }) => { const c = m.message?.extendedTextMessage?.contextInfo; if (!c?.stanzaId) return 'Balas pesan lalu: .react 🔥'; await sock.sendMessage(m.chat, { react: { text: text || '👍', key: { remoteJid: m.chat, id: c.stanzaId, participant: c.participant, fromMe: false } } }); }),
  O('addowner', 'Tambah owner tambahan', c => { const n = jidNum(usr(c)); if (!settings.extraOwners.includes(n)) settings.extraOwners.push(n); require('../../lib/database').saveSettings(); return `✅ +${n} jadi owner.`; }),
  O('delowner', 'Hapus owner tambahan', c => { const n = jidNum(usr(c)); settings.extraOwners = settings.extraOwners.filter(x => x !== n); require('../../lib/database').saveSettings(); return `✅ +${n} dicabut.`; }),
  O('listowner', 'Daftar owner', () => `👑 Utama: ${config.ownerNumber.map(n => '+' + n).join(', ')}\nTambahan: ${settings.extraOwners.map(n => '+' + n).join(', ') || '-'}`),
  O('setapikey', 'Simpan API key (chat pribadi): .setapikey gemini KEY', ({ args }) => { const [k, v] = args; if (!k || !v) return 'Contoh: .setapikey gemini AIza…\nNama lain: downloader, dll.'; settings.apiKeys[k.toLowerCase()] = v; require('../../lib/database').saveSettings(); return `✅ Key "${k}" tersimpan. Hapus pesanmu tadi agar tidak terbaca orang lain.`; }, { priv: true }),
  O('delapikey', 'Hapus API key', ({ args }) => { delete settings.apiKeys[(args[0] || '').toLowerCase()]; require('../../lib/database').saveSettings(); return '✅ Dihapus.'; }),
  O('listapikey', 'Daftar API key (disamarkan)', () => { const e = Object.entries(settings.apiKeys); return e.length ? e.map(([k, v]) => `• ${k}: ${v.slice(0, 4)}…${v.slice(-3)}`).join('\n') : 'Belum ada key.'; }),
  O('setdownapi', 'Atur base URL API downloader: .setdownapi https://…', ({ text }) => { if (!/^https?:\/\//.test(text)) return 'Contoh: .setdownapi https://api.contoh.com'; settings.downloaderApi = text.replace(/\/$/, ''); require('../../lib/database').saveSettings(); return `✅ Downloader API: ${settings.downloaderApi}`; }),
  O('checkapi', 'Cek ketersediaan layanan eksternal', async () => {
    const T = { 'Open-Meteo': 'https://api.open-meteo.com/v1/forecast?latitude=0&longitude=0&current=temperature_2m', BMKG: 'https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json', 'ER-API': 'https://open.er-api.com/v6/latest/USD', Aladhan: 'https://api.aladhan.com/v1/timings?latitude=-6.2&longitude=106.8', Jikan: 'https://api.jikan.moe/v4/random/anime', 'waifu.pics': 'https://api.waifu.pics/sfw/waifu', Wikipedia: 'https://id.wikipedia.org/api/rest_v1/page/summary/Indonesia', GitHub: 'https://api.github.com/zen', AlQuran: 'https://api.alquran.cloud/v1/surah/1', CoinGecko: 'https://api.coingecko.com/api/v3/ping' };
    const r = await Promise.all(Object.entries(T).map(async ([k, u]) => { const t = Date.now(); try { await fetchJSON(u, { timeout: 7000 }); return `✅ ${k} (${Date.now() - t} ms)`; } catch (e) { return `❌ ${k} — ${e.message}`; } }));
    return `🔌 *STATUS LAYANAN*\n${r.join('\n')}`;
  }),
  O('pluginlist', 'Jumlah perintah per kategori', ({ plugins }) => { const c = {}; for (const p of plugins.values()) c[p.category] = (c[p.category] || 0) + 1; return `🧩 *PLUGIN (${plugins.size})*\n${Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${v}`).join('\n')}`; }),
  O('lasterror', 'Error terakhir', () => H().errors.length ? H().errors.slice(-3).map(e => `🕒 ${new Date(e.at).toISOString()}\n${e.msg}`).join('\n\n') : '✅ Tidak ada error tercatat.'),
  O('disablecmd', 'Nonaktifkan perintah: .disablecmd nama', ({ args, plugins }) => { const n = (args[0] || '').toLowerCase(); if (!plugins.has(n)) return 'Perintah tidak ditemukan (pakai nama utama).'; if (['disablecmd', 'enablecmd', 'owner'].includes(n)) return 'Perintah ini tidak boleh dimatikan.'; if (!settings.disabled.includes(n)) settings.disabled.push(n); require('../../lib/database').saveSettings(); return `⛔ .${n} dinonaktifkan untuk non-owner.`; }),
  O('enablecmd', 'Aktifkan lagi perintah', ({ args }) => { settings.disabled = settings.disabled.filter(x => x !== (args[0] || '').toLowerCase()); require('../../lib/database').saveSettings(); return '✅ Diaktifkan.'; }),
  O('jid', 'Tampilkan JID chat & pengirim', ({ m }) => `💬 Chat  : ${m.chat}\n👤 Sender: ${m.sender}`)
];
