const os = require('os');
const { reply, fmt, getTarget, tag } = require('../../lib/util');
const { settings, saveSettings, getUser, saveDB, db } = require('../../lib/database');

const own = { category: 'owner', ownerOnly: true };

module.exports = [
  {
    ...own, name: 'public', description: 'Mode publik: semua orang bisa pakai bot',
    async execute({ sock, m }) { settings.publicMode = true; saveSettings(); reply(sock, m, '🌐 Mode *PUBLIC* aktif.'); }
  },
  {
    ...own, name: 'self', description: 'Mode self: hanya owner yang bisa pakai bot',
    async execute({ sock, m }) { settings.publicMode = false; saveSettings(); reply(sock, m, '🔒 Mode *SELF* aktif. Hanya owner yang dilayani.'); }
  },
  {
    ...own, name: 'addcoin', description: 'Tambah X-Coin pemain (owner)',
    async execute({ sock, m, args, text, prefix }) {
      const t = getTarget(m, text); const n = parseInt(args.find(a => /^-?\d{1,9}$/.test(a)));
      if (!t || !n) return reply(sock, m, `Contoh: *${prefix}addcoin @user 1000*`);
      const u = getUser(t); u.coins = Math.max(0, u.coins + n); saveDB();
      reply(sock, m, `💰 ${n >= 0 ? '+' : ''}${fmt(n)} untuk ${tag(t)}. Saldo: ${fmt(u.coins)}`, { mentions: [t] });
    }
  },
  {
    ...own, name: 'broadcast', aliases: ['bc'], description: 'Kirim pesan ke semua grup yang diikuti bot',
    async execute({ sock, m, text, prefix }) {
      if (!text) return reply(sock, m, `Contoh: *${prefix}broadcast Halo semuanya!*`);
      const groups = Object.keys(await sock.groupFetchAllParticipating());
      reply(sock, m, `📡 Mengirim ke ${groups.length} grup...`);
      let ok = 0;
      for (const id of groups) {
        try { await sock.sendMessage(id, { text: `📢 *BROADCAST XENIUS AI*\n\n${text}` }); ok++; } catch (e) { /* lewati */ }
        await new Promise(r => setTimeout(r, 1500)); // jeda agar tidak dianggap spam
      }
      reply(sock, m, `✅ Terkirim ke ${ok}/${groups.length} grup.`);
    }
  },
  {
    ...own, name: 'reload', description: 'Muat ulang semua plugin tanpa restart',
    async execute({ sock, m }) {
      const { loadPlugins } = require('../../handler');
      const n = loadPlugins().size; reply(sock, m, `♻️ ${n} perintah dimuat ulang.`);
    }
  },
  {
    category: 'owner', name: 'ram', aliases: ['memori'], description: 'Pemakaian RAM & uptime bot',
    async execute({ sock, m }) {
      const p = process.memoryUsage();
      reply(sock, m, `🧠 *SISTEM*\n• RAM bot : ${(p.rss / 1048576).toFixed(1)} MB\n• Heap : ${(p.heapUsed / 1048576).toFixed(1)} MB\n• RAM perangkat : ${((os.totalmem() - os.freemem()) / 1048576).toFixed(0)} / ${(os.totalmem() / 1048576).toFixed(0)} MB\n• Uptime : ${Math.floor(process.uptime() / 3600)} jam ${Math.floor(process.uptime() % 3600 / 60)} menit\n• Pengguna : ${Object.keys(db.users).length}`);
    }
  }
];
