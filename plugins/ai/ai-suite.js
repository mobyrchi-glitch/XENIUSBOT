const axios = require('axios');
const config = require('../../config');
const { settings, db, saveDB } = require('../../lib/database');
const { quotedText } = require('../../lib/factories');

function getApiKey() {
  return settings.apiKeys?.gemini || config.ai?.apiKey || process.env.GEMINI_API_KEY || '';
}

async function askGemini(prompt, sys = '') {
  const key = getApiKey();
  if (!key) {
    throw new Error('API Key Gemini belum diatur. Owner dapat mengatur via `.setapikey gemini <KEY>` atau env `GEMINI_API_KEY`.');
  }
  const model = config.ai?.model || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
  const body = {
    contents: [{ parts: [{ text: sys ? `${sys}\n\n${prompt}` : prompt }] }]
  };
  const res = await axios.post(url, body, { timeout: 30000 });
  const text = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Model AI tidak mengembalikan jawaban.');
  return text.trim();
}

const AI_PROMPTS = [
  ['ringkas', 'Ringkas teks atau artikel secara padat', 'Ringkas teks berikut menjadi 3-5 poin utama dalam bahasa Indonesia yang jelas:'],
  ['tldr', 'Buat ringkasan super singkat 1-2 kalimat', 'Buat ringkasan TL;DR maksimal 2 kalimat dalam bahasa Indonesia untuk teks berikut:'],
  ['parafrase', 'Tulis ulang kalimat dengan gaya baru tanpa mengubah makna', 'Parafrasekan teks berikut dalam bahasa Indonesia yang natural dan rapi:'],
  ['perbaiki', 'Perbaiki ejaan dan tata bahasa (PUEBI/EYD)', 'Perbaiki ejaan, tanda baca, dan tata bahasa Indonesia berikut tanpa mengubah maksudnya:'],
  ['formal', 'Ubah teks menjadi bahasa resmi/formal', 'Ubah teks berikut menjadi bahasa Indonesia formal dan profesional:'],
  ['santai', 'Ubah teks menjadi bahasa santai/akrab', 'Ubah teks berikut menjadi bahasa Indonesia santai dan ramah:'],
  ['translate_en', 'Terjemahkan teks ke Bahasa Inggris', 'Translate the following text into natural, fluent English (output translation only):'],
  ['translate_id', 'Terjemahkan teks ke Bahasa Indonesia', 'Terjemahkan teks berikut ke dalam bahasa Indonesia yang alami (tampilkan terjemahannya saja):'],
  ['translate_jp', 'Terjemahkan teks ke Bahasa Jepang (Kanji + Romaji)', 'Terjemahkan teks berikut ke Bahasa Jepang beserta romaji dan artinya:'],
  ['translate_kr', 'Terjemahkan teks ke Bahasa Korea (Hangul + Romanisasi)', 'Terjemahkan teks berikut ke Bahasa Korea (Hangul + cara baca):'],
  ['translate_ar', 'Terjemahkan teks ke Bahasa Arab', 'Terjemahkan teks berikut ke Bahasa Arab standar beserta harakat dan artinya:'],
  ['translate_jv', 'Terjemahkan teks ke Bahasa Jawa (Ngoko & Krama)', 'Terjemahkan teks berikut ke Bahasa Jawa halus (Krama) dan sehari-hari (Ngoko):'],
  ['translate_su', 'Terjemahkan teks ke Bahasa Sunda', 'Terjemahkan teks berikut ke Bahasa Sunda yang sopan:'],
  ['jelaskan', 'Jelaskan konsep rumit dengan bahasa sederhana', 'Jelaskan topik berikut secara jelas, terstruktur, dan mudah dipahami pemula:'],
  ['eli5', 'Jelaskan seolah-olah kepada anak umur 5 tahun', 'Jelaskan topik berikut dengan analogi super sederhana seolah menjelaskan ke anak kecil:'],
  ['definisi', 'Berikan definisi lengkap dan contoh penggunaan istilah', 'Berikan definisi akurat, asal istilah, dan 2 contoh konkret untuk:'],
  ['perbedaan', 'Bandingkan perbedaan dua hal: .perbedaan A vs B', 'Jelaskan perbedaan utama, kelebihan, kekurangan, dan kapan memakai masing-masing dari:'],
  ['prokontra', 'Analisis kelebihan dan kekurangan suatu topik', 'Buat daftar Pro (kelebihan) dan Kontra (kekurangan) secara objektif untuk:'],
  ['ide', 'Brainstorming 10 ide kreatif dari topik', 'Berikan 10 ide segar, praktis, dan kreatif terkait:'],
  ['idekonten', 'Buat ide konten TikTok/Reels/YouTube', 'Buatkan 7 ide konten video pendek lengkap dengan hook pembuka untuk niche:'],
  ['idebisnis', 'Rancang ide bisnis lengkap dengan target pasar', 'Buatkan 5 konsep ide bisnis potensial lengkap dengan target pasar dan cara monetisasi untuk:'],
  ['idejudul', 'Buat 10 judul menarik (artikel/video/skripsi)', 'Buatkan 10 variasi judul yang menarik dan klik-able untuk topik:'],
  ['captionig', 'Buat caption Instagram estetis + hashtag', 'Buatkan 5 pilihan caption Instagram menarik beserta hashtag relevan untuk:'],
  ['captiontt', 'Buat caption TikTok singkat + hashtag FYP', 'Buatkan 5 caption TikTok singkat yang memancing komentar beserta hashtag untuk:'],
  ['threadx', 'Buat draf utas (thread) X/Twitter 5 bagian', 'Buatkan utas (thread) 5 tweet yang terstruktur dan menarik tentang:'],
  ['artikel', 'Tulis artikel informatif terstruktur', 'Tuliskan artikel informatif lengkap dengan subjudul tentang:'],
  ['esai', 'Susun esai argumentatif terstruktur', 'Tuliskan esai singkat (pendahuluan, argumen, kesimpulan) tentang:'],
  ['pidato', 'Buat naskah pidato/sambutan', 'Buatkan naskah pidato/sambutan yang berkesan untuk acara:'],
  ['emailkerja', 'Tulis email profesional/lamaran kerja', 'Buatkan draf email profesional yang sopan dan efektif untuk keperluan:'],
  ['cvsummary', 'Buat ringkasan profil CV/LinkedIn', 'Buatkan ringkasan profil profesional (About Me) untuk CV/LinkedIn berdasarkan info berikut:'],
  ['coverletter', 'Buat surat lamaran kerja (Cover Letter)', 'Buatkan surat lamaran kerja profesional dalam bahasa Indonesia untuk posisi:'],
  ['interview', 'Simulasi pertanyaan wawancara kerja + contoh jawaban', 'Berikan 5 pertanyaan wawancara kerja tersulit beserta strategi dan contoh jawaban terbaik untuk posisi:'],
  ['proposal', 'Buat kerangka proposal kegiatan/usaha', 'Buatkan kerangka proposal terstruktur (latar belakang, tujuan, metode, anggaran) untuk:'],
  ['skripsi', 'Bantu ide judul & rumusan masalah skripsi', 'Berikan 5 ide judul skripsi/penelitian beserta rumusan masalahnya untuk bidang:'],
  ['makalah', 'Susun kerangka makalah akademik', 'Buatkan kerangka bab dan subbab makalah ilmiah tentang:'],
  ['soal', 'Buat 5 soal latihan pilihan ganda + kunci jawaban', 'Buatkan 5 soal latihan pilihan ganda beserta pembahasan singkat tentang materi:'],
  ['kuisai', 'Buat 5 pertanyaan kuis cepat tentang suatu topik', 'Buatkan 5 pertanyaan kuis menarik beserta jawabannya tentang:'],
  ['rangkumbuku', 'Ringkas inti buku terkenal', 'Berikan ringkasan poin-poin utama dan pelajaran penting dari buku:'],
  ['resensi', 'Buat ulasan/resensi buku atau film', 'Tuliskan resensi singkat (sinopsis tanpa spoiler, kelebihan, kekurangan, rating) untuk:'],
  ['cerpen', 'Tulis cerita pendek fiksi kreatif', 'Tuliskan cerita pendek fiksi yang menarik (sekitar 250 kata) bertema:'],
  ['puisi', 'Ciptakan puisi indah sesuai tema', 'Tuliskan puisi yang menyentuh dan puitis bertema:'],
  ['lirik', 'Tulis lirik lagu (verse + chorus)', 'Buatkan lirik lagu lengkap dengan Verse 1, Chorus, Verse 2, dan Bridge bertema:'],
  ['pantunai', 'Buat 4 pantun kreatif sesuai topik', 'Buatkan 4 pantun 4 baris dengan rima a-b-a-b bertema:'],
  ['roastai', 'Roasting lucu dan cerdas oleh AI', 'Berikan roasting komedi yang cerdas, jenaka, dan tidak kasar terhadap:'],
  ['pujiai', 'Berikan pujian tulus dan kreatif', 'Berikan pujian yang hangat, tulus, dan memotivasi untuk:'],
  ['motivasi_ai', 'Pesan motivasi personal dari AI', 'Berikan nasihat dan motivasi yang realistis dan menyemangati untuk situasi:'],
  ['curhat', 'Teman curhat AI yang empatik', 'Dengarkan curhat berikut dengan empati, validasi perasaannya, dan beri saran lembut yang membangun:'],
  ['debat', 'Berikan argumen kontra untuk melatih debat', 'Berikan argumen tandingan yang logis dan tajam terhadap pernyataan berikut:'],
  ['faktaunik', 'Berikan 5 fakta unik mendalam tentang topik', 'Berikan 5 fakta ilmiah/sejarah yang jarang diketahui tentang:'],
  ['mitosfakta', 'Cek apakah pernyataan termasuk mitos atau fakta', 'Analisis secara ilmiah apakah klaim berikut merupakan MITOS atau FAKTA beserta penjelasannya:'],
  ['resepai', 'Buat resep masakan dari bahan yang ada', 'Buatkan resep masakan lengkap dengan takaran dan langkah memasak menggunakan bahan:'],
  ['mealplan', 'Susun rencana makan sehat harian', 'Buatkan rencana menu makan sehat (sarapan, makan siang, makan malam, camilan) untuk tujuan:'],
  ['workout', 'Buat jadwal latihan olahraga sesuai target', 'Buatkan program latihan olahraga (workout plan) yang aman dan terstruktur untuk:'],
  ['itinerary', 'Susun rencana perjalanan wisata', 'Buatkan itinerary perjalanan wisata hari per hari yang efisien untuk destinasi:'],
  ['kode', 'Tulis kode program sesuai permintaan', 'Tuliskan kode program yang bersih, efisien, dan disertai penjelasan singkat untuk:'],
  ['debug', 'Temukan bug dan perbaiki potongan kode', 'Analisis bug/error pada kode berikut, jelaskan penyebabnya, dan berikan kode perbaikannya:'],
  ['explaincode', 'Jelaskan cara kerja potongan kode baris demi baris', 'Jelaskan alur kerja kode berikut secara jelas untuk programmer:'],
  ['regex', 'Buat pola Regular Expression (Regex) + contoh', 'Buatkan pola Regex beserta penjelasan token dan contoh pengujiannya untuk mencocokkan:'],
  ['sql', 'Buat query SQL sesuai kebutuhan', 'Buatkan query SQL yang optimal dan aman untuk kebutuhan berikut:'],
  ['excel', 'Buat rumus Excel / Google Sheets', 'Berikan rumus Excel/Google Sheets beserta cara pakainya untuk kasus:'],
  ['commitmsg', 'Buat pesan Git commit standar Conventional Commits', 'Buatkan 3 opsi pesan Git commit (Conventional Commits) untuk perubahan berikut:'],
  ['readme', 'Buat template README.md proyek GitHub', 'Buatkan draf file README.md yang profesional untuk proyek:'],
  ['promptimg', 'Buat prompt detail untuk AI Image Generator', 'Buatkan prompt bahasa Inggris yang sangat detail (gaya, pencahayaan, komposisi, kualitas) untuk image generator berdasarkan ide:'],
  ['promptai', 'Optimalkan prompt agar jawaban AI lebih akurat', 'Tulis ulang dan optimalkan prompt berikut agar menghasilkan jawaban AI yang jauh lebih tajam:'],
  ['persona', 'Jawab dengan gaya karakter tertentu: .persona <karakter> | <tanya>', 'Jawab pertanyaan berikut dengan tetap memerankan karakter yang diminta:'],
  ['sinonim', 'Cari sinonim dan antonim kata beserta nuansanya', 'Berikan daftar sinonim, antonim, dan perbedaan nuansa penggunaan dalam kalimat untuk kata:'],
  ['idiom', 'Jelaskan arti idiom/peribahasa', 'Jelaskan makna, asal-usul, dan contoh kalimat dari idiom/peribahasa:'],
  ['suratizin', 'Buat surat izin (sekolah/kuliah/kerja)', 'Buatkan draf surat izin resmi yang sopan untuk keperluan:'],
  ['sop', 'Buat draf Standard Operating Procedure (SOP)', 'Buatkan draf SOP langkah demi langkah yang jelas untuk proses:'],
  ['swot', 'Lakukan analisis SWOT lengkap', 'Buatkan analisis SWOT (Strengths, Weaknesses, Opportunities, Threats) untuk:'],
  ['okr', 'Susun Objective & Key Results (OKR)', 'Buatkan 3 Objective beserta masing-masing 3 Key Results terukur untuk:'],
  ['pitchdeck', 'Buat kerangka presentasi Pitch Deck 10 slide', 'Buatkan poin-poin isi 10 slide Pitch Deck startup untuk ide:'],
  ['namabrand', 'Ciptakan 10 ide nama brand + tagline', 'Buatkan 10 ide nama brand unik beserta tagline singkat untuk usaha:'],
  ['skripiklan', 'Buat naskah iklan pendek 30 detik', 'Buatkan naskah iklan persuasif durasi 30 detik (hook, masalah, solusi, CTA) untuk produk:'],
  ['seo', 'Riset kata kunci SEO & meta description', 'Berikan 10 kata kunci SEO potensial dan contoh meta description untuk topik:']
];

