const config = require('../../config');
const { getXeniusBanner, buildXeniusAdReply } = require('../../lib/assetLoader');

module.exports = {
  name: 'owner',
  aliases: ['creator', 'dev'],
  category: 'owner',
  description: 'Informasi pemilik Xenius AI & kontrol sistem',
  async execute({ sock, m, command, isOwner }) {
    if (command === 'restart') {
      if (!isOwner) {
        return sock.sendMessage(m.chat, { text: '⛔ Perintah khusus Owner Xenius AI.' }, { quoted: m });
      }
      await sock.sendMessage(m.chat, { text: '🔄 Memulai ulang sistem Xenius AI...' }, { quoted: m });
      process.exit(0);
    }

    const banner = getXeniusBanner();
    const caption = [
      `👑 *XENIUS AI — DEVELOPER & OWNER*`,
      `━━━━━━━━━━━━━━━━━━━━━━`,
      `• *Nama*    : ${config.ownerName}`,
      `• *Nomor*   : +${config.ownerNumber[0]}`,
      `• *Sistem*  : ${config.botName} v${config.botVersion}`,
      `• *Tema*    : ${config.theme.name}`,
      `━━━━━━━━━━━━━━━━━━━━━━`
    ].join('\n');

    if (banner) {
      return sock.sendMessage(m.chat, {
        image: banner,
        caption,
        contextInfo: {
          externalAdReply: buildXeniusAdReply(config.ownerName, 'Owner of XENIUS AI', false)
        }
      }, { quoted: m });
    }

    await sock.sendMessage(m.chat, { text: caption }, { quoted: m });
  }
};
