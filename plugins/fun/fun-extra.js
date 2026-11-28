const { cmd } = require('../../lib/factories');
const { pick, rand, hash, fmt, getTarget } = require('../../lib/utils');
const F = (...a) => cmd('fun', ...a);

const TEBAK_GAMBAR = [
  ['🦷 + 🪥', 'sikat gigi'], ['🌧️ + 🌈', 'pelangi'], ['🔥 + 🏔️', 'gunung berapi'],
  ['🐝 + 🍯', 'madu'], ['🥛 + 🐮', 'susu sapi'], ['🌙 + ⭐', 'malam hari'],
  ['🐔 + 🥚', 'telur ayam'], ['🚗 + 🏁', 'balap mobil'], ['📚 + 🏫', 'sekolah'],
  ['🐟 + 🎣', 'memancing'], ['👑 + 🦁', 'raja hutan'], ['❄️ + ⛄', 'manusia salju'],
  ['🍎 + 📱', 'iphone'], ['⚡ + 🐭', 'pikachu'], ['🕷️ + 🧑', 'spiderman']
];

const TEBAK_LAGU = [
  ['🎵 "Balonku ada lima, rupa-rupa..."', 'balonku'],
  ['🎵 "Pelangi-pelangi alangkah indahmu..."', 'pelangi'],
  ['🎵 "Indonesia tanah airku, tanah tumpah darahku..."', 'indonesia raya'],
  ['🎵 "Bintang kecil di langit yang biru..."', 'bintang kecil'],
  ['🎵 "Cicak-cicak di dinding, diam-diam merayap..."', 'cicak di dinding'],
  ['🎵 "Naik-naik ke puncak gunung, tinggi-tinggi sekali..."', 'naik ke puncak gunung'],
  ['🎵 "Satu-satu aku sayang ibu, dua-dua juga sayang ayah..."', 'sayang semuanya'],
  ['🎵 "Garuda Pancasila, akulah pendukungmu..."', 'garuda pancasila']
];

const TEBAK_BENDERA = [
  ['🇮🇩', 'indonesia'], ['🇯🇵', 'jepang'], ['🇰🇷', 'korea selatan'], ['🇲🇾', 'malaysia'],
  ['🇸🇬', 'singapura'], ['🇹🇭', 'thailand'], ['🇻🇳', 'vietnam'], ['🇵🇭', 'filipina'],
  ['🇸🇦', 'arab saudi'], ['🇹🇷', 'turki'], ['🇩🇪', ' Jerman'.trim().toLowerCase()], ['🇫🇷', 'prancis'],
  ['🇮🇹', 'italia'], ['🇪🇸', 'spanyol'], ['🇬🇧', 'inggris'], ['🇺🇸', 'amerika serikat'],
  ['🇧🇷', 'brasil'], ['🇦🇷', 'argentina'], ['🇦🇺', 'australia'], ['🇨🇦', 'kanada']
];

const TEBAK_KIMIA = [
  ['H2O', 'air'], ['NaCl', 'garam dapur'], ['CO2', 'karbon dioksida'], ['O2', 'oksigen'],
  ['Au', 'emas'], ['Ag', 'perak'], ['Fe', 'besi'], ['Cu', 'tembaga'],
  ['CH4', 'metana'], ['H2SO4', 'asam sulfat'], ['NH3', 'amonia'], ['C6H12O6', 'glukosa']
];

const TEBAK_HEWAN = [
  ['Mamalia darat tercepat di dunia (hingga 110 km/jam)', 'cheetah'],
  ['Hewan berleher paling panjang di dunia', 'jerapah'],
  ['Burung yang tidak bisa terbang dan hidup di Antartika', 'penguin'],
  ['Mamalia laut terbesar di bumi', 'paus biru'],
  ['Reptil purba raksasa asli Indonesia dari NTT', 'komodo'],
  ['Hewan berkantung asal Australia yang melompat', 'kanguru'],
  ['Ikan yang bisa menghasilkan sengatan listrik', 'belut listrik'],
  ['Serangga penghasil madu', 'lebah']
];

const TEBAK_IBU_KOTA = [
  ['Jepang', 'tokyo'], ['Korea Selatan', 'seoul'], ['Thailand', 'bangkok'], ['Malaysia', 'kuala lumpur'],
  ['Filipina', 'manila'], ['Vietnam', 'hanoi'], ['Australia', 'canberra'], ['Prancis', 'paris'],
  ['Jerman', 'berlin'], ['Italia', 'roma'], ['Spanyol', 'madrid'], ['Inggris', 'london'],
  ['Mesir', 'kairo'], ['Turki', 'ankara'], ['Rusia', 'moskow'], ['Kanada', 'ottawa']
];

