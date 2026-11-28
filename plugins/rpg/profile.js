const { getUser, saveDB } = require('../../lib/database');
const { buildXeniusAdReply } = require('../../lib/assetLoader');

module.exports = {
  name: 'profile',
  aliases: ['me', 'rpg', 'daily'],
  category: 'rpg',
  description: 'Lihat profil RPG & klaim hadiah harian Xenius',
  async execute({ sock, m, command }) {
    const user = getUser(m.sender);

    if (command === 'daily') {
      const cooldown = 24 * 60 * 60 * 1000;
      const diff = Date.now() - (user.lastDaily || 0);
      if (diff < cooldown) {
        const sisaJam = Math.ceil((cooldown - diff) / (60 * 60 * 1000));
        return sock.sendMessage(m.chat, {
          text: `⏳ Kamu sudah klaim hadiah harian. Coba lagi dalam *${sisaJam} jam*.`
        }, { quoted: m });
      }
      user.coins += 1000;
      user.xp += 250;
      if (user.xp >= user.level * 500) {
        user.level += 1;
      }
      user.lastDaily = Date.now();
      saveDB();

      return sock.sendMessage(m.chat, {
        text: `🎁 *DAILY REWARD XENIUS AI!*\n+1,000 X-Coin & +250 XP berhasil diklaim!\nLevel saat ini: *Lv.${user.level}*`
      }, { quoted: m });
    }

    const card = [
      `⚔️ *XENIUS EXPLORER PROFILE*`,
      `━━━━━━━━━━━━━━━━━━━━━━`,
      `• *Nama*   : ${m.pushName || user.name}`,
      `• *Level*  : ${user.level}`,
      `• *XP*     : ${user.xp} / ${user.level * 500}`,
      `• *X-Coin* : ${user.coins.toLocaleString()}`,
      `• *Energi* : ${user.energy}%`,
      `━━━━━━━━━━━━━━━━━━━━━━`,
      `_Gunakan \`.daily\` untuk klaim bonus harian._`
    ].join('\n');

    await sock.sendMessage(m.chat, {
      text: card,
      contextInfo: {
        externalAdReply: buildXeniusAdReply('XENIUS RPG SYSTEM', `Level ${user.level} Explorer`, false)
      }
    }, { quoted: m });
  }
};
