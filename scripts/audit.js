// Audit jujur: jumlah perintah NYATA yang terpasang vs target. Jalankan: node scripts/audit.js
const { plugins } = require('../handler');
const T = {
  tools: 120,
  rpg: 85,
  games: 75,
  group: 75,
  cek: 70,
  search: 70,
  anime: 65,
  maker: 65,
  owner: 65,
  fun: 60,
  ai: 55,
  economy: 55,
  islami: 50,
  downloader: 45,
  quotes: 45,
  primbon: 35,
  stalker: 30,
  main: 24
};
const c = {};
for (const p of plugins.values()) c[p.category] = (c[p.category] || 0) + 1;
const allCats = new Set([...Object.keys(T), ...Object.keys(c)]);
let tot = 0, tgt = 0;
console.log('KATEGORI      TARGET  TERPASANG  STATUS');
for (const k of allCats) {
  const t = T[k] || 0;
  const n = c[k] || 0;
  tot += n; tgt += t;
  console.log(`${k.padEnd(13)} ${String(t).padStart(5)}  ${String(n).padStart(8)}   ${n >= t ? 'OK' : n === 0 ? 'BELUM' : `kurang ${t - n}`}`);
}
console.log(`${'TOTAL'.padEnd(13)} ${String(tgt).padStart(5)}  ${String(tot).padStart(8)}`);
const noDesc = [...plugins.values()].filter(p => !p.description).map(p => p.name);
if (noDesc.length) console.log('Tanpa deskripsi:', noDesc.join(', '));
process.exit(0);