const FUN_QUOTES = [
  ['pantunjenaka', ['Jalan-jalan ke pasar baru,\nJangan lupa membeli kedondong.\nKalau kamu memang rindu,\nBilang aja jangan bengong!', 'Ikan hiu makan tomat,\nI love you so much!', 'Ke warung beli terasi,\nPulangnya ketemu buaya.\nWalau dompet lagi sepi,\nSenyum manis tetap bergaya!']],
  ['pantuncinta', ['Buah semangka buah duren,\nNggak nyangka kamu keren.', 'Pergi ke taman memetik melati,\nMelati dirangkai di dalam nampan.\nSejak pertama melihatmu di hati,\nBayangmu hadir di setiap harapan.']],
  ['pantunnasihat', ['Berakit-rakit ke hulu,\nBerenang-renang ke tepian.\nBersakit-sakit dahulu,\nBersenang-senang kemudian.', 'Air beriak tanda tak dalam,\nAir tenang menghanyutkan.\nIlmu dicari siang dan malam,\nMasa depan cerah menantikan.']],
  ['gombal', ['Kamu tahu bedanya kamu sama WiFi? Kalau WiFi koneksinya kadang putus, kalau aku ke kamu nyambung terus.', 'Kamu punya peta nggak? Aku tersesat di matamu soalnya.', 'Kalau kamu jadi bintang, aku rela jadi langit malam biar selalu nemenin kamu.', 'Cita-citaku dulu jadi dokter, tapi sekarang cuma mau jadi alasan kamu tersenyum.']],
  ['bucin', ['Jarak boleh jauh, tapi notifikasi darimu selalu paling kutunggu.', 'Dari sekian banyak chat masuk, cuma namamu yang bikin senyum sendiri.', 'Selamat pagi buat kamu yang selalu jadi semangatku hari ini.']],
  ['galau', ['Yang paling menyakitkan bukan perpisahan, tapi terbiasa bersama lalu harus belajar sendiri.', 'Kita pernah sedekat nadi, sebelum akhirnya sejauh matahari.', 'Aku baik-baik saja, cuma lagi kangen versi kita yang dulu.']],
  ['sindir', ['Katanya sibuk, tapi story-nya update tiap 5 menit.', 'Jangan terlalu manis di awal kalau ujungnya cuma bikin pahit.', 'Berubah itu wajar, yang aneh itu lupa siapa yang bantu pas lagi susah.']],
  ['bijak', ['Kesuksesan adalah kumpulan dari usaha kecil yang diulang setiap hari.', 'Jangan membandingkan bab 1 hidupmu dengan bab 20 orang lain.', 'Fokus pada hal yang bisa kamu kendalikan, ikhlaskan sisanya.']],
  ['filosofi', ['Air yang lembut mampu melubangi batu karang bukan karena kekuatan, melainkan ketekunan.', 'Kegelapan bukanlah lawan cahaya, ia hanyalah ketiadaan cahaya.', 'Kapal paling aman di pelabuhan, tapi bukan untuk itu kapal dibuat.']],
  ['motivasi', ['Hari ini berat, tapi kamu jauh lebih kuat dari yang kamu kira.', 'Mulai saja dulu dengan apa yang kamu punya, sempurna bisa menyusul.', 'Kegagalan hari ini adalah bahan bakar kemenangan esok hari.']],
  ['jokesbapak', ['Kenapa zombie kalau nyerang bareng-bareng? Kalau sendirian namanya zomblo!', 'Sate apa yang bikin bingung? Sate-lah sekian lama kita berpisah~', 'Ikan apa yang matanya banyak? Ikan teri sekilo!', 'Penyanyi luar negeri yang suka sepedaan? Selena Gowes!']],
  ['tebakreceh', ['Hewan apa yang paling hening? Semut-semut... (sepi banget).', 'Kucing apa yang kuno? Kucinggalan zaman!', 'Sayur apa yang jago nyanyi? Kol-play!', 'Buah apa yang durhaka? Melon Kundang!']],
  ['dare', ['Kirim voice note bilang "Aku ganteng/cantik banget hari ini" ke grup!', 'Ganti foto profil WhatsApp pakai foto paling kocak selama 1 jam!', 'Sebutkan 3 hal yang paling kamu sukai dari orang terakhir yang chat kamu!', 'Kirim stiker paling random yang kamu punya sekarang juga!']],
  ['truth', ['Siapa crush atau orang yang diam-diam kamu kagumi sekarang?', 'Apa kebiasaan paling aneh yang sering kamu lakukan saat sendirian?', 'Pernah pura-pura sibuk demi menghindari chat seseorang? Siapa?', 'Apa ketakutan terbesarmu tahun ini?']],
  ['wouldyourather', ['Pilih bisa terbang tapi cuma setinggi 1 meter, atau bisa menghilang tapi cuma saat merem?', 'Pilih punya uang Rp10 miliar sekarang, atau punya kemampuan mengulang waktu 10 menit sekali sehari?', 'Pilih tidak bisa makan pedas seumur hidup, atau tidak bisa minum es seumur hidup?']],
  ['neverhave', ['Never have I ever ketiduran pas lagi kelas/meeting online.', 'Never have I ever salah kirim pesan ke grup keluarga.', 'Never have I ever pura-pura lupa bawa dompet.', 'Never have I ever baca chat dari notif tanpa buka aplikasinya.']],
  ['paranoia', ['Siapa di grup ini yang paling berpotensi jadi miliarder duluan?', 'Siapa di grup ini yang paling sering ghosting?', 'Siapa di grup ini yang paling jago masak?', 'Siapa di grup ini yang paling sering telat bangun?']],
  ['ceritahoror', ['Malam itu hujan deras. Aku sendirian di kamar kos. Tiba-tiba HP-ku bergetar: foto diriku sedang tidur baru saja terkirim dari nomorku sendiri.', 'Saat bercermin pukul 03.00 pagi, aku tersenyum—tapi bayanganku di cermin tetap menatap datar tanpa senyum.', 'Suara ketukan di jendela lantai 3 terdengar pelan tiga kali... padahal di luar tidak ada balkon.']],
  ['faktaunikfun', ['Gurita memiliki tiga jantung, sembilan otak, dan darah berwarna biru.', 'Madu murni tidak pernah basi bahkan setelah ribuan tahun.', 'Kucing tidak bisa merasakan rasa manis karena kekurangan reseptor pengecap manis.', 'Pisang secara botani termasuk buah beri, sedangkan stroberi bukan.']],
  ['lifehack', ['Taruh sendok kayu di atas panci air mendidih agar air tidak meluap.', 'Gunakan Mode Pesawat saat mengisi daya HP agar pengisian jauh lebih cepat.', 'Simpan baterai di tempat kering bersuhu ruang, bukan di kulkas.']],
  ['pickup', ['Kamu pasti magnet ya? Soalnya tiap dekat kamu, duniaku langsung ketarik.', 'Boleh minta foto kamu? Mau kutunjukin ke teman kalau bidadari itu nyata.', 'Kalau mencintaimu adalah kesalahan, aku rela nggak pernah benar.']],
  ['roast', ['Gaya elit, ekonomi sulit, WiFi tetangga masih jadi favorit.', 'Katanya mau diet mulai besok, tapi "besok"-nya sudah di-reschedule 47 kali.', 'Niatnya buka HP 5 menit sebelum tidur, tahu-tahu sudah azan Subuh.']],
  ['puji', ['Energi positifmu selalu bikin suasana chat jadi jauh lebih hidup!', 'Kamu punya selera humor dan pemikiran yang keren banget.', 'Tetap jadi dirimu yang apa adanya, kamu berharga!']],
  ['doaharian', ['Semoga hari ini segala urusanmu dimudahkan, rezekimu dilancarkan, dan hatimu selalu tenang. Aamiin.', 'Ya Tuhan, jauhkan kami dari rasa malas dan dekatkan kami pada keberkahan hari ini.']],
  ['afirmasi', ['Aku layak mendapatkan kebahagiaan, ketenangan, dan kesuksesan.', 'Hari ini aku memilih fokus pada kemajuan, bukan kesempurnaan.', 'Aku mampu melewati setiap tantangan dengan bijak.']]
];