const list = AI_PROMPTS.map(([name, desc, sys]) => ({
  name,
  category: 'ai',
  cooldown: 5,
  description: desc,
  async execute({ sock, m, text, prefix }) {
    const input = text || quotedText(m);
    if (!input) {
      return sock.sendMessage(m.chat, { text: `🤖 *${prefix}${name}*\n${desc}\n\nKirim atau balas pesan dengan *${prefix}${name} <teks>*` }, { quoted: m });
    }
    try {
      const ans = await askGemini(input, sys);
      await sock.sendMessage(m.chat, { text: `⬡ *XENIUS AI — ${name.toUpperCase()}*\n\n${ans}` }, { quoted: m });
    } catch (e) {
      await sock.sendMessage(m.chat, { text: `⚠️ ${e.message}` }, { quoted: m });
    }
  }
}));

// Extra AI utility commands (5)
list.push(
  {
    name: 'aimodel',
    category: 'ai',
    description: 'Lihat atau ganti model Gemini aktif',
    async execute({ sock, m, args, isOwner, prefix }) {
      if (!args[0]) {
        return sock.sendMessage(m.chat, { text: `🧠 *MODEL AI AKTIF*\n• Provider: ${config.ai.provider}\n• Model   : *${config.ai.model}*\n• API Key : ${getApiKey() ? '✅ Terpasang' : '❌ Belum diatur'}` }, { quoted: m });
      }
      if (!isOwner) return sock.sendMessage(m.chat, { text: '⛔ Hanya Owner yang dapat mengganti model AI.' }, { quoted: m });
      config.ai.model = args[0].trim();
      await sock.sendMessage(m.chat, { text: `✅ Model AI diubah ke *${config.ai.model}*` }, { quoted: m });
    }
  },
  {
    name: 'aichat',
    category: 'ai',
    cooldown: 4,
    description: 'Obrolan AI dengan riwayat percakapan (konteks)',
    async execute({ sock, m, text, prefix }) {
      const input = text || quotedText(m);
      if (!input) return sock.sendMessage(m.chat, { text: `💬 Contoh: *${prefix}aichat Halo, ingat namaku Arya*` }, { quoted: m });
      db.aiHistory = db.aiHistory || {};
      const hist = db.aiHistory[m.sender] || [];
      hist.push(`User: ${input}`);
      const ctxPrompt = `Kamu adalah XENIUS AI, asisten cerdas di WhatsApp. Jawab ringkas, jelas, dan membantu.\n\nRiwayat percakapan:\n${hist.slice(-8).join('\n')}\nAssistant:`;
      try {
        const ans = await askGemini(ctxPrompt);
        hist.push(`Assistant: ${ans}`);
        db.aiHistory[m.sender] = hist.slice(-10);
        saveDB();
        await sock.sendMessage(m.chat, { text: ans }, { quoted: m });
      } catch (e) {
        await sock.sendMessage(m.chat, { text: `⚠️ ${e.message}` }, { quoted: m });
      }
    }
  },
  {
    name: 'resetai',
    category: 'ai',
    description: 'Hapus riwayat percakapan .aichat milikmu',
    async execute({ sock, m }) {
      if (db.aiHistory) delete db.aiHistory[m.sender];
      saveDB();
      await sock.sendMessage(m.chat, { text: '🧹 Riwayat percakapan AI kamu telah dibersihkan.' }, { quoted: m });
    }
  },
  {
    name: 'simi',
    category: 'ai',
    cooldown: 3,
    description: 'Obrolan santai & receh ala chatbot',
    async execute({ sock, m, text, prefix }) {
      const input = text || quotedText(m);
      if (!input) return sock.sendMessage(m.chat, { text: `🐥 Contoh: *${prefix}simi lagi ngapain?*` }, { quoted: m });
      if (!getApiKey()) {
        const replies = ['Lagi nungguin kamu chat nih 😜', 'Gabut banget, ayo main game di bot!', 'Hmm pertanyaan sulit, tanya kerang ajaib coba 🐚', 'Aku bot paling keren sejagat WhatsApp 😎', 'Jangan lupa minum air putih ya!'];
        return sock.sendMessage(m.chat, { text: `🐥 ${replies[input.length % replies.length]}` }, { quoted: m });
      }
      try {
        const ans = await askGemini(input, 'Jawab seperti teman chat yang santai, humoris, singkat (1-2 kalimat), bahasa gaul Indonesia yang sopan.');
        await sock.sendMessage(m.chat, { text: `🐥 ${ans}` }, { quoted: m });
      } catch (e) {
        await sock.sendMessage(m.chat, { text: `⚠️ ${e.message}` }, { quoted: m });
      }
    }
  },
  {
    name: 'aistatus',
    category: 'ai',
    description: 'Cek kesiapan layanan AI Xenius',
    async execute({ sock, m }) {
      const hasKey = Boolean(getApiKey());
      await sock.sendMessage(m.chat, { text: `🤖 *STATUS XENIUS AI*\n• Status Key : ${hasKey ? '✅ Aktif' : '⚠️ Belum diatur (.setapikey gemini KEY)'}\n• Model      : ${config.ai.model}\n• Fitur AI   : 81 perintah siap pakai` }, { quoted: m });
    }
  }
);

module.exports = list;
