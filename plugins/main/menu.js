const { getMenuVariant, getUser } = require('../../lib/database');
const { buildMenuPayload } = require('../../lib/menuThemes');

module.exports = {
  name: 'menu',
  aliases: ['help', 'dashboard', 'xeniusmenu'],
  category: 'main',
  description: 'Menampilkan dasbor utama Xenius AI (mendukung tampilan v1 - v19)',
  async execute({ sock, m, args, prefix, plugins }) {
    const activeVariant = getMenuVariant();
    const filterCat = (args[0] || '').toLowerCase();
    const user = getUser(m.sender);

    // Kelompokkan semua plugin berdasarkan kategori
    let grouped = {};
    let totalCmds = 0;
    for (const plugin of plugins.values()) {
      const cat = (plugin.category || 'umum').toLowerCase();
      if (filterCat && cat !== filterCat) continue;
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(plugin.name);
      totalCmds++;
    }
    // Tanpa filter: tampilkan ringkasan kategori agar pesan tidak menjadi ribuan baris (lihat .allmenu untuk semuanya)
    if (!filterCat) {
      const rows = Object.entries(grouped).sort((a, b) => b[1].length - a[1].length).map(([c, l]) => `menu ${c}  (${l.length})`);
      grouped = { 'KATEGORI': rows, 'TIPS': ['allmenu  (semua perintah)', 'cari <kata>', 'cmdinfo <perintah>'] };
    }

    if (Object.keys(grouped).length === 0) {
      return sock.sendMessage(m.chat, {
        text: `⚠️ Kategori *${filterCat}* tidak ditemukan.\nKetik *${prefix}menu* untuk melihat semua kategori Xenius AI.`
      }, { quoted: m });
    }

    const payload = buildMenuPayload(activeVariant, {
      pushName: m.pushName,
      user,
      grouped,
      prefix,
      totalCmds
    });

    // Hapus properti internal sebelum dikirim ke Baileys
    const cleanPayload = { ...payload };
    delete cleanPayload._xeniusInteractiveSections;

    await sock.sendMessage(m.chat, cleanPayload, { quoted: m });
  }
};
