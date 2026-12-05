function addWebpExif(webpBuffer, packname, author) {
  const json = JSON.stringify({
    'sticker-pack-id': `com.xenius.removebg.${Date.now()}`,
    'sticker-pack-name': packname,
    'sticker-pack-publisher': author,
    'emojis': ['✂️', '✨']
  });
  const jsonBuf = Buffer.from(json, 'utf8');
  const exifHeader = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00
  ]);
  exifHeader.writeUInt32LE(jsonBuf.length, 14);
  const exifPayload = Buffer.concat([exifHeader, jsonBuf]);
  const pad = exifPayload.length % 2 === 1 ? Buffer.from([0x00]) : Buffer.alloc(0);

  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32LE(exifPayload.length, 0);
  const exifChunk = Buffer.concat([Buffer.from('EXIF', 'ascii'), lenBuf, exifPayload, pad]);

  if (
    webpBuffer.slice(0, 4).toString('ascii') !== 'RIFF' ||
    webpBuffer.slice(8, 12).toString('ascii') !== 'WEBP'
  ) {
    return webpBuffer;
  }

  const out = Buffer.from(webpBuffer);
  const firstChunk = out.slice(12, 16).toString('ascii');
  if (firstChunk === 'VP8X' && out.length >= 30) {
    out[20] = out[20] | 0x08;
  }

  const combined = Buffer.concat([out, exifChunk]);
  combined.writeUInt32LE(combined.length - 8, 4);
  return combined;
}

module.exports = [
  {
    name: 'removebg',
    aliases: ['rmbg', 'nobg', 'hapusbg', 'removebackground'],
    category: 'maker',
    description: 'Hapus background gambar otomatis dan kirim sebagai gambar',
    async execute({ sock, m, text, reply }) {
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

      if (media?.tooLarge) {
        return reply('⚠️ Ukuran gambar terlalu besar (maksimal 25 MB).');
      }

      if (media?.type !== 'image' || !media.base64) {
        return reply(
          '✂️ *REMOVE BACKGROUND*\n\n' +
          '• Kirim atau reply foto dengan *.removebg*\n' +
          '• Kirim sebagai file dokumen PNG: *.removebg file*\n' +
          '• Kirim sebagai stiker: *.removebg sticker*'
        );
      }

      const mode = String(text || '').trim().toLowerCase();
      const wantsDoc = /\b(doc|file|hd|png)\b/.test(mode);
      const wantsSticker = /\b(sticker|stiker)\b/.test(mode);
      const useGeneralModel = /\b(umum|real|general|foto)\b/.test(mode);

      await reply('⏳ Menghapus background gambar...');

      try {
        const res = await fetch('http://127.0.0.1:8766/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'removeBg',
            imageBase64: media.base64,
            model: useGeneralModel ? 'isnet-general-use' : 'isnet-anime'
          })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.ok) {
          throw new Error(json.error || 'Gagal memproses gambar.');
        }

        const pngBuf = Buffer.from(json.pngBase64, 'base64');

        if (wantsDoc) {
          await sock.sendMessage(
            chat,
            {
              document: pngBuf,
              mimetype: 'image/png',
              fileName: `nobg_${Date.now()}.png`,
              caption: '✅ Background berhasil dihapus!'
            },
            { quoted: m }
          );
        } else if (wantsSticker) {
          const rawWebp = Buffer.from(json.webpBase64, 'base64');
          const stickerBuf = addWebpExif(rawWebp, 'XENIUS AI', m.pushName || 'RemoveBG');
          await sock.sendMessage(
            chat,
            {
              sticker: stickerBuf,
              packname: 'XENIUS AI',
              author: m.pushName || 'RemoveBG'
            },
            { quoted: m }
          );
        } else {
          // Default: kirim sebagai GAMBAR biasa
          await sock.sendMessage(
            chat,
            {
              image: pngBuf,
              caption: '✅ Background berhasil dihapus!'
            },
            { quoted: m }
          );
        }
      } catch (e) {
        await reply(`❌ Gagal menghapus background: ${e.message}`);
      }
    }
  }
];