const quoteCmds = FUN_QUOTES.map(([name, arr]) => F(name, '', () => pick(arr), { noArg: true, desc: `Random ${name}` }));

// Interactive Trivia Games (+6)
const triviaCmds = [
  F('tebakgambar', '', ({ session }) => {
    const [q, a] = pick(TEBAK_GAMBAR);
    session.set(a, { hint: `${a.length} huruf` });
    return `🖼️ *TEBAK GAMBAR EMOJI*\n\n${q}\n\n_Balas jawabanmu dalam 60 detik!_`;
  }, { noArg: true }),
  F('tebaklagu', '', ({ session }) => {
    const [q, a] = pick(TEBAK_LAGU);
    session.set(a, { hint: `${a.length} huruf` });
    return `🎵 *TEBAK JUDUL LAGU*\n\n${q}\n\n_Balas judul lagunya dalam 60 detik!_`;
  }, { noArg: true }),
  F('tebakbendera', '', ({ session }) => {
    const [q, a] = pick(TEBAK_BENDERA);
    session.set(a, { hint: `Huruf depan: ${a[0].toUpperCase()}` });
    return `🏳️ *TEBAK BENDERA NEGARA*\n\nNegara manakah ini? ${q}\n\n_Balas nama negaranya dalam 60 detik!_`;
  }, { noArg: true }),
  F('tebakkimia', '', ({ session }) => {
    const [q, a] = pick(TEBAK_KIMIA);
    session.set(a, { hint: `${a.length} huruf` });
    return `🧪 *TEBAK SENYAWA / UNSUR KIMIA*\n\nApa nama dari rumus *${q}*?\n\n_Balas jawabanmu dalam 60 detik!_`;
  }, { noArg: true }),
  F('tebakhewan', '', ({ session }) => {
    const [q, a] = pick(TEBAK_HEWAN);
    session.set(a, { hint: `Huruf depan: ${a[0].toUpperCase()}` });
    return `🐾 *TEBAK HEWAN*\n\n${q}\n\n_Balas nama hewannya dalam 60 detik!_`;
  }, { noArg: true }),
  F('tebakibukota', '', ({ session }) => {
    const [q, a] = pick(TEBAK_IBU_KOTA);
    session.set(a, { hint: `${a.length} huruf` });
    return `🏛️ *TEBAK IBU KOTA*\n\nApa ibu kota dari negara *${q}*?\n\n_Balas jawabanmu dalam 60 detik!_`;
  }, { noArg: true })
];

