const axios = require('axios');
const config = require('../../config');
const { buildXeniusAdReply } = require('../../lib/assetLoader');

module.exports = {
  name: 'ai',
  aliases: ['xenius', 'ask', 'chat'],
  category: 'ai',
  description: 'Asisten cerdas Xenius AI',
  async execute({ sock, m, text, prefix }) {
    if (!text) {
      return sock.sendMessage(m.chat, {
        text: `🤖 *XENIUS AI ASSISTANT*\nContoh: \`${prefix}ai Jelaskan cara kerja komputer kuantum\``
      }, { quoted: m });
    }

    if (!config.ai.apiKey) {
      return sock.sendMessage(m.chat, {
        text: [
          `🤖 *XENIUS AI CORE*`,
          `Pertanyaanmu: _"${text}"_`,
          ``,
          `ℹ️ API Key AI belum diatur di \`config.js\` atau environment \`GEMINI_API_KEY\`.`,
          `Isi \`GEMINI_API_KEY\` untuk mengaktifkan jawaban AI langsung.`
        ].join('\n'),
        contextInfo: {
          externalAdReply: buildXeniusAdReply('XENIUS AI NEURAL ENGINE', 'Cyber Neon Intelligence', false)
        }
      }, { quoted: m });
    }

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${config.ai.model}:generateContent?key=${config.ai.apiKey}`;
      const res = await axios.post(url, {
        contents: [{ parts: [{ text }] }]
      }, { timeout: 25000 });

      const reply = res.data?.candidates?.[0]?.content?.parts?.[0]?.text || 'Tidak ada respons dari model AI.';
      await sock.sendMessage(m.chat, {
        text: `⬡ *XENIUS AI*\n\n${reply}`,
        contextInfo: {
          externalAdReply: buildXeniusAdReply('XENIUS AI RESPONSE', config.ai.model, false)
        }
      }, { quoted: m });
    } catch (err) {
      await sock.sendMessage(m.chat, {
        text: `⚠️ Gagal menghubungi layanan AI: ${err.message}`
      }, { quoted: m });
    }
  }
};
