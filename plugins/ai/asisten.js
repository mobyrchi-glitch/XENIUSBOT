const { reply, askAI, textOrQuoted } = require('../../lib/util');

const mk = (name, aliases, desc, example, build) => ({
  name, aliases, category: 'ai', description: desc,
  async execute({ sock, m, text, prefix }) {
    const t = textOrQuoted(m, text);
    if (!t) return reply(sock, m, `Contoh: *${prefix}${name} ${example}*`);
    try { reply(sock, m, `⬡ *XENIUS AI • ${name.toUpperCase()}*\n\n${await askAI(build(t))}`); }
    catch (e) { reply(sock, m, `⚠️ ${e.message}`); }
  }
});

module.exports = [
  mk('translate', ['tr', 'terjemah'], 'Terjemahkan teks (default ke Indonesia)', 'en Selamat pagi', t => {
    const m = t.match(/^([a-z]{2})\s+([\s\S]+)/i);
    return m ? `Terjemahkan ke bahasa dengan kode "${m[1]}". Hanya berikan hasil terjemahan:\n${m[2]}` : `Terjemahkan ke bahasa Indonesia. Hanya berikan hasil terjemahan:\n${t}`;
  }),
  mk('summarize', ['ringkas'], 'Ringkas teks panjang', '<teks atau balas pesan>', t => `Ringkas teks berikut dalam bahasa Indonesia, maksimal 5 poin singkat:\n${t}`),
  mk('grammar', ['koreksi'], 'Koreksi tata bahasa / ejaan', 'saya pergi ke pasar kemaren', t => `Koreksi ejaan dan tata bahasa teks berikut. Tampilkan versi benar lalu penjelasan singkat perubahannya:\n${t}`),
  mk('code', ['coding'], 'Bantu menulis kode', 'fungsi JavaScript untuk membalik string', t => `Tulis kode untuk permintaan berikut beserta penjelasan singkat dalam bahasa Indonesia:\n${t}`)
];
