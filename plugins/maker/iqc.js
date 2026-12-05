module.exports = [
  {
    name: 'iqc',
    aliases: ['iphonequote', 'iqchat'],
    category: 'maker',
    description: 'Buat gambar kutipan chat ala WhatsApp iPhone',
    async execute({ sock, m, text, reply }) {
      const chat = m.key.remoteJid;
      const raw = String(text || '').trim();
      const quotedText =
        m.quoted?.text ||
        m.quoted?.caption ||
        m.message?.extendedTextMessage?.contextInfo?.quotedMessage?.conversation ||
        '';

      let senderName = m.pushName || 'User';
      let quoteText = raw;

      if (raw.includes('|')) {
        const [left, ...right] = raw.split('|');
        senderName = left.trim() || senderName;
        quoteText = right.join('|').trim();
      } else if (!raw && quotedText) {
        quoteText = quotedText;
      }

      if (!quoteText) {
        return reply(
          '📱 *IPHONE QUOTED CHAT (IQC)*\n\n' +
          '• *.iqc Halo semuanya*\n' +
          '• *.iqc Arya | Ini contoh chat iPhone*\n' +
          '• Atau reply pesan teman lalu ketik *.iqc*'
        );
      }

      await reply('⏳ Membuat gambar IQC...');
      try {
        const res = await fetch('http://127.0.0.1:8766/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'makeIqc',
            sender: senderName,
            text: quoteText
          })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.ok || !json.pngBase64) {
          throw new Error(json.error || 'Gagal membuat IQC.');
        }

        const imgBuf = Buffer.from(json.pngBase64, 'base64');
        await sock.sendMessage(
          chat,
          { image: imgBuf, caption: '📱 *iPhone Quoted Chat*' },
          { quoted: m }
        );
      } catch (e) {
        await reply(`❌ Gagal membuat IQC: ${e.message}`);
      }
    }
  }
];
