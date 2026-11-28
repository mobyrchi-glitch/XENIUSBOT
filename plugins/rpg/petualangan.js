const { fmt, rand, pick, cooldown, fmtDur, reply } = require('../../lib/util');
const R = require('../../lib/rpg');
const { db } = require('../../lib/database');

const needEnergy = (u, cost) => u.energy >= cost;

// Aktivitas pengumpul sumber daya dengan struktur sama
function gatherCmd({ name, aliases = [], desc, cd, energy, loot, emoji, label }) {
  return {
    name, aliases, category: 'rpg', description: desc,
    async execute({ sock, m }) {
      const u = R.me(m);
      if (!needEnergy(u, energy)) return reply(sock, m, `😫 Energi kurang (butuh ${energy}%, kamu ${u.energy}%). Istirahat atau pakai *.heal*.`);
      const left = cooldown(u, name, cd);
      if (left) return reply(sock, m, `⏳ ${label} lagi dalam *${fmtDur(left)}*.`);
      if (name === 'fish' && R.has(u, 'umpan')) R.take(u, 'umpan');
      u.energy -= energy;
      const got = loot(u);
      const lines = [];
      for (const [item, n] of Object.entries(got.items)) { R.add(u, item, n); lines.push(`+${n} ${R.itemName(item)}`); }
      const coins = Math.round(got.coins * R.petBonus(u));
      u.coins += coins; u.xp += got.xp;
      const lv = R.levelUp(u);
      R.saveDB();
      reply(sock, m, `${emoji} *${label.toUpperCase()}*\n${lines.join('\n') || '_Tidak dapat apa-apa._'}\n💰 +${fmt(coins)} X-Coin  ✨ +${got.xp} XP\n⚡ Energi: ${u.energy}%${lv ? `\n🎉 *LEVEL UP!* Sekarang Lv.${u.level}` : ''}`);
    }
  };
}

const monsters = [
  { n: 'Slime', hp: 40, atk: 5, coin: 80 }, { n: 'Goblin', hp: 70, atk: 9, coin: 140 },
  { n: 'Serigala', hp: 90, atk: 12, coin: 180 }, { n: 'Orc', hp: 140, atk: 18, coin: 260 },
  { n: 'Troll', hp: 220, atk: 25, coin: 400 }
];

function fight(u, mon, hpMult = 1) {
  let mhp = Math.round(mon.hp * hpMult); let php = u.health;
  const atk = R.attack(u), def = R.defense(u);
  let rounds = 0;
  while (mhp > 0 && php > 0 && rounds++ < 30) {
    mhp -= Math.round(atk * (0.7 + Math.random() * 0.6));
    if (mhp <= 0) break;
    php -= Math.max(1, Math.round(mon.atk * hpMult * (0.7 + Math.random() * 0.6)) - Math.floor(def / 2));
  }
  return { win: mhp <= 0, hpLeft: Math.max(0, php) };
}

