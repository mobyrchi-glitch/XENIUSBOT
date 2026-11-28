const { pick, reply, getTarget, tag } = require('../../lib/util');

const TRUTH = ['Siapa orang yang diam-diam kamu suka?', 'Apa kebohongan terbesar yang pernah kamu ucapkan?', 'Apa hal paling memalukan yang pernah terjadi padamu?', 'Pernah menyontek? Ceritakan!', 'Apa kebiasaan anehmu yang tidak ada yang tahu?', 'Siapa teman yang paling sering kamu bicarakan di belakang?'];
const DARE = ['Kirim voice note menyanyikan lagu anak-anak.', 'Ganti foto profil jadi meme selama 1 jam.', 'Chat gebetan "halo" tanpa konteks.', 'Tirukan suara hewan di voice note.', 'Kirim selfie dengan ekspresi paling jelek.', 'Tulis pantun cinta untuk anggota grup.'];
const GOMBAL = ['Kamu tahu bedanya kamu sama kopi? Kopi bikin melek, kamu bikin aku susah merem.', 'Kalau kamu jadi Wi-Fi, aku rela jadi paket data biar selalu terhubung.', 'Kamu itu kayak baterai 1%, bikin aku selalu butuh kamu.', 'Aku bukan fotografer, tapi aku bisa membayangkan kita berdua dalam satu frame.', 'Capek ya? Soalnya dari tadi muter-muter terus di pikiranku.'];
const PANTUN = ['Buah mangga dimakan malam,\nSambil duduk di atas batu.\nJangan lupa tidur nyenyak malam,\nBesok pagi semangat selalu.', 'Pergi ke pasar membeli ketupat,\nJangan lupa beli sayuran.\nKalau kamu belajar dengan giat,\nPasti sukses di masa depan.', 'Burung camar terbang di laut,\nHinggap sebentar di pucuk cemara.\nJangan sampai hatimu kusut,\nHidup indah bila bersyukur selalu.'];
const JOKE = ['Kenapa programmer suka gelap? Karena light attracts bugs.', 'Ikan apa yang bisa nyanyi? Ikan paus... eh, pause.', 'Kenapa komputer kedinginan? Karena Windows-nya kebuka.', 'Apa bedanya kamu sama sandal jepit? Sandal jepit selalu setia, kamu suka ilang.'];
const FAKTA = ['Madu tidak pernah basi. Madu berumur ribuan tahun di makam Mesir kuno masih layak dimakan.', 'Gurita punya tiga jantung dan darahnya berwarna biru.', 'Indonesia memiliki lebih dari 17.000 pulau.', 'Pisang secara botani termasuk buah beri, sedangkan stroberi bukan.', 'Cahaya Matahari butuh sekitar 8 menit untuk sampai ke Bumi.'];
const KERANG = ['Ya.', 'Tidak.', 'Mungkin.', 'Coba tanya lagi nanti.', 'Tentu saja!', 'Tidak mungkin.', 'Bisa jadi.', 'Sepertinya iya.', 'Aku ragu.'];

const single = (name, aliases, desc, bank, title) => ({
  name, aliases, category: 'fun', description: desc,
  async execute({ sock, m }) { reply(sock, m, `${title}\n\n${pick(bank)}`); }
});

module.exports = [
  single('truth', ['jujur'], 'Pertanyaan truth untuk game', TRUTH, '🫢 *TRUTH*'),
  single('dare', ['tantangan'], 'Tantangan dare untuk game', DARE, '😈 *DARE*'),
  single('gombal', [], 'Kata gombal acak', GOMBAL, '💘 *GOMBAL*'),
  single('pantun', [], 'Pantun acak', PANTUN, '📜 *PANTUN*'),
  single('joke', ['lelucon', 'receh'], 'Jokes receh acak', JOKE, '😂 *JOKE*'),
  single('fakta', ['faktaunik'], 'Fakta unik acak', FAKTA, '💡 *FAKTA UNIK*'),
  {
    name: 'kerangajaib', aliases: ['kerang'], category: 'fun', description: 'Tanya kerang ajaib',
    async execute({ sock, m, text, prefix }) {
      if (!text) return reply(sock, m, `Contoh: *${prefix}kerangajaib apakah aku akan kaya?*`);
      reply(sock, m, `🐚 *Kerang Ajaib*\nTanya: ${text}\nJawab: *${pick(KERANG)}*`);
    }
  },
  {
    name: 'apakah', category: 'fun', description: 'Jawaban ya/tidak untuk pertanyaan apakah...',
    async execute({ sock, m, text, prefix }) {
      if (!text) return reply(sock, m, `Contoh: *${prefix}apakah dia suka aku?*`);
      reply(sock, m, `❓ Apakah ${text}\n🔮 Jawaban: *${pick(['Ya', 'Tidak', 'Mungkin', 'Pasti', 'Tidak mungkin', 'Bisa jadi'])}*`);
    }
  }
];
