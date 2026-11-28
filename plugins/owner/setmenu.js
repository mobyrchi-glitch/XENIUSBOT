const { getMenuVariant, setMenuVariant, getUser } = require('../../lib/database');
const { MENU_VARIANTS, buildMenuPayload } = require('../../lib/menuThemes');
const { getXeniusBanner, buildXeniusAdReply } = require('../../lib/assetLoader');

module.exports = {
  name: 'setmenu',
  aliases: ['menuv', 'setview', 'thememenu'],
  category: 'owner',
  ownerOnly: true,
  description: 'Mengubah tampilan menu Xenius AI dari v1 sampai v19',
  async execute({ sock, m, args, prefix, plugins }) {
    const current = getMenuVariant();
    const target = (args[0] || '').toLowerCase().trim();

    if (!target) {
      const listLines = Object.values(MENU_VARIANTS).map(v => {
        const activeMark = v.id === current ? ' ✅ *(AKTIF)*' : '';
        return `◈ *${v.id.toUpperCase()}* — ${v.name}${activeMark}\n   _${v.desc}_`;
      }).join('\n\n');

      const banner = getXeniusBanner();
      const text = [
        `🎨 *PENGATURAN TAMPILAN XENIUS AI (V1 - V19)*`,
        `Varian aktif saat ini: *${current.toUpperCase()}* (${MENU_VARIANTS[current].name})`,
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
        '',
        listLines,
        '',
        `📌 *Cara Ganti:* Ketik \`${prefix}setmenu v1\` sampai \`${prefix}setmenu v19\``
      ].join('\n');

      if (banner) {
        return sock.sendMessage(m.chat, {
          image: banner,
          caption: text
        }, { quoted: m });
      }
      return sock.sendMessage(m.chat, { text }, { quoted: m });
    }

    if (!MENU_VARIANTS[target]) {
      return sock.sendMessage(m.chat, {
        text: `❌ Varian *${target}* tidak valid.\nPilih antara *v1* sampai *v19* (contoh: \`${prefix}setmenu v8\`).`
      }, { quoted: m });
    }

    setMenuVariant(target);
    const chosen = MENU_VARIANTS[target];

    await sock.sendMessage(m.chat, {
      text: [
        `✅ *TAMPILAN MENU XENIUS AI DIPERBARUI!*`,
        `• *Varian Baru* : *${chosen.id.toUpperCase()}* — ${chosen.name}`,
        `• *Deskripsi*   : ${chosen.desc}`,
        `• *Status*      : Tersimpan permanen di database`,
        ``,
        `_Mengirim pratinjau langsung tampilan ${chosen.id.toUpperCase()}..._`
      ].join('\n'),
      contextInfo: {
        externalAdReply: buildXeniusAdReply(
          `XENIUS AI • Tema ${chosen.id.toUpperCase()} Aktif`,
          chosen.name,
          false
        )
      }
    }, { quoted: m });

    // Kirim pratinjau menu baru secara otomatis
    const user = getUser(m.sender);
    const grouped = {};
    let totalCmds = 0;
    for (const plugin of plugins.values()) {
      const cat = (plugin.category || 'umum').toLowerCase();
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(plugin.name);
      totalCmds++;
    }

    const previewPayload = buildMenuPayload(target, {
      pushName: m.pushName,
      user,
      grouped,
      prefix,
      totalCmds
    });
    delete previewPayload._xeniusInteractiveSections;

    await sock.sendMessage(m.chat, previewPayload, { quoted: m });
  }
};
