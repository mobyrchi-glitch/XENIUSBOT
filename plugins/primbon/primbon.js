const { hash, seeded, todayKey, pick, parseDate, HARI, BULAN } = require('../../lib/utils');

const ZODIAK = [
  ['aries','♈','21 Mar – 19 Apr','Api','Berani, energik, jiwa pemimpin','Mudah emosi dan tidak sabar'],
  ['taurus','♉','20 Apr – 20 Mei','Tanah','Setia, sabar, praktis','Keras kepala dan posesif'],
  ['gemini','♊','21 Mei – 20 Jun','Udara','Cerdas, mudah bergaul, adaptif','Plin-plan dan mudah gelisah'],
  ['cancer','♋','21 Jun – 22 Jul','Air','Penyayang, intuitif, protektif','Moody dan terlalu sensitif'],
  ['leo','♌','23 Jul – 22 Agu','Api','Percaya diri, murah hati, karismatik','Dominan dan haus pujian'],
  ['virgo','♍','23 Agu – 22 Sep','Tanah','Teliti, analitis, rajin','Perfeksionis dan suka mengkritik'],
  ['libra','♎','23 Sep – 22 Okt','Udara','Adil, diplomatis, romantis','Ragu-ragu dan menghindari konflik'],
  ['scorpio','♏','23 Okt – 21 Nov','Air','Gigih, misterius, intens','Pendendam dan mudah cemburu'],
  ['sagitarius','♐','22 Nov – 21 Des','Api','Optimis, petualang, jujur','Ceroboh dan sulit komitmen'],
  ['capricorn','♑','22 Des – 19 Jan','Tanah','Disiplin, ambisius, bertanggung jawab','Kaku dan terlalu gila kerja'],
  ['aquarius','♒','20 Jan – 18 Feb','Udara','Inovatif, mandiri, humanis','Sulit ditebak dan menjaga jarak'],
  ['pisces','♓','19 Feb – 20 Mar','Air','Empatik, kreatif, imajinatif','Mudah terbawa suasana dan suka lari dari masalah']
];
const SHIO = [ // indeks = tahun % 12
  ['monyet','🐵','Cerdik, lincah, penuh akal','Licin dan mudah bosan'],
  ['ayam','🐓','Pekerja keras, teliti, percaya diri','Suka mengkritik dan perfeksionis'],
  ['anjing','🐶','Setia, jujur, protektif','Cemas berlebihan dan keras kepala'],
  ['babi','🐷','Murah hati, tulus, suka bersenang-senang','Naif dan mudah dimanfaatkan'],
  ['tikus','🐭','Cerdas, hemat, mudah beradaptasi','Pelit dan mudah cemas'],
  ['kerbau','🐮','Tekun, sabar, dapat diandalkan','Kaku dan sulit menerima perubahan'],
  ['macan','🐯','Berani, kompetitif, karismatik','Impulsif dan mudah marah'],
  ['kelinci','🐰','Lembut, diplomatis, artistik','Menghindar dari konflik dan terlalu hati-hati'],
  ['naga','🐲','Ambisius, bersemangat, percaya diri','Arogan dan tidak sabar'],
  ['ular','🐍','Bijak, intuitif, anggun','Posesif dan tertutup'],
  ['kuda','🐴','Bebas, energik, ramah','Gelisah dan kurang sabar'],
  ['kambing','🐐','Kalem, kreatif, penyayang','Peragu dan mudah murung']
];
const shioOfYear = y => SHIO[((y % 12) + 12) % 12];
const bar = p => '▰'.repeat(Math.round(p / 10)) + '▱'.repeat(10 - Math.round(p / 10));
const WARNA = ['Merah','Biru','Hijau','Ungu','Kuning','Oranye','Putih','Hitam','Pink','Emas','Perak','Toska'];

const zodiacCmds = ZODIAK.map(z => ({
  name: z[0], category: 'primbon', description: `Sifat & ramalan harian ${z[0]}`,
  async execute({ sock, m }) {
    const r = seeded(`${z[0]}|${todayKey()}`);
    const sc = () => 30 + Math.floor(r() * 71);
    const [c, k, u, s] = [sc(), sc(), sc(), sc()];
    const lucky = 1 + Math.floor(r() * 99);
    const txt = [
      `${z[1]} *${z[0].toUpperCase()}* (${z[2]})`,
      `• Elemen  : ${z[3]}`, `• Kekuatan: ${z[4]}`, `• Kelemahan: ${z[5]}`,
      `━━━━━━━━━━━━━━`,
      `🔮 *Ramalan hari ini* (${todayKey()})`,
      `❤️ Cinta     ${bar(c)} ${c}%`, `💼 Karier    ${bar(k)} ${k}%`,
      `💰 Keuangan  ${bar(u)} ${u}%`, `🩺 Kesehatan ${bar(s)} ${s}%`,
      `🍀 Angka hoki ${lucky} • Warna ${pick(WARNA)}`,
      `_Ramalan hanya hiburan, bukan dasar keputusan hidup._`
    ].join('\n');
    await sock.sendMessage(m.chat, { text: txt }, { quoted: m });
  }
}));

