module.exports = [
  {
    name: 'hd',
    aliases: ['remini', 'upscale', 'jernih'],
    category: 'maker',
    description: 'Tingkatkan resolusi & ketajaman foto menjadi HD',
    async execute({ sock, m, reply }) {
      const chat = m.key.remoteJid;
      const sender = m.key.participant || chat;
      const sessionKey = `${chat}:${sender}`;

      const media = (() => {
        if (m.media) return m.media;
        if (sock?._media) return sock._media;
        const store = global.__xeniusMedia;
        if (!store) return null;
        const entry = store.get(sessionKey) || store.get(chat);
        if (entry && Date.now() - entry.ts < 15000) {
          store.delete(sessionKey);
          store.delete(chat);
          return entry.media;
        }
        return null;
      })();

      if (media?.type !== 'image' || !media.base64) {
        return reply('✨ *HD ENHANCER*\n\nKirim atau reply foto dengan perintah *.hd* untuk memperjelas resolusi gambar.');
      }

      await reply('⏳ Meningkatkan resolusi & ketajaman gambar menjadi HD...');
      try {
        const res = await fetch('http://127.0.0.1:8766/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'hdImage',
            imageBase64: media.base64
          })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.ok || !json.pngBase64) {
          throw new Error(json.error || 'Gagal memproses gambar HD.');
        }

        const hdBuf = Buffer.from(json.pngBase64, 'base64');
        await sock.sendMessage(
          chat,
          { image: hdBuf, caption: '✨ Gambar berhasil ditingkatkan ke *HD*!' },
          { quoted: m }
        );
      } catch (e) {
        await reply(`❌ Gagal memproses HD: ${e.message}`);
      }
    }
  }
];
