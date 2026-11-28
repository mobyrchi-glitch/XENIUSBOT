const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

module.exports = {
  name: 'sticker',
  aliases: ['s', 'stiker'],
  category: 'tools',
  description: 'Ubah gambar menjadi stiker WebP (kompatibel penuh Termux FFmpeg)',
  async execute({ sock, m }) {
    const quoted = m.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    const imgMsg = m.message?.imageMessage || quoted?.imageMessage;

    if (!imgMsg) {
      return sock.sendMessage(m.chat, {
        text: '🖼️ Kirim atau balas gambar dengan perintah *.sticker* / *.s*'
      }, { quoted: m });
    }

    try {
      const stream = await downloadContentFromMessage(imgMsg, 'image');
      let buffer = Buffer.from([]);
      for await (const chunk of stream) {
        buffer = Buffer.concat([buffer, chunk]);
      }

      const tmpDir = process.env.TMPDIR || '/tmp';
      const tmpIn = path.join(tmpDir, `xenius_in_${Date.now()}.jpg`);
      const tmpOut = path.join(tmpDir, `xenius_out_${Date.now()}.webp`);
      fs.writeFileSync(tmpIn, buffer);

      execSync(`ffmpeg -y -i "${tmpIn}" -vf "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000" -lossless 1 "${tmpOut}"`, {
        stdio: 'ignore'
      });

      const webpBuffer = fs.readFileSync(tmpOut);
      fs.unlinkSync(tmpIn);
      fs.unlinkSync(tmpOut);

      await sock.sendMessage(m.chat, { sticker: webpBuffer }, { quoted: m });
    } catch (err) {
      await sock.sendMessage(m.chat, {
        text: `⚠️ Gagal membuat stiker (pastikan ffmpeg terpasang): ${err.message}`
      }, { quoted: m });
    }
  }
};