const shioCmds = SHIO.map((z, i) => ({
  name: 'shio' + z[0], category: 'primbon', description: `Karakter shio ${z[0]}`,
  async execute({ sock, m }) {
    const years = []; for (let y = 1948; y <= 2031; y++) if (((y % 12) + 12) % 12 === i) years.push(y);
    await sock.sendMessage(m.chat, { text: [
      `${z[1]} *SHIO ${z[0].toUpperCase()}*`, `• Tahun lahir: ${years.join(', ')}`, `• Karakter : ${z[2]}`, `• Kelemahan: ${z[3]}`,
      `_Catatan: yang lahir Januari–Februari sebelum Imlek masuk shio tahun sebelumnya._`
    ].join('\n') }, { quoted: m });
  }
}));

const PASARAN = ['Legi', 'Pahing', 'Pon', 'Wage', 'Kliwon'];
const NEPTU_HARI = [5, 4, 3, 7, 8, 6, 9]; // Min..Sab
const NEPTU_PAS = [5, 9, 7, 4, 8];
function weton(dt) {
  const days = Math.floor(dt.getTime() / 86400000);
  const hari = dt.getUTCDay();
  const pas = (((days + 3) % 5) + 5) % 5; // 1 Jan 1970 = Kamis Wage
  return { hari: HARI[hari], pasaran: PASARAN[pas], neptu: NEPTU_HARI[hari] + NEPTU_PAS[pas] };
}
const needArg = (cmd, ex) => `Contoh: *${cmd}* ${ex}`;
const out = (sock, m, t, mentions) => sock.sendMessage(m.chat, { text: t, mentions }, { quoted: m });