module.exports = [
  {
    name: 'weekly', category: 'rpg', description: 'Klaim hadiah mingguan',
    async execute({ sock, m }) {
      const u = R.me(m); const left = cooldown(u, 'weekly', 7 * 24 * 3600 * 1000);
      if (left) return reply(sock, m, `⏳ Hadiah mingguan bisa diklaim lagi dalam *${fmtDur(left)}*.`);
      u.coins += 5000; u.xp += 800; R.add(u, 'potion', 2); R.levelUp(u); R.saveDB();
      reply(sock, m, `🎁 *WEEKLY REWARD*\n+5.000 X-Coin, +800 XP, +2 🧪 potion\nLevel: *Lv.${u.level}*`);
    }
  },
  gatherCmd({
    name: 'hunt', aliases: ['berburu'], desc: 'Berburu hewan di hutan', cd: 5 * 60000, energy: 10, emoji: '🏹', label: 'Berburu',
    loot: () => ({ items: { daging: rand(1, 3), ...(Math.random() < 0.5 ? { kulit: rand(1, 2) } : {}) }, coins: rand(80, 220), xp: rand(30, 70) })
  }),
  gatherCmd({
    name: 'mine', aliases: ['tambang'], desc: 'Menambang batu, besi, emas, berlian', cd: 6 * 60000, energy: 15, emoji: '⛏️', label: 'Menambang',
    loot: () => {
      const items = { batu: rand(2, 6) };
      if (Math.random() < 0.5) items.besi = rand(1, 3);
      if (Math.random() < 0.2) items.emas = 1;
      if (Math.random() < 0.05) items.berlian = 1;
      return { items, coins: rand(100, 300), xp: rand(40, 90) };
    }
  }),
  gatherCmd({
    name: 'fish', aliases: ['mancing'], desc: 'Memancing ikan (umpan menambah peluang)', cd: 4 * 60000, energy: 8, emoji: '🎣', label: 'Memancing',
    loot: u => {
      const rare = Math.random() < (R.has(u, 'umpan') ? 0.25 : 0.1);
      return { items: rare ? { ikan_langka: 1 } : { ikan: rand(1, 4) }, coins: rand(50, 160), xp: rand(20, 60) };
    }
  }),
  gatherCmd({
    name: 'chop', aliases: ['tebang'], desc: 'Menebang pohon untuk kayu', cd: 4 * 60000, energy: 8, emoji: '🪓', label: 'Menebang',
    loot: () => ({ items: { kayu: rand(3, 8) }, coins: rand(30, 100), xp: rand(15, 40) })
  }),
  {
    name: 'adventure', aliases: ['petualang', 'adv'], category: 'rpg', description: 'Petualangan acak (hadiah atau kejadian buruk)',
    async execute({ sock, m }) {
      const u = R.me(m);
      if (u.energy < 12) return reply(sock, m, `😫 Energi kurang (butuh 12%).`);
      const left = cooldown(u, 'adventure', 8 * 60000);
      if (left) return reply(sock, m, `⏳ Tunggu *${fmtDur(left)}* untuk petualangan berikutnya.`);
      u.energy -= 12;
      const ev = pick([
        { t: 'Menemukan peti harta karun tua!', c: rand(300, 900), x: 80 },
        { t: 'Menolong pedagang tersesat dan diberi imbalan.', c: rand(150, 400), x: 60 },
        { t: 'Jatuh ke jebakan, kehilangan sebagian uang.', c: -rand(50, 200), x: 15 },
        { t: 'Bertemu peramal di tepi jalan, dapat petuah dan sedikit koin.', c: rand(100, 250), x: 50 }
      ]);
      u.coins = Math.max(0, u.coins + ev.c); u.xp += ev.x; R.levelUp(u); R.saveDB();
      reply(sock, m, `🧭 *PETUALANGAN*\n${ev.t}\n💰 ${ev.c >= 0 ? '+' : ''}${fmt(ev.c)} X-Coin  ✨ +${ev.x} XP`);
    }
  },
  {
    name: 'dungeon', aliases: ['dg'], category: 'rpg', description: 'Masuk dungeon 3 lantai melawan monster',
    async execute({ sock, m }) {
      const u = R.me(m);
      if (u.energy < 20 || u.health < 30) return reply(sock, m, `😫 Butuh energi ≥20% dan HP ≥30. (Energi ${u.energy}%, HP ${u.health}). Pakai *.heal*.`);
      const left = cooldown(u, 'dungeon', 15 * 60000);
      if (left) return reply(sock, m, `⏳ Dungeon baru terbuka lagi dalam *${fmtDur(left)}*.`);
      u.energy -= 20;
      let log = ['🏰 *DUNGEON XENIUS*'], totalCoin = 0, totalXp = 0, cleared = 0;
      for (let floor = 1; floor <= 3; floor++) {
        const mon = pick(monsters.slice(0, Math.min(5, 2 + floor)));
        const r = fight(u, mon);
        u.health = r.hpLeft;
        if (!r.win) { log.push(`Lantai ${floor}: kalah melawan ${mon.n} 💀`); break; }
        cleared++; totalCoin += mon.coin; totalXp += 40 + floor * 20;
        log.push(`Lantai ${floor}: ${mon.n} dikalahkan ✅ (HP ${u.health})`);
      }
      if (u.health <= 0) { u.health = 10; const lost = Math.min(u.coins, 200); u.coins -= lost; log.push(`\n☠️ Pingsan, kehilangan ${fmt(lost)} X-Coin.`); }
      else if (cleared === 3 && Math.random() < 0.4) { R.add(u, 'besi', 3); log.push('\n🎁 Bonus: +3 ⛓️ besi'); }
      totalCoin = Math.round(totalCoin * R.petBonus(u));
      u.coins += totalCoin; u.xp += totalXp; const lv = R.levelUp(u); R.saveDB();
      log.push(`\n💰 +${fmt(totalCoin)}  ✨ +${totalXp} XP  ❤️ HP ${u.health}${lv ? `\n🎉 LEVEL UP! Lv.${u.level}` : ''}`);
      reply(sock, m, log.join('\n'));
    }
  },
  {
    name: 'boss', category: 'rpg', description: 'Lawan boss raksasa (hadiah besar, cooldown 1 jam)',
    async execute({ sock, m }) {
      const u = R.me(m);
      if (u.level < 3) return reply(sock, m, '🔒 Boss terbuka mulai *Level 3*.');
      if (u.energy < 30 || u.health < 50) return reply(sock, m, `😫 Butuh energi ≥30% dan HP ≥50. Pakai *.heal*.`);
      const left = cooldown(u, 'boss', 3600000);
      if (left) return reply(sock, m, `⏳ Boss muncul lagi dalam *${fmtDur(left)}*.`);
      u.energy -= 30;
      const boss = pick([{ n: '🐲 Naga Obsidian', hp: 320, atk: 28, coin: 2500 }, { n: '👹 Raja Orc', hp: 280, atk: 24, coin: 2000 }, { n: '🧟 Lich Kuno', hp: 360, atk: 30, coin: 3000 }]);
      const r = fight(u, boss, 1 + u.level * 0.05);
      u.health = r.hpLeft;
      if (r.win) {
        const c = Math.round(boss.coin * R.petBonus(u)); u.coins += c; u.xp += 400; R.add(u, 'emas', 2);
        if (Math.random() < 0.3) R.add(u, 'telur_pet', 1);
        const lv = R.levelUp(u); R.saveDB();
        return reply(sock, m, `⚔️ *BOSS: ${boss.n}*\n🏆 MENANG!\n💰 +${fmt(c)}  ✨ +400 XP  +2 🥇 emas\n❤️ HP ${u.health}${lv ? `\n🎉 LEVEL UP! Lv.${u.level}` : ''}`);
      }
      u.health = 10; const lost = Math.min(u.coins, 500); u.coins -= lost; R.saveDB();
      reply(sock, m, `⚔️ *BOSS: ${boss.n}*\n💀 KALAH! Kehilangan ${fmt(lost)} X-Coin. Perkuat senjata dengan *.craft* lalu coba lagi.`);
    }
  },
  {
    name: 'heal', aliases: ['obat'], category: 'rpg', description: 'Pulihkan HP & energi dengan potion',
    async execute({ sock, m }) {
      const u = R.me(m);
      if (!R.has(u, 'potion')) return reply(sock, m, '🧪 Kamu tidak punya potion. Beli: *.buy potion* atau *.craft potion*.');
      R.take(u, 'potion'); u.health = Math.min(100, u.health + 60); u.energy = Math.min(100, u.energy + 40); R.saveDB();
      reply(sock, m, `🧪 Potion dipakai. ❤️ HP ${u.health}  ⚡ Energi ${u.energy}%`);
    }
  },
  {
    name: 'gacha', category: 'rpg', description: 'Gacha hadiah acak (500 X-Coin)',
    async execute({ sock, m }) {
      const u = R.me(m);
      if (u.coins < 500) return reply(sock, m, '💸 X-Coin kurang (butuh 500).');
      u.coins -= 500;
      const roll = Math.random();
      let msg;
      if (roll < 0.01) { R.add(u, 'pedang_emas'); msg = '🌟 *LEGENDARIS!* 🔱 pedang emas'; }
      else if (roll < 0.06) { R.add(u, 'berlian', 2); msg = '💜 *EPIK!* +2 💎 berlian'; }
      else if (roll < 0.15) { R.add(u, 'telur_pet'); msg = '💙 *LANGKA!* 🥚 telur pet'; }
      else if (roll < 0.40) { R.add(u, 'emas', 1); msg = '💚 *UNIK!* +1 🥇 emas'; }
      else if (roll < 0.70) { R.add(u, 'potion', 1); msg = '⚪ *BIASA* +1 🧪 potion'; }
      else { const c = rand(100, 450); u.coins += c; msg = `⚪ *BIASA* +${c} X-Coin (zonk 😅)`; }
      R.saveDB();
      reply(sock, m, `🎰 *GACHA XENIUS*\n${msg}\n💰 Sisa: ${fmt(u.coins)}`);
    }
  },
  {
    name: 'inventory', aliases: ['inv', 'tas'], category: 'rpg', description: 'Lihat isi tas & statistik tempur',
    async execute({ sock, m }) {
      const u = R.me(m);
      const items = Object.entries(u.inventory).map(([k, n]) => `• ${R.itemName(k)} ×${n}`);
      reply(sock, m, `🎒 *TAS ${u.name}*\n❤️ HP ${u.health}  ⚡ ${u.energy}%\n⚔️ Serangan ${R.attack(u)}  🛡️ Pertahanan ${R.defense(u)}\n━━━━━━━━━━━━\n${items.join('\n') || '_Kosong_'}`);
    }
  },
  {
    name: 'shop', aliases: ['toko'], category: 'rpg', description: 'Daftar barang toko',
    async execute({ sock, m, prefix }) {
      const list = Object.entries(R.ITEMS).filter(([, v]) => v.buy > 0).map(([k, v]) => `• ${R.itemName(k)} — ${fmt(v.buy)} X-Coin`);
      reply(sock, m, `🏪 *TOKO XENIUS*\n${list.join('\n')}\n\nBeli: *${prefix}buy <item> [jumlah]*\nJual: *${prefix}sell <item> [jumlah|all]*\nResep: *${prefix}craft*`);
    }
  },
  {
    name: 'buy', aliases: ['beli'], category: 'rpg', description: 'Beli barang di toko',
    async execute({ sock, m, args, prefix }) {
      const u = R.me(m); const item = (args[0] || '').toLowerCase(); const n = Math.max(1, Math.min(parseInt(args[1]) || 1, 99));
      const it = R.ITEMS[item];
      if (!it || !it.buy) return reply(sock, m, `⚠️ Barang tidak dijual. Lihat *${prefix}shop*.`);
      const total = it.buy * n;
      if (u.coins < total) return reply(sock, m, `💸 X-Coin kurang. Butuh ${fmt(total)}.`);
      u.coins -= total; R.add(u, item, n); R.saveDB();
      reply(sock, m, `✅ Membeli ${n}× ${R.itemName(item)} seharga ${fmt(total)} X-Coin.`);
    }
  },
  {
    name: 'sell', aliases: ['jual'], category: 'rpg', description: 'Jual barang dari tas',
    async execute({ sock, m, args, prefix }) {
      const u = R.me(m); const item = (args[0] || '').toLowerCase();
      if (!R.ITEMS[item] || !R.has(u, item)) return reply(sock, m, `⚠️ Kamu tidak punya item itu. Cek *${prefix}inventory*.`);
      const n = (args[1] || '').toLowerCase() === 'all' ? u.inventory[item] : Math.max(1, parseInt(args[1]) || 1);
      if (!R.has(u, item, n)) return reply(sock, m, `⚠️ Jumlahmu hanya ${u.inventory[item]}.`);
      const total = R.ITEMS[item].sell * n; R.take(u, item, n); u.coins += total; R.saveDB();
      reply(sock, m, `💰 Menjual ${n}× ${R.itemName(item)} → +${fmt(total)} X-Coin.`);
    }
  },
  {
    name: 'craft', aliases: ['buat'], category: 'rpg', description: 'Meracik senjata, armor, dan potion',
    async execute({ sock, m, args, prefix }) {
      const u = R.me(m); const item = (args[0] || '').toLowerCase();
      if (!R.RECIPES[item]) {
        const list = Object.entries(R.RECIPES).map(([k, r]) => `• ${R.itemName(k)}: ${Object.entries(r).map(([i, n]) => `${n} ${i}`).join(', ')}`);
        return reply(sock, m, `🔨 *RESEP CRAFT*\n${list.join('\n')}\n\nContoh: *${prefix}craft pedang_besi*`);
      }
      const miss = Object.entries(R.RECIPES[item]).filter(([i, n]) => !R.has(u, i, n)).map(([i, n]) => `${n} ${i}`);
      if (miss.length) return reply(sock, m, `⚠️ Bahan kurang: ${miss.join(', ')}`);
      for (const [i, n] of Object.entries(R.RECIPES[item])) R.take(u, i, n);
      R.add(u, item); R.saveDB();
      reply(sock, m, `🔨 Berhasil membuat ${R.itemName(item)}!`);
    }
  },
  {
    name: 'pet', category: 'rpg', description: 'Peliharaan: adopt, feed, info (memberi bonus koin)',
    async execute({ sock, m, args, prefix }) {
      const u = R.me(m); const act = (args[0] || 'info').toLowerCase();
      if (act === 'adopt') {
        if (u.pet) return reply(sock, m, '🐾 Kamu sudah punya pet.');
        const useEgg = R.has(u, 'telur_pet');
        if (!useEgg && u.coins < 2000) return reply(sock, m, '💸 Adopsi butuh 2.000 X-Coin atau 🥚 telur pet.');
        if (useEgg) R.take(u, 'telur_pet'); else u.coins -= 2000;
        u.pet = { type: R.PETS[rand(0, R.PETS.length - 1)], name: args[1] || 'Xeno', level: 1, exp: 0, lastFed: Date.now() };
        R.saveDB(); return reply(sock, m, `🐾 Kamu mengadopsi ${u.pet.type} bernama *${u.pet.name}*!`);
      }
      if (!u.pet) return reply(sock, m, `🐾 Belum punya pet. Adopsi: *${prefix}pet adopt <nama>*`);
      if (act === 'feed') {
        if (!R.has(u, 'daging')) return reply(sock, m, '🍖 Butuh 🍖 daging. Beli: *.buy daging*');
        R.take(u, 'daging'); u.pet.exp += 30; u.pet.lastFed = Date.now();
        if (u.pet.exp >= u.pet.level * 60) { u.pet.exp = 0; u.pet.level++; R.saveDB(); return reply(sock, m, `🎉 ${u.pet.name} naik ke *Lv.${u.pet.level}*! Bonus koin: +${Math.min(50, u.pet.level * 5)}%`); }
        R.saveDB(); return reply(sock, m, `😋 ${u.pet.name} kenyang. EXP ${u.pet.exp}/${u.pet.level * 60}`);
      }
      reply(sock, m, `🐾 *PET KAMU*\n${u.pet.type} — *${u.pet.name}*\nLevel ${u.pet.level}  EXP ${u.pet.exp}/${u.pet.level * 60}\nBonus koin: +${Math.min(50, u.pet.level * 5)}%\nBeri makan: *${prefix}pet feed*`);
    }
  },
  {
    name: 'guild', category: 'rpg', description: 'Guild: create, join, leave, info, list',
    async execute({ sock, m, args, prefix }) {
      const u = R.me(m); const g = R.guilds(); const act = (args[0] || 'info').toLowerCase(); const nm = args.slice(1).join(' ').trim();
      if (act === 'create') {
        if (u.guild) return reply(sock, m, '⚠️ Keluar dulu dari guild lamamu.');
        if (!nm || nm.length > 20) return reply(sock, m, `Contoh: *${prefix}guild create NamaGuild* (maks 20 huruf)`);
        if (g[nm.toLowerCase()]) return reply(sock, m, '⚠️ Nama guild sudah dipakai.');
        if (u.coins < 5000) return reply(sock, m, '💸 Membuat guild butuh 5.000 X-Coin.');
        u.coins -= 5000; g[nm.toLowerCase()] = { name: nm, owner: m.sender, members: [m.sender] }; u.guild = nm.toLowerCase(); R.saveDB();
        return reply(sock, m, `🛡️ Guild *${nm}* berdiri! Ajak teman: *${prefix}guild join ${nm}*`);
      }
      if (act === 'join') {
        if (u.guild) return reply(sock, m, '⚠️ Kamu sudah punya guild.');
        const t = g[nm.toLowerCase()]; if (!t) return reply(sock, m, '⚠️ Guild tidak ditemukan.');
        if (t.members.length >= 20) return reply(sock, m, '⚠️ Guild penuh (maks 20).');
        t.members.push(m.sender); u.guild = nm.toLowerCase(); R.saveDB();
        return reply(sock, m, `✅ Bergabung ke guild *${t.name}*.`);
      }
      if (act === 'leave') {
        if (!u.guild) return reply(sock, m, '⚠️ Kamu tidak punya guild.');
        const t = g[u.guild];
        if (t) { t.members = t.members.filter(x => x !== m.sender); if (!t.members.length) delete g[u.guild]; else if (t.owner === m.sender) t.owner = t.members[0]; }
        u.guild = null; R.saveDB(); return reply(sock, m, '👋 Kamu keluar dari guild.');
      }
      if (act === 'list') {
        const rows = Object.values(g).sort((a, b) => b.members.length - a.members.length).slice(0, 10).map((x, i) => `${i + 1}. ${x.name} (${x.members.length} anggota)`);
        return reply(sock, m, rows.length ? `🛡️ *DAFTAR GUILD*\n${rows.join('\n')}` : 'Belum ada guild.');
      }
      const t = u.guild && g[u.guild];
      if (!t) return reply(sock, m, `🛡️ Kamu belum punya guild.\n${prefix}guild create <nama>\n${prefix}guild join <nama>\n${prefix}guild list`);
      const names = t.members.map(j => (db.users[j]?.name || j.split('@')[0]) + (j === t.owner ? ' 👑' : ''));
      reply(sock, m, `🛡️ *GUILD ${t.name}*\nAnggota (${t.members.length}/20):\n${names.map(n => '• ' + n).join('\n')}`);
    }
  },
  {
    name: 'leaderboard', aliases: ['lb', 'top'], category: 'rpg', description: 'Peringkat pemain (level & XP)',
    async execute({ sock, m }) {
      const rows = Object.values(db.users).sort((a, b) => b.level - a.level || b.xp - a.xp).slice(0, 10);
      const medal = ['🥇', '🥈', '🥉'];
      reply(sock, m, `🏆 *LEADERBOARD XENIUS*\n` + rows.map((u, i) => `${medal[i] || (i + 1) + '.'} ${u.name} — Lv.${u.level} (${fmt(u.xp)} XP)`).join('\n'));
    }
  }
];
