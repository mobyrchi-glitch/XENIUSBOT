module.exports = [
  {
    name: 'emojimix',
    aliases: ['emix', 'mixemoji'],
    category: 'maker',
    description: 'Gabungkan dua emoji menjadi stiker',
    async execute({ sock, m, text, reply }) {
      const chat = m.key.remoteJid;
      const clean = String(text || '').trim();
      const parts = clean.includes('+')
        ? clean.split('+').map((s) => s.trim()).filter(Boolean)
        : Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(clean.replace(/\s+/g, '')))
            .map((s) => s.segment)
            .filter(Boolean);

      if (parts.length < 2) {
        return reply('🎨 *EMOJI MIX*\n\nContoh penggunaan:\n• *.emojimix 😭+🤣*\n• *.emojimix 🔥 💀*');
      }

      const [e1, e2] = parts;
      await reply(`⏳ Menggabungkan ${e1} + ${e2}...`);
      try {
        const res = await fetch('http://127.0.0.1:8766/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'emojiMix',
            e1,
            e2
          })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.ok || !json.webpBase64) {
          throw new Error(json.error || 'Gagal menggabungkan emoji.');
        }

        const stickerBuf = Buffer.from(json.webpBase64, 'base64');
        await sock.sendMessage(
          chat,
          {
            sticker: stickerBuf,
            packname: 'XENIUS EMOJIMIX',
            author: `${e1} + ${e2}`
          },
          { quoted: m }
        );
      } catch (e) {
        await reply(`❌ Gagal membuat EmojiMix: ${e.message}`);
      }
    }
  }
];