// Deterministic Fun Meters (+99 commands -> total 130)
const METER_TOPICS = [
  'keren', 'ganteng', 'cantik', 'pintar', 'jenius', 'rajin', 'malas', 'setia', 'bucin', 'galau',
  'lucu', 'receh', 'sabar', 'emosian', 'beruntung', 'hoki', 'sultan', 'hemat', 'boros', 'kreatif',
  'pemberani', 'penakut', 'jujur', 'misterius', 'karismatik', 'ramah', 'jutek', 'dingin', 'hangat', 'romantis',
  'peka', 'cuek', 'overthinking', 'santuy', 'ambisius', 'disiplin', 'telat', 'ngantuk', 'lapar', 'haus',
  'wibu', 'gamer', 'proplayer', 'noob', 'hacker', 'coder', 'sultanff', 'sultanml', 'anime', 'otaku',
  'Sultan', 'bos', 'pemimpin', 'detektif', 'ilmuwan', 'seniman', 'musisi', 'atlet', 'koki', 'traveler',
  'Sultan2', 'Sultan3', ' Sultan4'.trim(), ' Sultan5'.trim(), 'Sultan6', 'Sultan7', 'Sultan8', 'Sultan9', 'Sultan10', 'Sultan11'
];
const CLEAN_TOPICS = [
  'keren', 'ganteng', 'cantik', 'pintar', 'jenius', 'rajin', 'malas', 'setia', 'bucin', 'galau',
  'lucu', 'receh', 'sabar', 'emosian', 'beruntung', 'hoki', 'sultan', 'hemat', 'boros', 'kreatif',
  'pemberani', 'penakut', 'jujur', 'misterius', 'karismatik', 'ramah', 'jutek', 'dingin', 'hangat', 'romantis',
  'peka', 'cuek', 'overthinking', 'santuy', 'ambisius', 'disiplin', 'seringtelat', 'ngantuk', 'lapar', 'mager',
  'wibu', 'gamer', 'proplayer', 'noob', 'hacker', 'coder', ' Sultanrpg'.trim().toLowerCase(), 'otaku', 'sultananime', 'kolektor',
  ' Sultanvip'.trim().toLowerCase(), 'pemimpin', 'detektif', 'ilmuwan', 'seniman', 'musisi', 'atlet', 'koki', 'traveler', ' Sultanpro'.trim().toLowerCase(),
  'Sultanmax', 'goodlooking', 'humble', 'aesthetic', 'glowing', 'sigma', 'alpha', 'chill', 'vibes', 'legend',
  'mythic', 'immortal', 'Sultanid', 'dermawan', 'penyayang', 'perhatian', 'idealis', 'realistis', 'optimis', 'visioner',
  'elegan', 'berwibawa', 'cekatan', 'teliti', 'tangguh', 'mandiri', 'dewasa', 'ceria', 'energik', 'humoris',
  'puitis', 'melankolis', 'nostalgia', 'petualang', 'strategis', 'analitis', 'logis', 'intuitif', 'Sultanx'
];

const meterCmds = CLEAN_TOPICS.map(topic => F(`seberapa${topic}`, '[nama/@tag]', (t, { m }) => {
  const who = t || `@${getTarget(m).split('@')[0]}`;
  const pct = hash(`${topic}:${who}`) % 101;
  const bar = '█'.repeat(Math.round(pct / 10)) + '░'.repeat(10 - Math.round(pct / 10));
  return `📊 *SEBERAPA ${topic.toUpperCase()}?*\n• Target: ${who}\n• Tingkat: *${pct}%* [${bar}]`;
}, { noArg: true, desc: `Cek tingkat ${topic}` }));

module.exports = [...quoteCmds, ...triviaCmds, ...meterCmds];
