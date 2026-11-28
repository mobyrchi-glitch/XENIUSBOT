const { hash, todayKey, pick, tag, getTarget } = require('../../lib/utils');

// [kunci, judul, emoji] -> persentase 0-100 (deterministik per orang per hari)
const PCT = [
  ['ganteng','Kadar Ketampanan','😎'],['cantik','Kadar Kecantikan','💃'],['iq','Skor IQ (hiburan)','🧠'],['sultan','Level Sultan','💰'],
  ['wibu','Level Wibu','🎌'],['gamers','Skill Gamers','🎮'],['hoki','Keberuntungan Hari Ini','🍀'],['jomblo','Kadar Kejombloan','💔'],
  ['bucin','Kadar Bucin','🥹'],['imut','Tingkat Imut','🐰'],['lucu','Tingkat Kelucuan','🤣'],['pintar','Kecerdasan Akademik','📚'],
  ['rajin','Kerajinan','💪'],['malas','Kemalasan','🛌'],['pemalu','Tingkat Pemalu','🙈'],['humoris','Selera Humor','😂'],
  ['galak','Tingkat Galak','😾'],['sabar','Kesabaran','🧘'],['baik','Kebaikan Hati','😇'],['sombong','Kadar Sombong','😏'],
  ['bijak','Kebijaksanaan','🦉'],['kaya','Potensi Kaya','🤑'],['hemat','Kehematan','🪙'],['boros','Kadar Boros','💸'],
  ['romantis','Kadar Romantis','🌹'],['setia','Kesetiaan','🔒'],['posesif','Kadar Posesif','🔗'],['cuek','Kadar Cuek','🗿'],
  ['ngegas','Kadar Ngegas','🔥'],['ngantuk','Kadar Ngantuk','😴'],['laper','Kadar Kelaparan','🍜'],['begadang','Potensi Begadang','🌙'],
  ['receh','Kadar Receh','🪙'],['halu','Kadar Halu','☁️'],['drama','Kadar Drama','🎭'],['mood','Mood Hari Ini','🎢'],
  ['energi','Tingkat Energi','⚡'],['stress','Tingkat Stres','😵'],['semangat','Semangat Hari Ini','🔆'],['produktif','Produktivitas','📈'],
  ['kreatif','Kreativitas','🎨'],['nerd','Kadar Nerd','🤓'],['sportif','Sportivitas','🏅'],['atletis','Kebugaran','🏃'],
  ['fashion','Selera Fashion','👗'],['suara','Kualitas Suara','🎤'],['masak','Skill Masak','🍳'],['ngoding','Skill Ngoding','💻'],
  ['mabar','Cocok Diajak Mabar','🕹️'],['noob','Kadar Noob','🐣'],['healing','Butuh Healing','🏝️'],['galau','Kadar Galau','🌧️'],
  ['kepo','Kadar Kepo','🔎'],['gaul','Tingkat Gaul','😎'],['introvert','Kadar Introvert','🏠'],['humble','Kerendahan Hati','🌾'],
  ['narsis','Kadar Narsis','🤳'],['spiritual','Ketenangan Batin','🕊️'],['tepatwaktu','Ketepatan Waktu','⏰'],['pelupa','Kadar Pelupa','🌀']
  
];
const PCT_TIER = [
  'Masih jauh dari kata hebat, tapi tenang, hari esok masih ada.',
  'Lumayan, ada bakat tapi belum diasah.',
  'Di tengah-tengah. Standar, aman, dan tidak ada yang salah dengan itu.',
  'Di atas rata-rata! Pertahankan.',
  'Level dewa. Orang lain cuma bisa melongo.'
];

