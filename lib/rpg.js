const { getUser, saveDB, db } = require('./database');

// Katalog item: harga beli (0 = tidak dijual), harga jual, bonus serangan
const ITEMS = {
  kayu:        { icon: '🪵', buy: 0,    sell: 20 },
  batu:        { icon: '🪨', buy: 0,    sell: 30 },
  besi:        { icon: '⛓️', buy: 0,    sell: 120 },
  emas:        { icon: '🥇', buy: 0,    sell: 400 },
  berlian:     { icon: '💎', buy: 0,    sell: 1500 },
  ikan:        { icon: '🐟', buy: 0,    sell: 60 },
  ikan_langka: { icon: '🐠', buy: 0,    sell: 500 },
  daging:      { icon: '🍖', buy: 80,   sell: 40 },
  kulit:       { icon: '🟫', buy: 0,    sell: 70 },
  potion:      { icon: '🧪', buy: 300,  sell: 100 },
  umpan:       { icon: '🪱', buy: 50,   sell: 10 },
  pedang_kayu: { icon: '🗡️', buy: 1200, sell: 400,  atk: 8 },
  pedang_besi: { icon: '⚔️', buy: 0,    sell: 2500, atk: 25 },
  pedang_emas: { icon: '🔱', buy: 0,    sell: 9000, atk: 60 },
  armor_kulit: { icon: '🥋', buy: 0,    sell: 1500, def: 15 },
  telur_pet:   { icon: '🥚', buy: 0,    sell: 800 }
};

const RECIPES = {
  pedang_besi: { kayu: 5, besi: 8 },
  pedang_emas: { pedang_besi: 1, emas: 6, berlian: 1 },
  armor_kulit: { kulit: 8, kayu: 3 },
  potion:      { daging: 2, kayu: 1 }
};

const PETS = ['🐶 Anjing', '🐱 Kucing', '🦊 Rubah', '🐉 Naga Mini', '🦅 Elang', '🐺 Serigala'];

function me(m) {
  const u = getUser(m.sender);
  if (m.pushName) u.name = m.pushName;
  // regenerasi energi: +1 tiap 3 menit
  const now = Date.now();
  const last = u.lastEnergy || now;
  const gain = Math.floor((now - last) / 180000);
  if (gain > 0) { u.energy = Math.min(100, u.energy + gain); u.lastEnergy = last + gain * 180000; }
  if (!u.lastEnergy) u.lastEnergy = now;
  return u;
}

const add = (u, item, n = 1) => { u.inventory[item] = (u.inventory[item] || 0) + n; };
const has = (u, item, n = 1) => (u.inventory[item] || 0) >= n;
const take = (u, item, n = 1) => { u.inventory[item] -= n; if (u.inventory[item] <= 0) delete u.inventory[item]; };

function attack(u) {
  let bonus = 0;
  for (const [k, v] of Object.entries(u.inventory)) if (ITEMS[k]?.atk) bonus = Math.max(bonus, ITEMS[k].atk);
  return 10 + u.level * 2 + bonus;
}
function defense(u) {
  let d = 0;
  for (const k of Object.keys(u.inventory)) if (ITEMS[k]?.def) d = Math.max(d, ITEMS[k].def);
  return d + u.level;
}
function petBonus(u) { return u.pet ? 1 + Math.min(0.5, u.pet.level * 0.05) : 1; }

function levelUp(u) {
  let up = false;
  while (u.xp >= u.level * 500) { u.level++; up = true; }
  return up;
}

function itemName(k) { return `${ITEMS[k]?.icon || '📦'} ${k.replace(/_/g, ' ')}`; }

function guilds() { if (!db.guilds) db.guilds = {}; return db.guilds; }

module.exports = { ITEMS, RECIPES, PETS, me, add, has, take, attack, defense, petBonus, levelUp, itemName, guilds, saveDB };
