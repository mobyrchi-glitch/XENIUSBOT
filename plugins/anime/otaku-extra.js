const { cmd } = require('../../lib/factories');
const { getUser, saveDB } = require('../../lib/database');
const { pick, rand, hash, todayKey, tag, getTarget, fmt } = require('../../lib/utils');

const O = (name, usage, fn, o = {}) => cmd('anime', name, usage, fn, o);
const bar = p => '▰'.repeat(Math.round(p / 10)) + '▱'.repeat(10 - Math.round(p / 10));

// =========================================================================
// 1. MINI-GAME INTERAKTIF OTAKU (Hook before() agar bisa dijawab tanpa prefix)
// =========================================================================
const activeAnimeGames = new Map(); // chat -> { type, answer, aliases, reward, xp, timer }

const SOAL_TEBAK_ANIME = [
  { q: 'Seorang remaja memakan jari iblis terkutuk tingkat spesial dan masuk ke sekolah penyihir Jujutsu.', a: 'jujutsu kaisen', al: ['jjk'] },
  { q: 'Seorang bocah tanpa kekuatan (Quirk) mewarisi kekuatan pahlawan nomor satu All Might.', a: 'my hero academia', al: ['boku no hero academia', 'mha', 'bnha'] },
  { q: 'Dua bersaudara kehilangan bagian tubuh mereka setelah gagal melakukan transmutasi manusia demi menghidupkan ibu mereka.', a: 'fullmetal alchemist', al: ['fma', 'fullmetal alchemist brotherhood', 'fmab'] },
  { q: 'Seorang pemuda menemukan buku hitam yang dapat membunuh siapa saja jika namanya ditulis di dalamnya.', a: 'death note', al: [] },
  { q: 'Umat manusia hidup di balik tiga tembok raksasa untuk melindungi diri dari raksasa pemakan manusia.', a: 'attack on titan', al: ['shingeki no kyojin', 'aot', 'snk'] },
  { q: 'Seorang anak laki-laki menjadi pembasmi iblis setelah keluarganya dibantai dan adiknya berubah menjadi iblis.', a: 'demon slayer', al: ['kimetsu no yaiba', 'kny'] },
  { q: 'Penyihir elf berusia lebih dari seribu tahun melakukan perjalanan untuk memahami hati manusia setelah mengalahkan Raja Iblis.', a: 'sousou no frieren', al: ['frieren', 'frieren beyond journeys end'] },
  { q: 'Seorang pria kantoran meninggal ditusuk dan bereinkarnasi di dunia fantasi sebagai slime biru yang kuat.', a: 'tensei shitara slime datta ken', al: ['tensura', 'that time i got reincarnated as a slime'] },
  { q: 'Seorang mata-mata, pembunuh bayaran, dan anak kecil pembaca pikiran membentuk keluarga palsu demi misi perdamaian.', a: 'spy x family', al: ['spy family'] },
  { q: 'Pemuda miskin yang menyatu dengan iblis gergaji mesin peliharaannya untuk melunasi utang dan memburu iblis.', a: 'chainsaw man', al: ['csm'] },
  { q: 'Ilmuwan eksentrik menemukan cara mengirim pesan ke masa lalu menggunakan microwave yang dimodifikasi.', a: 'steins gate', al: ['steins;gate'] },
  { q: 'Bajak laut bertopi jerami berlayar mengarungi Grand Line untuk menemukan harta karun legendaris.', a: 'one piece', al: ['op'] },
  { q: 'Bocah yatim piatu yang disegel rubah berekor sembilan di dalam tubuhnya bercita-cita menjadi Hokage.', a: 'naruto', al: ['naruto shippuden'] },
  { q: 'Gadis introvert yang sangat pemalu belajar bermain gitar listrik dan bergabung dengan Kessoku Band.', a: 'bocchi the rock', al: ['bocchi the rock!'] },
  { q: 'Seorang karyawan berusia 37 tahun yang selalu kembali ke masa lalu setiap kali tewas dibunuh secara misterius.', a: 'tokyo revengers', al: ['tokrev'] }
];

const SOAL_TEBAK_CHARA = [
  { q: 'Penyihir terkuat berambut putih dengan penutup mata hitam dan teknik Limitless serta Six Eyes.', a: 'satoru gojo', al: ['gojo', 'gojo satoru'] },
  { q: 'Kapten Bajak Laut Topi Jerami yang memakan buah iblis Gomu Gomu no Mi / Hito Hito no Mi Model Nika.', a: 'monkey d luffy', al: ['luffy', 'monkey d. luffy'] },
  { q: 'Prajurit terpendek namun terkuat di Survey Corps dengan gaya bertarung pedang berputar.', a: 'levi ackerman', al: ['levi'] },
  { q: 'Pahlawan botak berjubah kuning yang mampu mengalahkan semua musuhnya hanya dengan satu pukulan.', a: 'saitama', al: [] },
  { q: 'Ninja peniru dari Konoha yang selalu memakai masker dan membaca buku Icha Icha Paradise.', a: 'kakashi hatake', al: ['kakashi'] },
  { q: 'Pendekar pedang berambut hijau yang memakai gaya tiga pedang (Santoryu) dan sering tersesat.', a: 'roronoa zoro', al: ['zoro'] },
  { q: 'Pembasmi iblis beranting hanafuda dengan indra penciuman sangat tajam dan hati yang lembut.', a: 'tanjiro kamado', al: ['tanjiro'] },
  { q: 'Penyihir elf berambut putih kepang dua yang hobi mengoleksi sihir aneh dan sering tertidur di peti mimic.', a: 'frieren', al: [] },
  { q: 'Siswa SMA jenius yang menggunakan nama samaran Kira untuk menghukum para penjahat.', a: 'light yagami', al: ['light', 'kira'] },
  { q: 'Alkemis Negara berambut pirang dengan tangan dan kaki automail yang benci dipanggil pendek.', a: 'edward elric', al: ['edward', 'ed'] },
  { q: 'Putri keluarga mata-mata/pembunuh yang menyukai kacang dan memiliki kemampuan telepati.', a: 'anya forger', al: ['anya'] },
  { q: 'Samurai berambut perak bergelombang yang suka makanan manis dan memimpin Yorozuya.', a: 'gintoki sakata', al: ['gintoki', 'gin'] }
];

