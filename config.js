const path = require('path');

module.exports = {
  // Identitas Utama Xenius AI
  botName: 'XENIUS AI',
  botShortName: 'XENIUS',
  botTagline: 'Cyber Neon Intelligence • v5.0',
  botVersion: '5.0.0',

  // Identitas Pemilik
  ownerName: 'ARYA FIRMANSYAH',
  ownerNumber: ['6285182818193'],

  // Pengaturan Pairing & Koneksi
  pairingNumber: '6285182818193',
  customPairingCode: 'XENIUSIN',
  usePairingCode: true,
  sessionDir: path.join(__dirname, 'session'),

  // Prefix & Perilaku Command
  prefixes: ['.', '!', '/', '#'],
  defaultPrefix: '.',
  autoRead: false,
  autoTyping: true,

  // Pengaturan Tampilan Menu (v1 - v19)
  defaultMenuVariant: 'v1',
  theme: {
    name: 'Cyber Neon Violet',
    primaryHex: '#8B5CF6',
    accentHex: '#06B6D4',
    darkHex: '#090516',
    footer: '© 2026 XENIUS AI • Cyber Neon System by ARYA FIRMANSYAH'
  },

  // KEAMANAN: .eval/.exec memberi akses penuh ke HP/server. Biarkan false kecuali kamu benar-benar paham risikonya.
  enableDangerous: false,

  // Pengaturan AI (Opsional API Key)
  ai: {
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    apiKey: process.env.GEMINI_API_KEY || ''
  }
};