// [kunci, judul, emoji, daftar label]
const LABEL = [
  ['khodam','Khodam Pendamping','👻',['Macan Putih Wi-Fi 5G','Naga Emas Paket Unlimited','Kucing Oren Berkacamata','Harimau Kantoran','Kuntilanak Ngopi Santai','Genderuwo Rebahan','Burung Hantu Begadang','Kuda Lumping Digital','Ayam Jago Kokoh','Ikan Koi Sultan','Bebek Karet Kosmik','Kodok Meditasi','Elang Hitam Terminal','Sapi Perah Lembur','Singa Laut Kurang Tidur','Kelelawar Cappuccino','Cicak Dinding Bijak','Tikus Berdasi','Gajah Pelupa Password','Ular Sanca Kalem','Rusa Putih Healing','Beruang Madu Santuy','Kancil Jago Ngeles','Panda Rebahan Nasional']],
  ['elemen','Elemen Dasar','🌋',['Api 🔥','Air 💧','Tanah 🪨','Angin 🌪️','Petir ⚡','Es ❄️','Cahaya ✨','Kegelapan 🌑','Kayu 🌳','Logam ⚙️','Racun ☠️','Gravitasi 🪐']],
  ['warna','Warna Aura','🎨',['Merah Menyala','Biru Laut','Hijau Zamrud','Ungu Neon','Kuning Cerah','Oranye Senja','Hitam Pekat','Putih Bersih','Pink Pastel','Toska Tenang','Emas','Perak','Cokelat Hangat','Abu-abu Misterius']],
  ['hewan','Hewan Spiritual','🐾',['Serigala','Elang','Kucing','Rubah','Singa','Lumba-lumba','Burung Hantu','Harimau','Kura-kura','Naga','Gajah','Kupu-kupu','Beruang','Merak']],
  ['karakter','Tipe Karakter Anime','🎭',['Tsundere','Kuudere','Genki','Dandere','Yandere (santai, ya)','Protagonis Sabar','Rival Abadi','Mentor Misterius','Comic Relief','Si Jenius Pendiam']],
  ['mbti','Tipe Kepribadian (gaya MBTI)','🧩',['INTJ','INTP','ENTJ','ENTP','INFJ','INFP','ENFJ','ENFP','ISTJ','ISFJ','ESTJ','ESFJ','ISTP','ISFP','ESTP','ESFP']],
  ['profesi','Profesi Paling Cocok','💼',['Programmer','Dokter','Pengusaha','Penulis','Desainer','Guru','Content Creator','Arsitek','Peneliti','Chef','Pilot','Musisi','Atlet','Detektif','Astronot']],
  ['superpower','Kekuatan Super','🦸',['Menghentikan waktu','Terbang','Membaca pikiran','Tidur kapan saja','Tak terlihat','Super cepat','Bicara dengan hewan','Teleportasi','Mengatur cuaca','Mendadak jago semua mata pelajaran']],
  ['genre','Genre Film Favorit','🎬',['Aksi','Komedi','Horor','Romansa','Fiksi Ilmiah','Fantasi','Drama','Thriller','Animasi','Dokumenter']],
  ['makanan','Makanan Jiwamu','🍽️',['Nasi Goreng','Bakso','Sate','Rendang','Mie Instan','Pizza','Seblak','Soto','Martabak','Ramen','Gado-gado','Es Teh Manis']]
];

const bar = p => '▰'.repeat(Math.round(p / 10)) + '▱'.repeat(10 - Math.round(p / 10));

function makeExec(def, kind) {
  return async function ({ sock, m, args, text, user }) {
    const target = getTarget(m, args) || m.sender;
    const label = target === m.sender && text && !getTarget(m, args) ? text : null;
    const subject = label || tag(target);
    const seedKey = `${label || target}|${def[0]}|${todayKey()}`;
    const h = hash(seedKey);
    let body;
    if (kind === 'pct') {
      const p = h % 101;
      body = `📊 Hasil : *${p}%*\n${bar(p)}\n💬 ${PCT_TIER[Math.min(4, Math.floor(p / 20))]}`;
    } else {
      const arr = def[3];
      body = `✨ Hasil : *${arr[h % arr.length]}*`;
    }
    const out = `${def[2]} *CEK ${def[0].toUpperCase()}*\n_${def[1]}_\n━━━━━━━━━━━━━━\n👤 ${subject}\n${body}\n━━━━━━━━━━━━━━\n_Hasil bersifat hiburan & berubah setiap hari._`;
    await sock.sendMessage(m.chat, { text: out, mentions: label ? [] : [target] }, { quoted: m });
  };
}

module.exports = [
  ...PCT.map(d => ({ name: 'cek' + d[0], category: 'cek', description: `Cek ${d[1]} (reply/mention/nama)`, execute: makeExec(d, 'pct') })),
  ...LABEL.map(d => ({ name: 'cek' + d[0], category: 'cek', description: `Cek ${d[1]}`, execute: makeExec(d, 'label') }))
];