const SOAL_TEBAK_JUTSU = [
  { q: 'Teknik bola energi chakra berputar yang diciptakan oleh Hokage Keempat, Minato Namikaze.', a: 'rasengan', al: [] },
  { q: 'Jurus petir berkecepatan tinggi milik Kakashi Hatake dan Sasuke Uchiha.', a: 'chidori', al: ['raikiri'] },
  { q: 'Teknik kombinasi tarik dan tolak Limitless milik Satoru Gojo yang menghasilkan bola ungu penghancur.', a: 'hollow purple', al: ['murasaki', 'kyoshiki murasaki'] },
  { q: 'Domain Expansion milik Ryomen Sukuna yang menebas segala sesuatu di dalam radiusnya tanpa penghalang.', a: 'malevolent shrine', al: ['fukuma mizushi'] },
  { q: 'Teknik pernapasan api legendaris yang pertama kali digunakan oleh Yoriichi Tsugikuni.', a: 'sun breathing', al: ['hinokami kagura', 'pernapasan matahari'] },
  { q: 'Serangan tebasan udara jarak jauh milik Ichigo Kurosaki dari pedang Zangetsu.', a: 'getsuga tenshou', al: ['getsuga tensho'] },
  { q: 'Gelombang energi biru legendaris yang diajarkan oleh Master Roshi kepada Son Goku.', a: 'kamehameha', al: [] },
  { q: 'Pedang cahaya tak terlihat yang dipanggil Saber (Artoria Pendragon) sebagai Noble Phantasm terkuatnya.', a: 'excalibur', al: [] },
  { q: 'Kemampuan mata klan Uchiha yang membangkitkan api hitam abadi yang tak bisa padam.', a: 'amaterasu', al: [] },
  { q: 'Gaya berpedang tiga bilah andalan Roronoa Zoro.', a: 'santoryu', al: ['three sword style'] }
];

const SOAL_TEBAK_OP = [
  { q: '🎵 "Oshiete yo, oshiete yo, sono shikumi wo..."', a: 'tokyo ghoul', al: ['unravel'] },
  { q: '🎵 "Seid ihr das Essen? Nein, wir sind der Jäger!"', a: 'attack on titan', al: ['shingeki no kyojin', 'guren no yumiya', 'aot'] },
  { q: '🎵 "Zankoku na tenshi no you ni, shounen yo shinwa ni nare..."', a: 'neon genesis evangelion', al: ['evangelion', 'zankoku na tenshi no thesis'] },
  { q: '🎵 "Tsuyoku nareru riyuu wo shitta, boku wo tsurete susume..."', a: 'demon slayer', al: ['kimetsu no yaiba', 'gurenge'] },
  { q: '🎵 "You are my special..."', a: 'jujutsu kaisen', al: ['jjk', 'specialz'] },
  { q: '🎵 "Cha-La Head-Cha-La, nani ga okite mo kibun wa heno-heno kappa..."', a: 'dragon ball z', al: ['dragon ball', 'dbz'] },
  { q: '🎵 "We are! We are on the cruise! We are!"', a: 'one piece', al: ['we are'] },
  { q: '🎵 "Habataitara modoranai to itte, mezashita no wa aoi aoi ano sora..."', a: 'naruto shippuden', al: ['naruto', 'blue bird'] }
];

const SOAL_KUIS_WIBU = [
  { q: 'Apa nama studio animasi yang memproduksi anime Demon Slayer (Kimetsu no Yaiba)?', a: 'ufotable', al: [] },
  { q: 'Siapa nama mangaka pencipta seri One Piece?', a: 'eiichiro oda', al: ['oda', 'oda eiichiro'] },
  { q: 'Apa julukan untuk penggemar berat anime dan manga dalam bahasa Jepang?', a: 'otaku', al: [] },
  { q: 'Siapa nama komposer musik terkenal di balik film Your Name (Kimi no Na wa) dan Suzume?', a: 'radwimps', al: [] },
  { q: 'Apa nama desa kelahiran Naruto Uzumaki?', a: 'konohagakure', al: ['konoha'] },
  { q: 'Apa nama guild sihir tempat Natsu Dragneel dan Lucy Heartfilia bergabung?', a: 'fairy tail', al: [] },
  { q: 'Berapa jumlah Dragon Ball yang harus dikumpulkan untuk memanggil Shenron?', a: '7', al: ['tujuh'] },
  { q: 'Apa nama studio pendiri film Spirited Away dan My Neighbor Totoro?', a: 'studio ghibli', al: ['ghibli'] },
  { q: 'Siapa nama kreator sekaligus sutradara film Kimi no Na wa dan Weathering With You?', a: 'makoto shinkai', al: ['shinkai'] },
  { q: 'Apa istilah untuk episode anime yang ceritanya tidak ada di dalam manga aslinya?', a: 'filler', al: [] }
];

function startAnimeGame(sock, m, type, title, item, reward = 250, xp = 80) {
  if (activeAnimeGames.has(m.chat)) {
    const cur = activeAnimeGames.get(m.chat);
    return sock.sendMessage(m.chat, {
      text: `⏳ Masih ada sesi *${cur.title}* yang belum terjawab di chat ini!\nKetik jawabannya langsung atau ketik *.nyerahwibu* untuk menyerah.`
    }, { quoted: m });
  }
  const timer = setTimeout(() => {
    if (activeAnimeGames.has(m.chat)) {
      activeAnimeGames.delete(m.chat);
      sock.sendMessage(m.chat, { text: `⏰ *WAKTU HABIS!*\nJawaban *${title}* yang benar adalah: *${item.a.toUpperCase()}*` }).catch(() => {});
    }
  }, 60000);

  activeAnimeGames.set(m.chat, {
    type,
    title,
    answer: item.a.toLowerCase(),
    aliases: (item.al || []).map(x => x.toLowerCase()),
    reward,
    xp,
    timer
  });

  return sock.sendMessage(m.chat, {
    text: [
      `🎌 *${title.toUpperCase()}*`,
      `━━━━━━━━━━━━━━━━━━━━━━`,
      `❓ ${item.q}`,
      `━━━━━━━━━━━━━━━━━━━━━━`,
      `⏱️ Waktu: *60 detik* | Hadiah: *+${reward} X-Coin & +${xp} XP*`,
      `_Langsung ketik jawabanmu di chat (tanpa titik/prefix)!_`
    ].join('\n')
  }, { quoted: m });
}

