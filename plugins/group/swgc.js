const COLOR_KEYS = new Set([
  'hijau', 'green', 'biru', 'blue', 'merah', 'red',
  'ungu', 'purple', 'hitam', 'black', 'emas', 'gold', 'pink'
]);

function isColorToken(token) {
  const clean = String(token || '').trim().toLowerCase();
  if (!clean) return false;
  if (COLOR_KEYS.has(clean)) return true;
  return /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(clean);
}

module.exports = [
  {
    name: 'swgc',
    aliases: ['upswgc', 'statusgc', 'groupstatus', 'swgrup'],
    category: 'group',
    description: 'Upload Status WhatsApp (teks, foto, video, stiker, atau VN) ke grup',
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
        return reply('⚠️ Ukuran media terlalu besar (maksimal 25 MB).');
      }

      const quotedText =
        m.quoted?.text ||
        m.quoted?.caption ||
        m.message?.extendedTextMessage?.contextInfo?.quotedMessage?.conversation ||
        '';

      let targetGroup = chat.endsWith('@g.us') ? chat : '';
      let bgColor = '';
      let captionOrText = String(text || '').trim();

      // Dukung format: .swgc 120363xxxx@g.us | teks/caption
      if (captionOrText.includes('|')) {
        const parts = captionOrText.split('|');
        const first = parts[0].trim();
        if (first.endsWith('@g.us')) {
          targetGroup = first;
          parts.shift();
          captionOrText = parts.join('|').trim();
        }
      }

      // Dukung pilihan warna latar: .swgc biru | teks atau .swgc #1565c0 | teks
      if (captionOrText.includes('|')) {
        const [maybeColor, ...rest] = captionOrText.split('|');
        if (isColorToken(maybeColor)) {
          bgColor = maybeColor.trim();
          captionOrText = rest.join('|').trim();
        }
      }

      if (!targetGroup) {
        return reply(
          '📢 *STATUS WHATSAPP GROUP (SWGC)*\n\n' +
          'Gunakan di dalam grup (atau sertakan ID grup):\n' +
          '• *Status Teks:* `.swgc Halo semuanya!`\n' +
          '• *Status Teks Berwarna:* `.swgc biru | Info penting!`\n' +
          '• *Status Foto/Video:* Kirim atau reply foto/video dengan `.swgc` atau `.swgc captionnya`\n' +
          '• *Status VN/Audio:* Reply VN/audio dengan `.swgc`\n' +
          '• *Dari Chat Pribadi:* `.swgc 120363xxxx@g.us | Halo grup`'
        );
      }

      const hasSupportedMedia =
        media &&
        media.base64 &&
        ['image', 'video', 'audio', 'sticker'].includes(media.type);

      if (!hasSupportedMedia && !captionOrText && quotedText) {
        captionOrText = String(quotedText).trim();
      }

      if (!hasSupportedMedia && !captionOrText) {
        return reply(
          '⚠️ Masukkan teks atau kirim/reply foto, video, stiker, atau VN bersama perintah *.swgc*.'
        );
      }

      const mediaType = hasSupportedMedia ? media.type : 'text';
      await reply(`⏳ Mengunggah SWGC (${mediaType.toUpperCase()}) ke grup...`);

      try {
        const res = await fetch('http://127.0.0.1:8766/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sendGroupStatus',
            groupJid: targetGroup,
            mediaType,
            text: captionOrText,
            mediaBase64: hasSupportedMedia ? media.base64 : '',
            bgColor
          })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.ok) {
          throw new Error(json.error || `HTTP ${res.status}: ${JSON.stringify(json)}` || 'Pastikan bot tergabung di grup dan memiliki izin kirim status grup.');
        }

        await reply('✅ Berhasil mengunggah *Status WhatsApp Group (SWGC)*!');
      } catch (e) {
        await reply(`❌ Gagal upload SWGC: ${e.message}`);
      }
    }
  }
];
