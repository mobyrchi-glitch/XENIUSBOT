module.exports = [
  {
    name: 'sewabot',
    aliases: ['sewa', 'rentbot', 'hargasewa'],
    category: 'main',
    description: 'Informasi paket harga sewa bot WhatsApp',
    async execute({ m, text, reply }) {
      const arg = String(text || '').trim();
      const paketMap = {
        '1': '1 Minggu — Rp 10.000',
        'minggu': '1 Minggu — Rp 10.000',
        '1minggu': '1 Minggu — Rp 10.000',
        '2': '1 Bulan — Rp 30.000',
        'bulan': '1 Bulan — Rp 30.000',
        '1bulan': '1 Bulan — Rp 30.000',
        '3': 'Permanen — Rp 300.000',
        'permanen': 'Permanen — Rp 300.000'
      };

      const cleanKey = arg.toLowerCase().replace(/^order\s+/i, '').replace(/\s+/g, '');
      if (cleanKey && paketMap[cleanKey]) {
        const senderNum = (m.key.participant || m.key.remoteJid || '').split('@')[0];
        return reply(
          `🧾 *FORMULIR ORDER SEWA BOT*\n` +
          `╭────────────────────────╮\n` +
          `│ 📦 Paket : ${paketMap[cleanKey]}\n` +
          `│ 👤 Pemesan : ${m.pushName || 'User'} (+${senderNum})\n` +
          `╰────────────────────────╯\n\n` +
          `Silakan lakukan pembayaran & kirim bukti transfer ke *Owner Bot (ARYA FIRMANSYAH)* agar bot segera dimasukkan ke grupmu!`
        );
      }

      const menuSewa = [
        '🤖 *DAFTAR HARGA SEWA XENIUS BOT*',
        '╭────────────────────────╮',
        '│ 1️⃣ *1 Minggu*  : *Rp 10.000* (10k)',
        '│ 2️⃣ *1 Bulan*   : *Rp 30.000* (30k)',
        '│ 3️⃣ *Permanen*  : *Rp 300.000* (300k)',
        '╰────────────────────────╯',
        '',
        '✨ *KEUNTUNGAN SEWA BOT:*',
        '• Online 24 Jam & Respon Cepat',
        '• Fitur Group Lengkap (`.promote`, `.demote`, `.antispamgroup`, `.antitoxicgroup`, `.antibuggroup`, `.antikudetagroup`)',
        '• Fitur AI, Maker (`.hd`, `.removebg`, `.iqc`, `.emojimix`, `.audiosticker`), Downloader & RPG',
        '',
        '📌 *Cara Order:*',
        'Ketik *.sewabot 1minggu*, *.sewabot 1bulan*, atau *.sewabot permanen* untuk membuat form pesanan!'
      ].join('\n');

      return reply(menuSewa);
    }
  }
];