async function beforeAnimeGame({ sock, m, body }) {
  if (!body || !activeAnimeGames.has(m.chat)) return false;
  if (/^[.!/#]/.test(body.trim())) return false; // abaikan jika user mengetik perintah lain
  const game = activeAnimeGames.get(m.chat);
  const guess = body.trim().toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ');
  const accepted = [game.answer, ...game.aliases].map(x => x.replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' '));

  if (accepted.includes(guess)) {
    clearTimeout(game.timer);
    activeAnimeGames.delete(m.chat);
    const u = getUser(m.sender);
    u.coins = (u.coins || 0) + game.reward;
    u.xp = (u.xp || 0) + game.xp;
    u.wins = (u.wins || 0) + 1;
    u.animeWins = (u.animeWins || 0) + 1;
    if (u.xp >= u.level * 500) u.level += 1;
    saveDB();
    await sock.sendMessage(m.chat, {
      text: `🎉 *JAWABAN BENAR!*\nSelamat ${tag(m.sender)}!\n• Jawaban : *${game.answer.toUpperCase()}*\n• Hadiah  : *+${game.reward} X-Coin* & *+${game.xp} XP*\n• Kemenangan Kuis Anime: *${u.animeWins}x*`,
      mentions: [m.sender]
    }, { quoted: m });
    return true;
  }
  return false;
}

// =========================================================================
// 2. POOL GACHA KARAKTER WAIFU & HUSBANDO
// =========================================================================
const GACHA_POOL = [
  { name: 'Satoru Gojo', anime: 'Jujutsu Kaisen', gender: 'husbando', rarity: 'MYTHIC', power: 9900 },
  { name: 'Frieren', anime: 'Sousou no Frieren', gender: 'waifu', rarity: 'MYTHIC', power: 9800 },
  { name: 'Sung Jin-Woo', anime: 'Solo Leveling', gender: 'husbando', rarity: 'MYTHIC', power: 9850 },
  { name: 'Rem', anime: 'Re:Zero', gender: 'waifu', rarity: 'LEGENDARY', power: 8600 },
  { name: 'Levi Ackerman', anime: 'Attack on Titan', gender: 'husbando', rarity: 'LEGENDARY', power: 8900 },
  { name: 'Violet Evergarden', anime: 'Violet Evergarden', gender: 'waifu', rarity: 'LEGENDARY', power: 8400 },
  { name: 'Roronoa Zoro', anime: 'One Piece', gender: 'husbando', rarity: 'LEGENDARY', power: 9100 },
  { name: 'Makima', anime: 'Chainsaw Man', gender: 'waifu', rarity: 'LEGENDARY', power: 9000 },
  { name: 'Itachi Uchiha', anime: 'Naruto Shippuden', gender: 'husbando', rarity: 'LEGENDARY', power: 9200 },
  { name: 'Zero Two', anime: 'Darling in the FranXX', gender: 'waifu', rarity: 'EPIC', power: 7700 },
  { name: 'Kurumi Tokisaki', anime: 'Date A Live', gender: 'waifu', rarity: 'EPIC', power: 7900 },
  { name: 'Killua Zoldyck', anime: 'Hunter x Hunter', gender: 'husbando', rarity: 'EPIC', power: 7800 },
  { name: 'Megumin', anime: 'KonoSuba', gender: 'waifu', rarity: 'EPIC', power: 7500 },
  { name: 'Gintoki Sakata', anime: 'Gintama', gender: 'husbando', rarity: 'EPIC', power: 7600 },
  { name: 'Shinobu Kocho', anime: 'Demon Slayer', gender: 'waifu', rarity: 'EPIC', power: 7650 },
  { name: 'Yor Forger', anime: 'Spy x Family', gender: 'waifu', rarity: 'EPIC', power: 7850 },
  { name: 'Hitori Gotoh (Bocchi)', anime: 'Bocchi the Rock!', gender: 'waifu', rarity: 'RARE', power: 6200 },
  { name: 'Kazuma Satou', anime: 'KonoSuba', gender: 'husbando', rarity: 'RARE', power: 5800 },
  { name: 'Chika Fujiwara', anime: 'Kaguya-sama: Love is War', gender: 'waifu', rarity: 'RARE', power: 6100 },
  { name: 'Zenitsu Agatsuma', anime: 'Demon Slayer', gender: 'husbando', rarity: 'RARE', power: 6400 },
  { name: 'Marin Kitagawa', anime: 'My Dress-Up Darling', gender: 'waifu', rarity: 'RARE', power: 6300 },
  { name: 'Denji', anime: 'Chainsaw Man', gender: 'husbando', rarity: 'RARE', power: 6700 },
  { name: 'Aqua', anime: 'KonoSuba', gender: 'waifu', rarity: 'COMMON', power: 4100 },
  { name: 'Mumen Rider', anime: 'One Punch Man', gender: 'husbando', rarity: 'COMMON', power: 4500 },
  { name: 'Yamcha', anime: 'Dragon Ball Z', gender: 'husbando', rarity: 'COMMON', power: 3900 },
  { name: 'Sakura Haruno', anime: 'Naruto', gender: 'waifu', rarity: 'COMMON', power: 5200 }
];
const lastRolled = new Map(); // sender -> char obj

// =========================================================================
// 3. DATA KAMUS ISTILAH WIBU & BUDAYA JEPANG
// =========================================================================
const KAMUS_WIBU = {
  tsundere: 'Karakter yang bersikap dingin, galak, atau malu-malu di luar, tetapi sebenarnya sangat peduli dan perhatian di dalam.',
  yandere: 'Karakter yang tampak lembut dan penuh kasih sayang, namun bisa menjadi sangat obsesif dan ekstrem demi orang yang dicintainya.',
  kuudere: 'Karakter yang terlihat tenang, datar, dan minim ekspresi, tetapi perlahan menunjukkan sisi hangat kepada orang terdekat.',
  dandere: 'Karakter yang sangat pemalu dan pendiam, tetapi menjadi ceria dan banyak bicara ketika bersama orang yang dipercaya.',
  isekai: 'Genre anime/manga di mana tokoh utama berpindah atau bereinkarnasi ke dunia lain (biasanya dunia fantasi sihir).',
  mangaka: 'Sebutan untuk pengarang dan ilustrator komik Jepang (manga).',
  seiyuu: 'Pengisi suara (voice actor) profesional untuk karakter anime, game, dan drama CD di Jepang.',
  sakuga: 'Momen animasi dalam anime dengan kualitas gambar dan gerakan yang sangat halus dan memukau.',
  filler: 'Episode tambahan dalam adaptasi anime yang ceritanya tidak berasal dari manga aslinya.',
  canon: 'Alur cerita atau kejadian resmi yang sesuai dengan karya asli penulis.',
  nakama: 'Rekan, sahabat dekat, atau kawan seperjuangan yang ikatannya seperti keluarga.',
  senpai: 'Senior atau kakak tingkat di sekolah, kampus, maupun tempat kerja.',
  kouhai: 'Junior atau adik tingkat yang lebih muda pengalamannya dibanding senpai.',
  chuunibyou: 'Sindrom kelas 2 SMP; perilaku berkhayal seolah memiliki kekuatan supranatural rahasia.',
  hikikomori: 'Fenomena menarik diri secara ekstrem dari kehidupan sosial dan mengurung diri di kamar dalam waktu lama.',
  moe: 'Perasaan gemas, hangat, dan ingin melindungi terhadap karakter anime yang imut atau polos.',
  shonen: 'Target demografi manga/anime untuk remaja laki-laki (fokus pada aksi, persahabatan, dan pantang menyerah).',
  seinen: 'Target demografi manga/anime untuk pria dewasa (tema lebih matang, psikologis, atau realistis).',
  shoujo: 'Target demografi manga/anime untuk remaja perempuan (umumnya berfokus pada romansa dan emosi).',
  josei: 'Target demografi manga/anime untuk wanita dewasa dengan cerita kehidupan dan romansa yang lebih realistis.',
  mecha: 'Genre anime yang menampilkan robot raksasa atau mesin tempur yang dikendalikan pilot.',
  waifu: 'Karakter perempuan fiksi dari anime/manga/game yang menjadi favorit utama seorang penggemar.',
  husbando: 'Karakter laki-laki fiksi dari anime/manga/game yang menjadi favorit utama seorang penggemar.',
  otaku: 'Orang yang memiliki minat dan antusiasme sangat mendalam terhadap hobi tertentu, terutama anime, manga, dan game.',
  ova: 'Original Video Animation — episode anime spesial yang dirilis langsung dalam format fisik/bundel tanpa tayang di TV reguler.',
  ona: 'Original Net Animation — anime yang dirilis pertama kali secara langsung melalui platform streaming internet.',
  ost: 'Original Soundtrack — musik latar dan lagu tema resmi yang mengiringi adegan dalam anime.',
  simulcast: 'Penayangan episode anime terbaru secara legal di luar Jepang hanya beberapa jam setelah tayang di TV Jepang.',
  gacha: 'Mekanisme undian acak dalam game anime untuk mendapatkan karakter atau item langka.',
  pity: 'Batas maksimal jumlah tarikan (pull) dalam sistem gacha yang menjamin pemain pasti mendapatkan karakter langka.'
};

const DERE_TYPES = {
  tsundere: 'Awalnya ketus/galak ("B-bukan berarti aku peduli padamu!"), tapi diam-diam sangat perhatian.',
  yandere: 'Sangat manis dan setia, tapi posesif ekstrem dan berbahaya jika ada saingan cinta.',
  kuudere: 'Dingin, rasional, dan tanpa ekspresi di luar, namun lembut di dalam.',
  dandere: 'Sangat pemalu di keramaian, tapi manis dan cerewet saat berdua saja.',
  deredere: 'Penuh energi, ceria, ramah, dan selalu terbuka menunjukkan rasa sayangnya.',
  himedere: 'Bersikap angkuh seperti tuan putri yang ingin diperlakukan layaknya bangsawan.',
  kamidere: 'Memiliki kompleks dewa, merasa dirinya paling sempurna dan berkuasa.',
  bakadere: 'Ceroboh, polos, dan agak konyol tapi tulus menyayangi orang di sekitarnya.',
  sadodere: 'Suka menggoda atau menjahili orang yang disukainya secara jahil.',
  undere: 'Selalu mengiyakan semua perkataan orang yang disukai demi membuatnya senang.'
};

const DEMOGRAFI_INFO = {
  shonen: '👦 *SHONEN (少年)*\n• Target: Remaja laki-laki (12–18 tahun)\n• Ciri: Aksi intens, kerja keras, persahabatan, turnamen.\n• Contoh: Naruto, One Piece, Jujutsu Kaisen, Haikyuu!!',
  seinen: '🧔 *SEINEN (青年)*\n• Target: Pria dewasa (18+ tahun)\n• Ciri: Cerita kompleks, psikologis, sejarah, aksi kelam.\n• Contoh: Berserk, Vinland Saga, Monster, Kingdom',
  shoujo: '👧 *SHOUJO (少女)*\n• Target: Remaja perempuan (12–18 tahun)\n• Ciri: Romansa sekolah, perkembangan emosi, visual estetis.\n• Contoh: Fruits Basket, Kimi ni Todoke, Sailor Moon',
  josei: '👩 *JOSEI (女性)*\n• Target: Wanita dewasa (18+ tahun)\n• Ciri: Romansa dewasa, dunia kerja, konflik kehidupan nyata.\n• Contoh: Nana, Wotakoi, Chihayafuru, Honey and Clover',
  kodomomuke: '🧒 *KODOMOMUKE (子供向け)*\n• Target: Anak-anak\n• Ciri: Pesan moral positif, petualangan ringan, ramah keluarga.\n• Contoh: Doraemon, Pokemon, Crayon Shin-chan'
};

const HONORIFIK_LIST = [
  '• *-san (さん)* — Panggilan sopan standar untuk orang yang setara atau belum terlalu akrab (Tuan/Nona).',
  '• *-kun (くん)* — Panggilan akrab untuk laki-laki sebaya, adik tingkat, atau bawahan.',
  '• *-chan (ちゃん)* — Panggilan imut/sayang untuk anak-anak, sahabat perempuan, atau hewan peliharaan.',
  '• *-sama (さま)* — Panggilan sangat hormat untuk bangsawan, dewa, pelanggan, atau atasan tinggi.',
  '• *-senpai (せんぱい)* — Panggilan untuk senior di sekolah, klub, atau tempat kerja.',
  '• *-kouhai (こうはい)* — Sebutan untuk junior atau adik tingkat (jarang dipakai sebagai akhiran nama langsung).',
  '• *-sensei (せんせい)* — Panggilan hormat untuk guru, dokter, dosen, atau mangaka.',
  '• *-dono (どの)* — Panggilan klasik era samurai/bangsawan yang setara namun penuh hormat.'
];

const JEPANG_HARI = [
  '• *Getsuyoubi (月曜日)* — Senin (Hari Bulan 🌙)',
  '• *Kayoubi (火曜日)* — Selasa (Hari Api 🔥)',
  '• *Suiyoubi (水曜日)* — Rabu (Hari Air 💧)',
  '• *Mokuyoubi (木曜日)* — Kamis (Hari Kayu 🌳)',
  '• *Kinyoubi (金曜日)* — Jumat (Hari Emas/Logam ✨)',
  '• *Doyoubi (土曜日)* — Sabtu (Hari Tanah 🪨)',
  '• *Nichiyoubi (日曜日)* — Minggu (Hari Matahari ☀️)'
];

const JEPANG_SAPA = [
  '• *Ohayou gozaimasu (おはようございます)* — Selamat pagi',
  '• *Konnichiwa (こんにちは)* — Halo / Selamat siang',
  '• *Konbanwa (こんばんは)* — Selamat malam',
  '• *Oyasuminasai (おやすみなさい)* — Selamat tidur',
  '• *Arigatou gozaimasu (ありがとうございます)* — Terima kasih banyak',
  '• *Sumimasen (すみません)* — Permisi / Maaf',
  '• *Itadakimasu (いただきます)* — Selamat makan (diucapkan sebelum makan)',
  '• *Gochisousama deshita (ごちそうさまでした)* — Terima kasih atas hidangannya',
  '• *Tadaima (ただいま)* — Aku pulang!',
  '• *Okaerinasai (おかえりなさい)* — Selamat datang kembali!',
  '• *Ganbatte kudasai (がんばってください)* — Semangat ya!'
];

const NAMA_DEPAN_JP = ['Haruto','Ren','Sora','Kaito','Ryuu','Akira','Kenji','Shinji','Yuki','Hinata','Aoi','Sakura','Miku','Asuna','Zero','Kuro','Riku','Tatsuya','Hachiman','Kazuto'];
const NAMA_BELAKANG_JP = ['Uchiha','Uzumaki','Kamado','Gojo','Ackerman','Zoldyck','Kurosaki','Elric','Yagami','Todoroki','Sakata','Kirigaya','Ayanokouji','Ishigami','Shirogane','Hoshino','Takahashi','Sato','Suzuki','Yamamoto'];

// =========================================================================
// 4. PERINTAH OTAKU EXTRA (35 PERINTAH)
// =========================================================================
const commands = [
  // --- Game Interaktif (6) ---
  {
    name: 'tebakanime',
    category: 'anime',
    cooldown: 3,
    description: 'Mini-game tebak judul anime dari sinopsis (hadiah X-Coin & XP)',
    execute: ({ sock, m }) => startAnimeGame(sock, m, 'tebakanime', 'Tebak Judul Anime', pick(SOAL_TEBAK_ANIME), 250, 80)
  },
  {
    name: 'tebakchara',
    category: 'anime',
    cooldown: 3,
    description: 'Mini-game tebak nama karakter anime dari ciri khasnya',
    execute: ({ sock, m }) => startAnimeGame(sock, m, 'tebakchara', 'Tebak Karakter Anime', pick(SOAL_TEBAK_CHARA), 250, 80)
  },
  {
    name: 'tebakjutsu',
    category: 'anime',
    cooldown: 3,
    description: 'Mini-game tebak nama jurus & teknik ikonik anime',
    execute: ({ sock, m }) => startAnimeGame(sock, m, 'tebakjutsu', 'Tebak Jurus Anime', pick(SOAL_TEBAK_JUTSU), 300, 90)
  },
  {
    name: 'tebakop',
    category: 'anime',
    cooldown: 3,
    description: 'Mini-game tebak judul anime dari lirik Opening legendaris',
    execute: ({ sock, m }) => startAnimeGame(sock, m, 'tebakop', 'Tebak Opening Anime', pick(SOAL_TEBAK_OP), 300, 90)
  },
  {
    name: 'kuiswibu',
    category: 'anime',
    cooldown: 3,
    description: 'Kuis trivia pengetahuan seputar dunia anime & manga',
    execute: ({ sock, m }) => startAnimeGame(sock, m, 'kuiswibu', 'Kuis Trivia Wibu', pick(SOAL_KUIS_WIBU), 200, 70)
  },
  {
    name: 'nyerahwibu',
    category: 'anime',
    description: 'Menyerah dari sesi kuis/tebak anime yang sedang berjalan',
    async execute({ sock, m }) {
      const game = activeAnimeGames.get(m.chat);
      if (!game) return sock.sendMessage(m.chat, { text: 'Tidak ada kuis anime yang sedang aktif di chat ini.' }, { quoted: m });
      clearTimeout(game.timer);
      activeAnimeGames.delete(m.chat);
      await sock.sendMessage(m.chat, { text: `🏳️ *MENYERAH!*\nJawaban *${game.title}* adalah: *${game.answer.toUpperCase()}*` }, { quoted: m });
    }
  },

  // --- Gacha & Koleksi Waifu/Husbando (7) ---
  {
    name: 'gachawaifu',
    aliases: ['rollwaifu', 'gachaanime'],
    category: 'anime',
    cooldown: 3,
    description: 'Gacha karakter anime acak (biaya 100 X-Coin)',
    async execute({ sock, m, prefix }) {
      const u = getUser(m.sender);
      if ((u.coins || 0) < 100) {
        return sock.sendMessage(m.chat, { text: `🪙 X-Coin tidak cukup! Butuh *100 X-Coin* untuk gacha (saldomu: *${fmt(u.coins || 0)}*).` }, { quoted: m });
      }
      u.coins -= 100;
      const roll = Math.random() * 100;
      const tier = roll < 5 ? 'MYTHIC' : roll < 18 ? 'LEGENDARY' : roll < 42 ? 'EPIC' : roll < 72 ? 'RARE' : 'COMMON';
      const pool = GACHA_POOL.filter(c => c.rarity === tier);
      const got = pick(pool.length ? pool : GACHA_POOL);
      lastRolled.set(m.sender, { ...got, at: Date.now() });
      saveDB();
      const badge = { MYTHIC: '🌈 MYTHIC', LEGENDARY: '🌟 LEGENDARY', EPIC: '💜 EPIC', RARE: '💙 RARE', COMMON: '⚪ COMMON' }[got.rarity];
      await sock.sendMessage(m.chat, {
        text: [
          `🎰 *XENIUS ANIME GACHA*`,
          `━━━━━━━━━━━━━━━━━━━━━━`,
          `✨ Kamu mendapatkan:`,
          `• *Nama*   : *${got.name}*`,
          `• *Anime*  : _${got.anime}_`,
          `• *Rarity* : *${badge}*`,
          `• *Power*  : ⚔️ ${fmt(got.power)}`,
          `━━━━━━━━━━━━━━━━━━━━━━`,
          `Ketik *${prefix}claimwaifu* untuk menyimpan ke koleksimu! (Sisa koin: ${fmt(u.coins)})`
        ].join('\n')
      }, { quoted: m });
    }
  },
  {
    name: 'claimwaifu',
    aliases: ['claimchara'],
    category: 'anime',
    description: 'Simpan karakter hasil gacha terakhir ke koleksimu',
    async execute({ sock, m, prefix }) {
      const item = lastRolled.get(m.sender);
      if (!item) return sock.sendMessage(m.chat, { text: `Kamu belum melakukan gacha! Ketik *${prefix}gachawaifu* dulu.` }, { quoted: m });
      const u = getUser(m.sender);
      u.waifus = u.waifus || [];
      if (u.waifus.length >= 30) return sock.sendMessage(m.chat, { text: `Koleksimu sudah penuh (maks 30 karakter). Hapus sebagian dengan *${prefix}hapuswaifu <nomor>*.` }, { quoted: m });
      lastRolled.delete(m.sender);
      u.waifus.push({ name: item.name, anime: item.anime, gender: item.gender, rarity: item.rarity, power: item.power });
      saveDB();
      await sock.sendMessage(m.chat, { text: `💖 *${item.name}* (${item.rarity}) berhasil ditambahkan ke koleksimu! (Total: *${u.waifus.length}/30*)` }, { quoted: m });
    }
  },
  {
    name: 'mywaifu',
    aliases: ['koleksiwaifu', 'harem'],
    category: 'anime',
    description: 'Lihat daftar seluruh koleksi karakter anime milikmu',
    async execute({ sock, m, prefix }) {
      const u = getUser(m.sender);
      const list = u.waifus || [];
      if (!list.length) return sock.sendMessage(m.chat, { text: `📭 Kamu belum punya koleksi karakter.\nMulai gacha dengan *${prefix}gachawaifu*!` }, { quoted: m });
      const fav = u.favWaifu ? `\n👑 *Partner Utama:* ${u.favWaifu}\n` : '';
      return sock.sendMessage(m.chat, {
        text: `🎴 *KOLEKSI KARAKTER (${list.length}/30)*${fav}\n━━━━━━━━━━━━━━━━━━━━━━\n${list.map((c, i) => `${i + 1}. *${c.name}* [${c.rarity}] — ⚔️ ${fmt(c.power)}\n   _${c.anime}_`).join('\n')}\n━━━━━━━━━━━━━━━━━━━━━━\n_Gunakan *${prefix}waifufav <nomor>* untuk set partner utama._`
      }, { quoted: m });
    }
  },
  {
    name: 'myhusbando',
    category: 'anime',
    description: 'Lihat daftar koleksi karakter husbando milikmu',
    async execute({ sock, m, prefix }) {
      const u = getUser(m.sender);
      const list = (u.waifus || []).filter(c => c.gender === 'husbando');
      if (!list.length) return sock.sendMessage(m.chat, { text: `📭 Belum ada husbando di koleksimu. Coba *${prefix}gachawaifu*!` }, { quoted: m });
      return sock.sendMessage(m.chat, {
        text: `🤵 *KOLEKSI HUSBANDO (${list.length})*\n━━━━━━━━━━━━━━━━━━━━━━\n${list.map((c, i) => `${i + 1}. *${c.name}* [${c.rarity}] — ⚔️ ${fmt(c.power)} (_${c.anime}_)`).join('\n')}`
      }, { quoted: m });
    }
  },
  {
    name: 'waifufav',
    category: 'anime',
    description: 'Pilih karakter favorit utama dari koleksimu: .waifufav <nomor>',
    async execute({ sock, m, args, prefix }) {
      const u = getUser(m.sender);
      const list = u.waifus || [];
      const idx = parseInt(args[0], 10) - 1;
      if (!list[idx]) return sock.sendMessage(m.chat, { text: `Pilih nomor yang valid dari *${prefix}mywaifu*.` }, { quoted: m });
      u.favWaifu = `${list[idx].name} (${list[idx].anime})`;
      u.favPower = list[idx].power;
      saveDB();
      return sock.sendMessage(m.chat, { text: `👑 *${u.favWaifu}* ditetapkan sebagai Partner Utama!` }, { quoted: m });
    }
  },
  {
    name: 'hapuswaifu',
    category: 'anime',
    description: 'Lepaskan karakter dari koleksi (+50 X-Coin): .hapuswaifu <nomor>',
    async execute({ sock, m, args, prefix }) {
      const u = getUser(m.sender);
      const list = u.waifus || [];
      const idx = parseInt(args[0], 10) - 1;
      if (!list[idx]) return sock.sendMessage(m.chat, { text: `Pilih nomor yang valid dari *${prefix}mywaifu*.` }, { quoted: m });
      const removed = list.splice(idx, 1)[0];
      u.coins = (u.coins || 0) + 50;
      saveDB();
      return sock.sendMessage(m.chat, { text: `👋 *${removed.name}* dilepaskan dari koleksi. Kamu menerima kompensasi *+50 X-Coin*.` }, { quoted: m });
    }
  },
  {
    name: 'duelanime',
    category: 'anime',
    cooldown: 5,
    description: 'Adu kekuatan karakter gacha milikmu melawan pemain lain: .duelanime @tag',
    async execute({ sock, m, args }) {
      const target = getTarget(m, args);
      if (!target || target === m.sender) return sock.sendMessage(m.chat, { text: '⚔️ Mention atau reply pemain lain untuk duel karakter! Contoh: *.duelanime @user*' }, { quoted: m });
      const u1 = getUser(m.sender);
      const u2 = getUser(target);
      const c1 = (u1.waifus || [])[0] || { name: 'Slime Pemula', power: 3500 };
      const c2 = (u2.waifus || [])[0] || { name: 'Goblin Pemula', power: 3500 };
      const p1 = c1.power + rand(-600, 900);
      const p2 = c2.power + rand(-600, 900);
      const win1 = p1 >= p2;
      if (win1) u1.coins = (u1.coins || 0) + 100;
      else u2.coins = (u2.coins || 0) + 100;
      saveDB();
      return sock.sendMessage(m.chat, {
        text: [
          `⚔️ *ANIME CHARACTER DUEL*`,
          `━━━━━━━━━━━━━━━━━━━━━━`,
          `🔵 ${tag(m.sender)} — *${c1.name}* (CP: ${fmt(p1)})`,
          `🔴 ${tag(target)} — *${c2.name}* (CP: ${fmt(p2)})`,
          `━━━━━━━━━━━━━━━━━━━━━━`,
          `🏆 Pemenang: *${win1 ? tag(m.sender) : tag(target)}* (+100 X-Coin)`
        ].join('\n'),
        mentions: [m.sender, target]
      }, { quoted: m });
    }
  },

  // --- Kamus Wibu & Budaya Jepang (8) ---
  O('istilahwibu', '[istilah]', t => {
    const keys = Object.keys(KAMUS_WIBU);
    if (!t) {
      return `📖 *KAMUS ISTILAH WIBU (${keys.length} Entri)*\nKetik *.istilahwibu <kata>* untuk arti lengkap.\n\nDaftar: ${keys.join(', ')}`;
    }
    const q = t.toLowerCase().trim();
    if (KAMUS_WIBU[q]) return `📖 *${q.toUpperCase()}*\n${KAMUS_WIBU[q]}`;
    const partial = keys.filter(k => k.includes(q));
    if (partial.length) return partial.map(k => `📖 *${k.toUpperCase()}*\n${KAMUS_WIBU[k]}`).join('\n\n');
    throw new Error(`Istilah "${t}" belum ada. Ketik *.istilahwibu* untuk melihat daftar istilah.`);
  }, { noArg: true, desc: 'Kamus 30+ istilah dunia anime, manga, dan wibu' }),

  O('dere', '[tipe dere]', t => {
    const keys = Object.keys(DERE_TYPES);
    const q = (t || '').toLowerCase().trim();
    if (DERE_TYPES[q]) return `💕 *TIPE ${q.toUpperCase()}*\n${DERE_TYPES[q]}`;
    return `💕 *DAFTAR TIPE -DERE DALAM ANIME*\n━━━━━━━━━━━━━━━━━━━━━━\n${keys.map(k => `• *${k.toUpperCase()}* — ${DERE_TYPES[k]}`).join('\n')}`;
  }, { noArg: true, desc: 'Penjelasan tipe-tipe kepribadian -dere dalam anime' }),

  O('demografi', '[shonen|seinen|shoujo|josei|kodomomuke]', t => {
    const q = (t || '').toLowerCase().trim();
    if (DEMOGRAFI_INFO[q]) return DEMOGRAFI_INFO[q];
    return Object.values(DEMOGRAFI_INFO).join('\n\n');
  }, { noArg: true, desc: 'Penjelasan 5 demografi utama manga & anime' }),

  O('jepanghari', '', () => `📅 *NAMA HARI DALAM BAHASA JEPANG*\n━━━━━━━━━━━━━━━━━━━━━━\n${JEPANG_HARI.join('\n')}`, { noArg: true, desc: 'Belajar nama hari dalam bahasa Jepang' }),

  O('jepangangka', '[1-100]', t => {
    const baseNum = ['', 'ichi (一)', 'ni (二)', 'san (三)', 'yon/shi (四)', 'go (五)', 'roku (六)', 'nana/shichi (七)', 'hachi (八)', 'kyuu/ku (九)', 'juu (十)'];
    const n = parseInt(t, 10);
    if (!Number.isFinite(n) || n < 1 || n > 100) {
      return `🔢 *ANGKA DASAR BAHASA JEPANG (1–10)*\n━━━━━━━━━━━━━━━━━━━━━━\n${baseNum.slice(1).map((v, i) => `${i + 1}. ${v}`).join('\n')}\n100. hyaku (百)\n_Ketik *.jepangangka <1-100>* untuk angka spesifik._`;
    }
    if (n === 100) return '🔢 *100* dalam bahasa Jepang: *Hyaku (百)*';
    if (n <= 10) return `🔢 *${n}* dalam bahasa Jepang: *${baseNum[n]}*`;
    const puluh = Math.floor(n / 10);
    const satuan = n % 10;
    const pStr = puluh === 1 ? 'juu' : `${baseNum[puluh].split(' ')[0]}-juu`;
    const sStr = satuan === 0 ? '' : ` ${baseNum[satuan].split(' ')[0]}`;
    return `🔢 *${n}* dalam bahasa Jepang: *${pStr}${sStr}*`;
  }, { noArg: true, desc: 'Belajar angka 1-100 dalam bahasa Jepang' }),

  O('jepangsapa', '', () => `🗣️ *UNGKAPAN & SAPAAN ANIME SEHARI-HARI*\n━━━━━━━━━━━━━━━━━━━━━━\n${JEPANG_SAPA.join('\n')}`, { noArg: true, desc: 'Kosakata sapaan populer bahasa Jepang' }),

  O('honorifik', '', () => `🎎 *AKHIRAN PANGGILAN (HONORIFIK) JEPANG*\n━━━━━━━━━━━━━━━━━━━━━━\n${HONORIFIK_LIST.join('\n')}`, { noArg: true, desc: 'Arti -san, -kun, -chan, -sama, -senpai, -sensei' }),

  O('namajepang', '[nama]', (t, { m, user }) => {
    const seed = t || user.name || m.sender;
    const h = hash(seed);
    const depan = NAMA_DEPAN_JP[h % NAMA_DEPAN_JP.length];
    const belakang = NAMA_BELAKANG_JP[(h >> 6) % NAMA_BELAKANG_JP.length];
    return `🇯🇵 *NAMA JEPANG ANIME*\n• Input : ${t || user.name}\n• Nama  : *${belakang} ${depan}*\n• Alias : _${depan}-kun / ${depan}-chan_`;
  }, { noArg: true, desc: 'Ubah namamu menjadi nama karakter anime Jepang' }),

  // --- Fun & Generator Otaku (14) ---
  O('powerlevel', '[@tag/nama]', (t, { m, args }) => {
    const target = getTarget(m, args);
    const who = target ? tag(target) : (t || 'Kamu');
    const h = hash(`power|${target || who}|${todayKey()}`);
    const bp = (h % 99000) + 1000;
    const rank = bp > 85000 ? 'GOD / SS-CLASS' : bp > 60000 ? 'S-CLASS' : bp > 35000 ? 'A-CLASS' : bp > 15000 ? 'B-CLASS' : 'C-CLASS';
    return `⚡ *ANIME POWER LEVEL*\n• Target : ${who}\n• Battle Power : *${fmt(bp)}*\n• Peringkat : *${rank}*\n${bar(Math.min(100, Math.round(bp / 1000)))}`;
  }, { noArg: true, desc: 'Cek Battle Power ala anime shonen' }),

  O('isekai', '[@tag/nama]', (t, { m, args }) => {
    const target = getTarget(m, args);
    const who = target ? tag(target) : (t || 'Kamu');
    const h = hash(`isekai|${target || who}`);
    const sebab = ['Tertabrak Truck-kun saat menyelamatkan kucing', 'Ketiduran saat marathon anime 48 jam', 'Tersedot lingkaran sihir di perpustakaan', 'Salah pencet tombol saat install plugin Termux'];
    const ras = ['High Elf', 'Demon Lord', 'Dragonkin', 'Slime Legendaris', 'Human Hero', 'Beastkin Serigala'];
    const skill = ['Infinite Mana & Appraisal', 'Absolute Zero Magic', 'Steal & Luck 999', 'Shadow Monarch Summon', 'Instant Cooking Mastery'];
    return `🌀 *SIMULASI REINKARNASI ISEKAI*\n• Subjek   : ${who}\n• Penyebab : ${sebab[h % sebab.length]}\n• Ras Baru : *${ras[(h >> 3) % ras.length]}*\n• Cheat Skill : *${skill[(h >> 7) % skill.length]}*`;
  }, { noArg: true, desc: 'Simulasi terlahir kembali di dunia Isekai' }),

  O('stand', '[@tag/nama]', (t, { m, args }) => {
    const target = getTarget(m, args);
    const who = target ? tag(target) : (t || 'Kamu');
    const h = hash(`stand|${target || who}`);
    const nama = ['Star Platinum Requiem', 'Crimson Eclipse', 'Neon Overdrive', 'Void Symphony', 'Golden Horizon', 'Cyber Mirage'];
    const efek = ['Menghentikan waktu selama 5 detik', 'Memanipulasi gravitasi di radius 10 meter', 'Menghapus sebab-akibat serangan lawan', 'Menggandakan kecepatan refleks hingga 100x'];
    const stats = ['A', 'B', 'C', 'D', 'S'];
    return `ゴゴゴ *JOJO STAND AWAKENING* ゴゴゴ\n• Stand User : ${who}\n• Nama Stand : *「${nama[h % nama.length]}」*\n• Kemampuan  : ${efek[(h >> 4) % efek.length]}\n• Statistik  : Power ${stats[h % 5]} | Speed ${stats[(h >> 2) % 5]} | Range ${stats[(h >> 4) % 5]}`;
  }, { noArg: true, desc: 'Bangkitkan kekuatan Stand ala JoJo' }),

  O('quirk', '[@tag/nama]', (t, { m, args }) => {
    const target = getTarget(m, args);
    const who = target ? tag(target) : (t || 'Kamu');
    const h = hash(`quirk|${target || who}`);
    const tipe = ['Emitter', 'Transformation', 'Mutant'];
    const nama = ['Blue Hellflame', 'Zero Gravity Touch', 'Electrification Overclock', 'Shadow Construct', 'Chrono Step', 'Sonic Pulse'];
    return `🦸 *MY HERO ACADEMIA — QUIRK*\n• Pemilik : ${who}\n• Quirk   : *${nama[h % nama.length]}*\n• Tipe    : *${tipe[(h >> 3) % tipe.length]}*`;
  }, { noArg: true, desc: 'Cek kekuatan Quirk ala My Hero Academia' }),

  O('jurus', '[@tag/nama]', (t, { m, args }) => {
    const target = getTarget(m, args);
    const who = target ? tag(target) : (t || 'Kamu');
    const a = ['Ryuusei', 'Kurogane', 'Shinra', 'Gekkou', 'Tenkuu', 'Raijin', 'Amaterasu'];
    const b = ['Bakuretsu', 'Zankoku', 'Senkou', 'Ressen', 'Hakai', 'Kagura'];
    const c = ['Ken', 'Giri', 'Ha', 'No Mai', 'Ryu', 'Shou'];
    return `🔥 *JURUS PAMUNGKAS ANIME*\n• Pengguna : ${who}\n• Nama Jurus : *「${pick(a)} ${pick(b)} ${pick(c)}」*\n• Efek : Menebas ruang dan waktu dalam satu tarikan napas!`;
  }, { noArg: true, desc: 'Generator nama jurus anime epik' }),

  O('bounty', '[@tag/nama]', (t, { m, args }) => {
    const target = getTarget(m, args);
    const who = target ? tag(target) : (t || 'Kamu');
    const h = hash(`bounty|${target || who}`);
    const berry = ((h % 4500) + 50) * 1000000;
    return `🏴‍☠️ *WANTED — DEAD OR ALIVE*\n━━━━━━━━━━━━━━━━━━━━━━\n• Bajak Laut : ${who}\n• Nilai Buronan : *฿ ${fmt(berry)} Berry*\n_Marine Headquarters_`;
  }, { noArg: true, desc: 'Poster nilai buronan bajak laut ala One Piece' }),

  O('chakra', '[@tag/nama]', (t, { m, args }) => {
    const target = getTarget(m, args);
    const who = target ? tag(target) : (t || 'Kamu');
    const h = hash(`chakra|${target || who}`);
    const el = ['Katon (Elemen Api 🔥)', 'Fuuton (Elemen Angin 🌪️)', 'Raiton (Elemen Petir ⚡)', 'Doton (Elemen Tanah 🪨)', 'Suiton (Elemen Air 💧)', 'Mokuton (Elemen Kayu 🌳)'];
    return `🍥 *AFINITAS CHAKRA SHINOBI*\n• Shinobi : ${who}\n• Elemen Utama : *${el[h % el.length]}*\n• Elemen Kedua : *${el[(h + 2) % el.length]}*`;
  }, { noArg: true, desc: 'Cek elemen chakra shinobi ala Naruto' }),

  O('breathing', '[@tag/nama]', (t, { m, args }) => {
    const target = getTarget(m, args);
    const who = target ? tag(target) : (t || 'Kamu');
    const h = hash(`breath|${target || who}`);
    const aliran = ['Sun Breathing (Pernapasan Matahari ☀️)', 'Water Breathing (Pernapasan Air 🌊)', 'Thunder Breathing (Pernapasan Petir ⚡)', 'Flame Breathing (Pernapasan Api 🔥)', 'Wind Breathing (Pernapasan Angin 🌪️)', 'Mist Breathing (Pernapasan Kabut 🌫️)', 'Insect Breathing (Pernapasan Serangga 🦋)', 'Moon Breathing (Pernapasan Bulan 🌙)'];
    return `⚔️ *DEMON SLAYER — TEKNIK PERNAPASAN*\n• Pembasmi Iblis : ${who}\n• Aliran : *${aliran[h % aliran.length]}*`;
  }, { noArg: true, desc: 'Cek aliran Teknik Pernapasan ala Demon Slayer' }),

  O('domain', '[@tag/nama]', (t, { m, args }) => {
    const target = getTarget(m, args);
    const who = target ? tag(target) : (t || 'Kamu');
    const h = hash(`domain|${target || who}`);
    const dom = ['Infinite Void (Muryoukuusho)', 'Malevolent Shrine (Fukuma Mizushi)', 'Coffin of the Iron Mountain', 'Chimera Shadow Garden', 'Idle Death Gamble', 'Self-Embodiment of Perfection'];
    return `🤞 *RYOIKI TENKAI (DOMAIN EXPANSION)*\n• Penyihir : ${who}\n• Domain   : *「${dom[h % dom.length]}」*`;
  }, { noArg: true, desc: 'Bangkitkan Domain Expansion ala Jujutsu Kaisen' }),

  O('servant', '[@tag/nama]', (t, { m, args }) => {
    const target = getTarget(m, args);
    const who = target ? tag(target) : (t || 'Kamu');
    const h = hash(`servant|${target || who}`);
    const cls = ['Saber ⚔️', 'Archer 🏹', 'Lancer 🔱', 'Rider 🐎', 'Caster 🔮', 'Assassin 🗡️', 'Berserker 🪓', 'Ruler ⚖️', 'Avenger 🔥'];
    return `🏆 *HOLY GRAIL WAR — SUMMONING*\n• Master : ${who}\n• Kelas Servant : *${cls[h % cls.length]}*`;
  }, { noArg: true, desc: 'Summon kelas Servant ala Fate Series' }),

  O('guildrank', '[@tag/nama]', (t, { m, args }) => {
    const target = getTarget(m, args);
    const who = target ? tag(target) : (t || 'Kamu');
    const h = hash(`guild|${target || who}`);
    const ranks = ['Rank F (Pemula)', 'Rank E (Perunggu)', 'Rank D (Besi)', 'Rank C (Perak)', 'Rank B (Emas)', 'Rank A (Platinum)', 'Rank S (Mithril)', 'Rank SSS (Legenda Kerajaan)'];
    return `🛡️ *KARTU PETUALANG GUILD*\n• Petualang : ${who}\n• Peringkat : *${ranks[h % ranks.length]}*`;
  }, { noArg: true, desc: 'Cek peringkat petualang Guild fantasi' }),

  O('waifurate', '<nama karakter>', t => {
    const score = (hash(t.toLowerCase()) % 41) + 60; // 60 - 100
    const komen = score >= 95 ? 'Sempurna! Kualitas Waifu/Husbando Tier Dewa!' : score >= 85 ? 'Sangat mempesona dan layak masuk daftar favorit!' : score >= 75 ? 'Punya daya tarik unik yang bikin betah nonton.' : 'Cukup menarik, tergantung selera masing-masing.';
    return `💖 *RATING KARAKTER: ${t.toUpperCase()}*\n• Skor : *${score}/100*\n${bar(score)}\n💬 ${komen}`;
  }, { desc: 'Beri nilai kecocokan karakter anime' }),

  O('shipanime', '<karakter 1> | <karakter 2>', t => {
    const parts = t.split('|').map(s => s.trim()).filter(Boolean);
    if (parts.length < 2) throw new Error('Contoh: .shipanime Naruto | Hinata');
    const pct = hash(parts.map(x => x.toLowerCase()).sort().join('|')) % 101;
    return `💞 *ANIME SHIP METER*\n*${parts[0]}* ❤️ *${parts[1]}*\n${bar(pct)} *${pct}%*`;
  }, { desc: 'Cek persentase kecocokan dua karakter anime' }),

  O('wibustats', '', (t, { m }) => {
    const u = getUser(m.sender);
    const totalWaifu = (u.waifus || []).length;
    const animeWins = u.animeWins || 0;
    const gelar = animeWins >= 20 ? 'Grand Otaku Sage' : animeWins >= 10 ? 'Veteran Wibu' : animeWins >= 3 ? 'Penikmat Anime' : 'Wibu Pemula';
    return [
      `🎌 *STATISTIK OTAKU PRIBADI*`,
      `━━━━━━━━━━━━━━━━━━━━━━`,
      `• *Gelar*         : *${gelar}*`,
      `• *Kuis Menang*   : ${animeWins}x`,
      `• *Koleksi Chara* : ${totalWaifu}/30`,
      `• *Partner Utama* : ${u.favWaifu || '-'}`,
      `• *Saldo X-Coin*  : ${fmt(u.coins || 0)}`
    ].join('\n');
  }, { noArg: true, desc: 'Lihat statistik otaku & koleksi gacha pribadimu' })
];

module.exports = {
  commands,
  before: beforeAnimeGame
};