const misc = [
  { name: 'weton', aliases: ['wetonku'], description: 'Hitung weton & neptu dari tanggal lahir', async execute({ sock, m, text, prefix }) {
    const d = parseDate(text); if (!d) return out(sock, m, needArg(prefix + 'weton', '17-08-1995'));
    const w = weton(d);
    return out(sock, m, `📅 *WETON ${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}*\n• Hari    : ${w.hari}\n• Pasaran : ${w.pasaran}\n• Neptu   : ${w.neptu}\n_Perhitungan memakai siklus pasaran 5 harian standar._`);
  } },
  { name: 'harihoki', description: 'Hari hoki berdasarkan nama/tanggal lahir', async execute({ sock, m, text, prefix }) {
    if (!text) return out(sock, m, needArg(prefix + 'harihoki', 'Budi / 17-08-1995'));
    const h = hash(text); return out(sock, m, `🍀 *HARI HOKI* — ${text}\n• Hari paling hoki : *${HARI[h % 7]}*\n• Hari waspada     : *${HARI[(h >> 3) % 7]}*\n_Hiburan semata._`);
  } },
  { name: 'angkahoki', description: 'Angka hoki hari ini', async execute({ sock, m, text, prefix }) {
    const r = seeded(`${text || m.sender}|angka|${todayKey()}`);
    const nums = Array.from({ length: 5 }, () => 1 + Math.floor(r() * 99));
    return out(sock, m, `🔢 *ANGKA HOKI HARI INI*\n${nums.join('  •  ')}\n_Untuk hiburan, bukan untuk judi._`);
  } },
  { name: 'warnahoki', description: 'Warna hoki hari ini', async execute({ sock, m, text }) {
    const h = hash(`${text || m.sender}|warna|${todayKey()}`); return out(sock, m, `🎨 Warna hoki hari ini: *${WARNA[h % WARNA.length]}*`);
  } },
  { name: 'watak', description: 'Watak berdasarkan nama (hiburan)', async execute({ sock, m, text, prefix }) {
    if (!text) return out(sock, m, needArg(prefix + 'watak', 'Rina'));
    const T = ['Pekerja keras','Setia kawan','Perasa','Pemimpin alami','Pemikir dalam','Mudah akrab','Penuh rencana','Spontan','Kreatif','Tenang','Ambisius','Penyayang'];
    const h = hash(text.toLowerCase()); const a = T[h % T.length], b = T[(h >> 4) % T.length], c = T[(h >> 8) % T.length];
    return out(sock, m, `🧿 *WATAK ${text.toUpperCase()}*\n• ${a}\n• ${b === a ? T[(h + 1) % T.length] : b}\n• ${c}\n_Primbon hiburan, bukan analisis psikologis._`);
  } },
  { name: 'jodoh', aliases: ['kecocokannama'], description: 'Kecocokan dua nama', async execute({ sock, m, text, prefix }) {
    const [a, b] = text.split(/\s*[&+x]\s*|\s+dan\s+/i);
    if (!a || !b) return out(sock, m, needArg(prefix + 'jodoh', 'Andi & Sari'));
    const p = hash([a, b].map(s => s.toLowerCase().trim()).sort().join('|')) % 101;
    return out(sock, m, `💞 *KECOCOKAN*\n${a.trim()} ❤️ ${b.trim()}\n${bar(p)} *${p}%*\n_Hiburan. Hubungan nyata dibangun, bukan dihitung._`);
  } },
  { name: 'kecocokan', description: 'Kecocokan dua zodiak', async execute({ sock, m, args, prefix }) {
    const [a, b] = args.map(x => x.toLowerCase()); const ok = n => ZODIAK.find(z => z[0] === n);
    if (!ok(a) || !ok(b)) return out(sock, m, needArg(prefix + 'kecocokan', 'leo aries'));
    const A = ok(a), B = ok(b); const same = A[3] === B[3];
    const compat = { 'Api|Udara': 85, 'Udara|Api': 85, 'Tanah|Air': 85, 'Air|Tanah': 85 };
    const p = same ? 80 : (compat[`${A[3]}|${B[3]}`] || 55 + hash(a + b) % 15);
    return out(sock, m, `${A[1]} ${A[0]} + ${B[1]} ${B[0]}\nElemen: ${A[3]} & ${B[3]}\n${bar(p)} *${p}%*\n_Perhitungan berdasarkan kecocokan elemen. Hiburan._`);
  } },
  { name: 'rezeki', description: 'Prediksi rezeki hari ini', async execute({ sock, m, text }) {
    const p = hash(`${text || m.sender}|rezeki|${todayKey()}`) % 101;
    return out(sock, m, `💰 *REZEKI HARI INI*\n${bar(p)} *${p}%*\n${p > 66 ? 'Peluang terbuka lebar, jangan ditunda.' : p > 33 ? 'Stabil. Fokus pada yang sudah ada.' : 'Hemat dulu, sabar dulu.'}`);
  } },
  { name: 'artinama', description: 'Tebak makna nama (hiburan)', async execute({ sock, m, text, prefix }) {
    if (!text) return out(sock, m, needArg(prefix + 'artinama', 'Aditya'));
    const A = ['cahaya','keteguhan','kebijaksanaan','keberanian','ketenangan','kesetiaan','harapan','keindahan'];
    const h = hash(text.toLowerCase());
    return out(sock, m, `📖 *${text.toUpperCase()}*\nKesan nama: ${A[h % 8]} dan ${A[(h >> 5) % 8]}.\n_Ini tafsir hiburan, bukan etimologi resmi. Untuk arti sebenarnya cek kamus nama._`);
  } },
  { name: 'ramalanharian', aliases: ['ramalanhariini'], description: 'Ramalan umum hari ini', async execute({ sock, m, text }) {
    const r = seeded(`${text || m.sender}|umum|${todayKey()}`);
    const A = ['Hari ini cocok untuk menyelesaikan urusan yang tertunda.','Dengarkan saran orang terdekat sebelum mengambil keputusan.','Ada kabar baik dari arah yang tidak disangka.','Jaga emosi, jangan balas pesan saat sedang kesal.','Waktu yang bagus untuk belajar hal baru.','Rapikan keuangan, ada pengeluaran kecil yang bocor.'];
    const B = ['Sore hari lebih produktif daripada pagi.','Perbanyak minum air dan istirahat cukup.','Kerja sama membawa hasil lebih baik daripada solo.','Hindari janji yang tidak bisa kamu tepati.'];
    return out(sock, m, `🔮 *RAMALAN HARI INI*
• ${A[Math.floor(r() * A.length)]}
• ${B[Math.floor(r() * B.length)]}
_Hiburan, bukan prediksi nyata._`);
  } },
  { name: 'haribaik', description: 'Hari baik memulai sesuatu', async execute({ sock, m, text }) {
    const r = seeded(`${text || m.sender}|baik|${todayKey()}`);
    const d = new Date(Date.now() + (1 + Math.floor(r() * 6)) * 86400000);
    return out(sock, m, `🗓️ Hari baik terdekat untuk ${text || 'memulai sesuatu'}: *${HARI[d.getUTCDay()]}, ${d.getUTCDate()} ${BULAN[d.getUTCMonth()]}*\n_Hiburan. Persiapan matang lebih menentukan daripada tanggal._`);
  } }
];

module.exports = [...zodiacCmds, ...shioCmds, ...misc];
module.exports.helpers = { ZODIAK, SHIO, shioOfYear, weton };
