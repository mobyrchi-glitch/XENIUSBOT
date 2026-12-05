module.exports = [
  {
    name: 'fakecall',
    aliases: ['fcall', 'panggilanpalsu'],
    category: 'fun',
    description: 'Buat tampilan layar panggilan masuk WhatsApp palsu',
    async execute({ sock, m, text, reply }) {
      const chat = m.key.remoteJid;
      const clean = String(text || '').trim();
      if (!clean) {
        return reply(
          '📞 *FAKE CALL WHATSAPP*\n\n' +
          '• Panggilan suara: *.fakecall Ayang*\n' +
          '• Panggilan video: *.fakecall Ayang | video*'
        );
      }

      const [namePart, modePart] = clean.split('|');
      const callerName = (namePart || 'Unknown').trim();
      const callMode = (modePart || 'voice').trim().toLowerCase();

      try {
        const res = await fetch('http://127.0.0.1:8766/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'makeFakeCall',
            name: callerName,
            mode: callMode
          })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.ok || !json.pngBase64) {
          throw new Error(json.error || 'Gagal membuat Fake Call.');
        }

        const imgBuf = Buffer.from(json.pngBase64, 'base64');
        await sock.sendMessage(
          chat,
          {
            image: imgBuf,
            caption: `📞 Panggilan ${callMode.includes('vid') ? 'Video' : 'Suara'} dari *${callerName}*`
          },
          { quoted: m }
        );
      } catch (e) {
        await reply(`❌ Gagal membuat Fake Call: ${e.message}`);
      }
    }
  }
];
