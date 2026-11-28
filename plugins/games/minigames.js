const { fmt, rand, pick, reply } = require('../../lib/util');
const { getUser, saveDB } = require('../../lib/database');
const hooks = require('../../lib/hooks');

const TEBAKKATA = [
  ['Hewan berkaki empat yang suka mengeong dan menangkap tikus', 'kucing'], ['Benda untuk menulis dengan tinta di kertas', 'pulpen'],
  ['Ibu kota negara Indonesia', 'jakarta'], ['Buah kuning panjang kesukaan monyet', 'pisang'],
  ['Alat untuk melihat waktu di pergelangan tangan', 'jam tangan'], ['Planet terdekat dari Matahari', 'merkurius'],
  ['Hewan raja hutan', 'singa'], ['Kendaraan roda dua yang dikayuh', 'sepeda'],
  ['Minuman hangat dari seduhan daun, populer di Indonesia', 'teh'], ['Gunung tertinggi di dunia', 'everest']
];
const CAKLONTONG = [
  ['Kenapa orang bule suka naik gunung?', 'karena tidak bisa naik langit'], ['Bulan apa yang paling pendek?', 'februari'],
  ['Apa yang makin diisi makin ringan?', 'balon'], ['Makanan apa yang selalu minta maaf?', 'kolak'],
  ['Hewan apa yang kakinya paling banyak di dunia?', 'kaki seribu'], ['Kota apa yang jauh tapi namanya dekat?', 'depok']
];
const ASAHOTAK = [
  ['Aku punya kota tapi tak punya rumah, punya sungai tapi tak punya air. Apakah aku?', 'peta'],
  ['Semakin banyak diambil, semakin besar aku. Apakah aku?', 'lubang'],
  ['Apa yang naik tapi tidak pernah turun?', 'umur'], ['Punya leher tapi tak punya kepala. Apa itu?', 'botol'],
  ['Apa yang bisa pecah tanpa disentuh?', 'janji'], ['Selalu datang tapi tak pernah tiba. Apa itu?', 'besok']
];

function startQuiz(bank, label, reward, ttl = 60000) {
  return async ({ sock, m }) => {
    if (hooks.getGame(m.chat)) return reply(sock, m, '⚠️ Masih ada soal yang belum terjawab. Ketik *.hint* atau *.nyerah*.');
    const [q, a] = pick(bank);
    hooks.startGame(m.chat, { answer: a, reward, type: 'kuis', hint: a.replace(/[a-z]/gi, (c, i) => (i % 3 === 0 ? c : '_')) }, ttl);
    reply(sock, m, `🧠 *${label}*\n\n${q}\n\n⏱️ ${ttl / 1000} detik  •  🎁 ${reward} X-Coin\nKetik jawabanmu langsung. *.hint* = petunjuk, *.nyerah* = menyerah.`);
  };
}

function mathGame(hard) {
  return async ({ sock, m }) => {
    if (hooks.getGame(m.chat)) return reply(sock, m, '⚠️ Masih ada soal aktif. Ketik *.nyerah* untuk mengakhiri.');
    let q, a;
    if (hard) {
      const x = rand(12, 60), y = rand(12, 40), z = rand(2, 9);
      q = `${x} × ${z} + ${y} × ${z}`; a = (x * z) + (y * z);
    } else {
      const x = rand(1, 50), y = rand(1, 50), op = pick(['+', '-', '×']);
      q = `${x} ${op} ${y}`; a = op === '+' ? x + y : op === '-' ? x - y : x * y;
    }
    const reward = hard ? 600 : 200;
    hooks.startGame(m.chat, { answer: String(a), reward, type: 'math', hint: `Jawaban ${String(a).length} digit` }, hard ? 45000 : 30000);
    reply(sock, m, `🔢 *MATH ${hard ? 'HARD' : 'CHALLENGE'}*\nBerapa hasil dari: *${q}* ?\n⏱️ ${hard ? 45 : 30} detik  •  🎁 ${reward} X-Coin`);
  };
}

function betCheck(u, bet) {
  if (!bet || bet < 10) return 'Taruhan minimal 10 X-Coin.';
  if (bet > u.coins) return `X-Coin kurang (kamu punya ${fmt(u.coins)}).`;
  if (bet > 50000) return 'Taruhan maksimal 50.000 X-Coin.';
  return null;
}

