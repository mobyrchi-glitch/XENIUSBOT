const os = require('os');
const config = require('../../config');
const { getMenuVariant } = require('../../lib/database');
const { buildXeniusAdReply } = require('../../lib/assetLoader');

module.exports = {
  name: 'ping',
  aliases: ['status'],
  category: 'main',
  description: 'Cek latensi dan status telemetri Xenius AI',
  async execute({ sock, m }) {
    const start = Date.now();
    const sent = await sock.sendMessage(m.chat, { text: '⚡ Mengukur telemetri Xenius AI...' }, { quoted: m });
    const latency = Date.now() - start;
    const usedMem = ((os.totalmem() - os.freemem()) / 1024 / 1024).toFixed(1);
    const totalMem = (os.totalmem() / 1024 / 1024).toFixed(1);

    const report = [
      `⬡ *XENIUS AI — SYSTEM TELEMETRY*`,
      `▰▱▰▱▰▱▰▱▰▱▰▱▰▱▰▱`,
      `• *Respon*    : ${latency} ms`,
      `• *Tema Menu* : ${getMenuVariant().toUpperCase()}`,
      `• *Platform*  : ${os.platform()} (${os.arch()})`,
      `• *Memori*    : ${usedMem} MB / ${totalMem} MB`,
      `• *Owner*     : ${config.ownerName}`,
      `▰▱▰▱▰▱▰▱▰▱▰▱▰▱▰▱`
    ].join('\n');

    await sock.sendMessage(m.chat, {
      text: report,
      edit: sent.key,
      contextInfo: {
        externalAdReply: buildXeniusAdReply('XENIUS AI TELEMETRY', `Latency: ${latency} ms`, false)
      }
    });
  }
};