module.exports = [
  { name: 'tebakkata', category: 'games', description: 'Tebak kata dari deskripsi', execute: startQuiz(TEBAKKATA, 'TEBAK KATA', 300) },
  { name: 'caklontong', category: 'games', description: 'Teka-teki gaya Cak Lontong', execute: startQuiz(CAKLONTONG, 'CAK LONTONG', 400) },
  { name: 'asahotak', category: 'games', description: 'Teka-teki asah otak', execute: startQuiz(ASAHOTAK, 'ASAH OTAK', 350) },
  { name: 'math', category: 'games', description: 'Hitung cepat mudah', execute: mathGame(false) },
  { name: 'mathhard', category: 'games', description: 'Hitung cepat sulit', execute: mathGame(true) },
  {
    name: 'tebakangka', aliases: ['tebakan'], category: 'games', description: 'Tebak angka 1-100 (petunjuk lebih besar/kecil)',
    async execute({ sock, m }) {
      if (hooks.getGame(m.chat)) return reply(sock, m, '⚠️ Masih ada game aktif di chat ini.');
      hooks.startGame(m.chat, { answer: String(rand(1, 100)), reward: 500, type: 'angka', hint: 'Angkanya di antara 1 dan 100.' }, 90000);
      reply(sock, m, '🎯 *TEBAK ANGKA*\nAku memilih angka 1–100. Ketik tebakanmu! (90 detik, hadiah 500 X-Coin)');
    }
  },
  {
    name: 'hint', aliases: ['petunjuk'], category: 'games', description: 'Minta petunjuk game aktif',
    async execute({ sock, m }) {
      const g = hooks.getGame(m.chat);
      if (!g) return reply(sock, m, 'Tidak ada game yang sedang berjalan.');
      reply(sock, m, `💡 Petunjuk: \`${g.hint}\``);
    }
  },
  {
    name: 'nyerah', aliases: ['surrender', 'skip'], category: 'games', description: 'Menyerah dan lihat jawaban',
    async execute({ sock, m }) {
      const g = hooks.getGame(m.chat);
      if (!g) return reply(sock, m, 'Tidak ada game yang sedang berjalan.');
      hooks.endGame(m.chat);
      reply(sock, m, `🏳️ Menyerah! Jawabannya: *${g.answer}*`);
    }
  },
  {
    name: 'slot', category: 'games', description: 'Mesin slot (taruhan X-Coin)',
    async execute({ sock, m, args, prefix }) {
      const u = getUser(m.sender); const bet = parseInt(args[0]);
      const err = betCheck(u, bet); if (err) return reply(sock, m, `🎰 ${err}\nContoh: *${prefix}slot 100*`);
      const sym = ['🍒', '🍋', '🍉', '⭐', '💎', '7️⃣'];
      const r = [pick(sym), pick(sym), pick(sym)];
      let mult = 0;
      if (r[0] === r[1] && r[1] === r[2]) mult = r[0] === '7️⃣' ? 10 : r[0] === '💎' ? 6 : 4;
      else if (r[0] === r[1] || r[1] === r[2] || r[0] === r[2]) mult = 1.5;
      const delta = mult ? Math.round(bet * mult) - bet : -bet;
      u.coins += delta; saveDB();
      reply(sock, m, `🎰 *SLOT*\n┃ ${r.join(' ┃ ')} ┃\n${mult ? `🎉 Menang ×${mult}! +${fmt(delta)}` : `😢 Kalah -${fmt(bet)}`}\n💰 Saldo: ${fmt(u.coins)}`);
    }
  },
  {
    name: 'suit', aliases: ['rps'], category: 'games', description: 'Batu-gunting-kertas lawan bot',
    async execute({ sock, m, args, prefix }) {
      const map = { batu: '🪨', gunting: '✂️', kertas: '📄' };
      const me = (args[0] || '').toLowerCase();
      if (!map[me]) return reply(sock, m, `Contoh: *${prefix}suit batu* (batu / gunting / kertas)`);
      const bot = pick(Object.keys(map));
      const win = (me === 'batu' && bot === 'gunting') || (me === 'gunting' && bot === 'kertas') || (me === 'kertas' && bot === 'batu');
      const u = getUser(m.sender);
      let res = 'Seri 🤝';
      if (win) { u.coins += 150; saveDB(); res = 'Kamu menang! 🎉 +150 X-Coin'; } else if (me !== bot) res = 'Kamu kalah 😅';
      reply(sock, m, `${map[me]} vs ${map[bot]}\n${res}`);
    }
  },
  {
    name: 'dadu', aliases: ['dice'], category: 'games', description: 'Lempar dadu; tebak angka untuk bonus',
    async execute({ sock, m, args }) {
      const d = rand(1, 6); const guess = parseInt(args[0]);
      let extra = '';
      if (guess >= 1 && guess <= 6) {
        const u = getUser(m.sender);
        if (guess === d) { u.coins += 300; saveDB(); extra = '\n🎯 Tebakanmu tepat! +300 X-Coin'; } else extra = '\nTebakanmu meleset.';
      }
      reply(sock, m, `🎲 Dadu menunjukkan *${d}*${extra}`);
    }
  },
  {
    name: 'coinflip', aliases: ['cf', 'koin'], category: 'games', description: 'Lempar koin (opsional taruhan)',
    async execute({ sock, m, args, prefix }) {
      const side = (args[0] || '').toLowerCase();
      if (!['kepala', 'ekor'].includes(side)) return reply(sock, m, `Contoh: *${prefix}coinflip kepala 100*`);
      const res = pick(['kepala', 'ekor']); const bet = parseInt(args[1]) || 0;
      let extra = '';
      if (bet) {
        const u = getUser(m.sender); const err = betCheck(u, bet);
        if (err) return reply(sock, m, `🪙 ${err}`);
        u.coins += res === side ? bet : -bet; saveDB();
        extra = `\n${res === side ? '+' : '-'}${fmt(bet)} X-Coin  (saldo ${fmt(u.coins)})`;
      }
      reply(sock, m, `🪙 Hasil: *${res.toUpperCase()}* — ${res === side ? 'Tebakanmu benar! 🎉' : 'Salah 😅'}${extra}`);
    }
  }
];
