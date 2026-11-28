const { cmd } = require('../../lib/factories');
const { parseDate, HARI, BULAN, fmt } = require('../../lib/utils');
const C = (...a) => cmd('tools', ...a);
const nums = t => t.split(/[\s,;]+/).map(Number).filter(n => Number.isFinite(n));
const need = (n, ex) => a => { if (a.length < n) throw new Error(`Butuh ${n} angka. Contoh: ${ex}`); return a; };
const r2 = n => Math.round(n * 100) / 100;

// ---- Kalkulator aman (tanpa eval) ----
function calc(src) {
  const s = src.toLowerCase().replace(/×/g, '*').replace(/÷/g, '/').replace(/(?<=[\d)\s])x(?=[\d(\s.])/g, '*').replace(/,/g, '.').replace(/\s+/g, '');
  if (s.length > 200) throw new Error('Ekspresi terlalu panjang.');
  const tk = s.match(/\d+\.?\d*|\.\d+|[a-z]+|[-+*/^%()]/g) || [];
  if (tk.join('') !== s) throw new Error('Ada karakter yang tidak dikenali.');
  let i = 0;
  const F = { sqrt: Math.sqrt, sin: x => Math.sin(x * Math.PI / 180), cos: x => Math.cos(x * Math.PI / 180), tan: x => Math.tan(x * Math.PI / 180), log: Math.log10, ln: Math.log, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, exp: Math.exp };
  const K = { pi: Math.PI, e: Math.E };
  const peek = () => tk[i], next = () => tk[i++];
  function expr() { let v = term(); while (peek() === '+' || peek() === '-') v = next() === '+' ? v + term() : v - term(); return v; }
  function term() { let v = pow(); while (['*', '/', 'mod'].includes(peek())) { const o = next(); const r = pow(); v = o === '*' ? v * r : o === '/' ? v / r : v % r; } return v; }
  function pow() { const b = unary(); if (peek() === '^') { next(); return Math.pow(b, pow()); } return b; }
  function unary() { if (peek() === '-') { next(); return -unary(); } if (peek() === '+') { next(); return unary(); } return post(); }
  function post() { let v = prim(); while (peek() === '%') { next(); v /= 100; } return v; }
  function prim() {
    const t = next();
    if (t === undefined) throw new Error('Ekspresi belum lengkap.');
    if (/^[\d.]/.test(t)) return parseFloat(t);
    if (t === '(') { const v = expr(); if (next() !== ')') throw new Error('Kurung tidak seimbang.'); return v; }
    if (K[t] !== undefined) return K[t];
    if (F[t]) { if (next() !== '(') throw new Error(`Fungsi ${t} butuh kurung.`); const v = expr(); if (next() !== ')') throw new Error('Kurung tidak seimbang.'); return F[t](v); }
    throw new Error(`Tidak mengerti: ${t}`);
  }
  // 'mod' ditulis sebagai kata; tokenizer memecahnya jadi huruf, jadi tangani sebelum token
  const v = expr(); if (i < tk.length) throw new Error('Ekspresi tidak valid.');
  if (!Number.isFinite(v)) throw new Error('Hasil tidak terdefinisi.');
  return v;
}

// ---- Terbilang ----
const SAT = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan'];
function terbilang(n) {
  if (n < 10) return SAT[n];
  if (n === 10) return 'sepuluh'; if (n === 11) return 'sebelas';
  if (n < 20) return SAT[n - 10] + ' belas';
  if (n < 100) return SAT[Math.floor(n / 10)] + ' puluh' + (n % 10 ? ' ' + SAT[n % 10] : '');
  if (n < 200) return 'seratus' + (n > 100 ? ' ' + terbilang(n - 100) : '');
  if (n < 1000) return SAT[Math.floor(n / 100)] + ' ratus' + (n % 100 ? ' ' + terbilang(n % 100) : '');
  if (n < 2000) return 'seribu' + (n > 1000 ? ' ' + terbilang(n - 1000) : '');
  for (const [v, w] of [[1e12, 'triliun'], [1e9, 'miliar'], [1e6, 'juta'], [1e3, 'ribu']]) if (n >= v) return terbilang(Math.floor(n / v)) + ' ' + w + (n % v ? ' ' + terbilang(n % v) : '');
}
const ROM = [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']];
const toRoman = n => ROM.reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, '');
const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));

// ---- Satuan ----
const UNITS = {
  panjang: { mm: .001, cm: .01, m: 1, km: 1000, in: .0254, ft: .3048, yd: .9144, mi: 1609.344, nmi: 1852 },
  massa: { mg: 1e-6, g: .001, kg: 1, ton: 1000, oz: .028349523125, lb: .45359237 },
  volume: { ml: .001, l: 1, m3: 1000, gal: 3.785411784, qt: .946352946, cup: .2365882365, tbsp: .01478676478, tsp: .00492892159 },
  kecepatan: { ms: 1, kmh: 1 / 3.6, mph: .44704, knot: .514444 },
  data: { byte: 1, kb: 1024, mb: 1048576, gb: 1073741824, tb: 1099511627776 },
  waktu: { detik: 1, menit: 60, jam: 3600, hari: 86400, minggu: 604800, bulan: 2629746, tahun: 31556952 },
  luas: { cm2: 1e-4, m2: 1, ha: 1e4, km2: 1e6, ft2: .09290304, acre: 4046.8564224 }
};
function convert(v, from, to) {
  from = from.toLowerCase(); to = to.toLowerCase();
  const T = { c: x => x, f: x => (x - 32) * 5 / 9, k: x => x - 273.15 }, FT = { c: x => x, f: x => x * 9 / 5 + 32, k: x => x + 273.15 };
  if (T[from] && T[to] && ['c', 'f', 'k'].includes(from) && ['c', 'f', 'k'].includes(to)) return FT[to](T[from](v));
  for (const cat of Object.values(UNITS)) if (cat[from] !== undefined && cat[to] !== undefined) return v * cat[from] / cat[to];
  throw new Error(`Satuan "${from}" ke "${to}" tidak cocok. Satuan: c f k, ${Object.values(UNITS).map(c => Object.keys(c).join('/')).join(', ')}`);
}
const fnum = n => (Math.abs(n) >= 1e9 || (Math.abs(n) < 1e-4 && n !== 0)) ? n.toExponential(4) : String(Math.round(n * 1e6) / 1e6);
const pair = (a, b) => C(`${a}2${b}`, '<angka>', t => { const v = parseFloat(t.replace(',', '.')); if (isNaN(v)) throw new Error('Masukkan angka.'); return `${fnum(v)} ${a.toUpperCase()} = *${fnum(convert(v, a, b))} ${b.toUpperCase()}*`; }, { desc: `Konversi ${a} ke ${b}` });

const dayDiff = (a, b) => Math.round((b - a) / 86400000);
function ymd(a, b) { let y = b.getUTCFullYear() - a.getUTCFullYear(), m = b.getUTCMonth() - a.getUTCMonth(), d = b.getUTCDate() - a.getUTCDate(); if (d < 0) { m--; d += new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), 0)).getUTCDate(); } if (m < 0) { y--; m += 12; } return { y, m, d }; }
const nowWITA = () => { const n = new Date(Date.now() + 8 * 3600e3); return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate())); };
const TZ = { wib: 'Asia/Jakarta', wita: 'Asia/Makassar', wit: 'Asia/Jayapura', jakarta: 'Asia/Jakarta', tokyo: 'Asia/Tokyo', seoul: 'Asia/Seoul', singapura: 'Asia/Singapore', london: 'Europe/London', paris: 'Europe/Paris', berlin: 'Europe/Berlin', dubai: 'Asia/Dubai', mekkah: 'Asia/Riyadh', sydney: 'Australia/Sydney', ny: 'America/New_York', la: 'America/Los_Angeles', utc: 'UTC' };

module.exports = [
  C('kalkulator', '2+3*(4-1)^2', t => `🧮 ${t}\n= *${fnum(calc(t))}*`, { aliases: ['calc', 'hitung'], desc: 'Kalkulator (+ - * / ^ % sqrt sin cos log pi)' }),
  C('prima', '<angka>', t => { const n = parseInt(t); if (!(n >= 0) || n > 1e12) throw new Error('Masukkan bilangan 0–1.000.000.000.000'); let p = n > 1; for (let i = 2; i * i <= n && p; i++) if (n % i === 0) p = false; return `${fmt(n)} ${p ? '✅ adalah bilangan prima' : '❌ bukan bilangan prima'}`; }, { desc: 'Cek bilangan prima' }),
  C('faktor', '<angka>', t => { let n = parseInt(t); if (!(n > 1) || n > 1e12) throw new Error('Masukkan bilangan 2–1e12'); const o = n, f = []; for (let i = 2; i * i <= n; i++) while (n % i === 0) { f.push(i); n /= i; } if (n > 1) f.push(n); return `${fmt(o)} = ${f.join(' × ')}`; }, { desc: 'Faktorisasi prima' }),
  C('fpb', '<a> <b> ...', t => { const a = need(2, 'fpb 12 18')(nums(t)); return `FPB = *${a.reduce(gcd)}*`; }, { desc: 'Faktor Persekutuan Terbesar' }),
  C('kpk', '<a> <b> ...', t => { const a = need(2, 'kpk 4 6')(nums(t)); return `KPK = *${fmt(a.reduce((x, y) => x / gcd(x, y) * y))}*`; }, { desc: 'Kelipatan Persekutuan Terkecil' }),
  C('faktorial', '<n 0-170>', t => { const n = parseInt(t); if (!(n >= 0 && n <= 170)) throw new Error('n harus 0–170'); let r = 1n; if (n <= 40) { for (let i = 2n; i <= BigInt(n); i++) r *= i; return `${n}! = *${r}*`; } let f = 1; for (let i = 2; i <= n; i++) f *= i; return `${n}! ≈ *${f.toExponential(6)}*`; }, { desc: 'Faktorial' }),
  C('fibonacci', '<n 1-90>', t => { const n = parseInt(t); if (!(n >= 1 && n <= 90)) throw new Error('n harus 1–90'); let a = 0n, b = 1n; const seq = []; for (let i = 0; i < n; i++) { seq.push(a); [a, b] = [b, a + b]; } return `Fibonacci (${n}): ${seq.slice(-15).join(', ')}\nSuku ke-${n} = *${seq[n - 1]}*`; }, { desc: 'Deret Fibonacci' }),
  C('akar', '<angka> [pangkat]', t => { const [x, n = 2] = nums(t); return `ⁿ√ ${x} (n=${n}) = *${fnum(Math.pow(x, 1 / n))}*`; }, { desc: 'Akar pangkat n' }),
  C('persen', '<persen> <dari>', t => { const [p, x] = need(2, 'persen 15 200')(nums(t)); return `${p}% dari ${fmt(x)} = *${fnum(p * x / 100)}*`; }, { desc: 'Hitung persen dari angka' }),
  C('kenaikan', '<awal> <akhir>', t => { const [a, b] = need(2, 'kenaikan 80 100')(nums(t)); if (a === 0) throw new Error('Nilai awal tidak boleh 0'); const p = (b - a) / Math.abs(a) * 100; return `${p >= 0 ? '📈 Naik' : '📉 Turun'} *${r2(Math.abs(p))}%* (dari ${fmt(a)} ke ${fmt(b)})`; }, { desc: 'Persentase naik/turun' }),
  C('roman', '<1-3999>', t => { const n = parseInt(t); if (!(n >= 1 && n <= 3999)) throw new Error('Masukkan 1–3999'); return `${n} = *${toRoman(n)}*`; }, { desc: 'Angka ke Romawi' }),
  C('unroman', '<XIV>', t => { const m = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }, s = t.toUpperCase().trim(); if (!/^[IVXLCDM]+$/.test(s)) throw new Error('Angka Romawi tidak valid'); let r = 0; for (let i = 0; i < s.length; i++) r += m[s[i]] < (m[s[i + 1]] || 0) ? -m[s[i]] : m[s[i]]; if (toRoman(r) !== s) throw new Error('Susunan angka Romawi tidak baku'); return `${s} = *${r}*`; }, { desc: 'Romawi ke angka' }),
  C('terbilang', '<angka>', t => { const n = Math.floor(Number(t.replace(/[.,\s]/g, ''))); if (!(n >= 0) || n >= 1e15) throw new Error('Masukkan angka 0–999 triliun'); const w = n === 0 ? 'nol' : terbilang(n); return `🔤 ${fmt(n)}\n*${w[0].toUpperCase() + w.slice(1)}*`; }, { desc: 'Angka ke kata (Indonesia)' }),
  C('bin2dec', '<biner>', t => { if (!/^[01]+$/.test(t.trim())) throw new Error('Hanya 0 dan 1'); return `${t.trim()} (2) = *${parseInt(t, 2)}* (10)`; }),
  C('dec2bin', '<angka>', t => `${parseInt(t)} (10) = *${(parseInt(t) >>> 0).toString(2)}* (2)`),
  C('dec2hex', '<angka>', t => `${parseInt(t)} (10) = *${(parseInt(t) >>> 0).toString(16).toUpperCase()}* (16)`),
  C('hex2dec', '<hex>', t => { if (!/^[0-9a-f]+$/i.test(t.trim())) throw new Error('Hex tidak valid'); return `${t.trim().toUpperCase()} (16) = *${parseInt(t, 16)}* (10)`; }),
  C('rata', '<angka1> <angka2> ...', t => { const a = need(1, 'rata 80 90 75')(nums(t)); return `Rata-rata (${a.length} data) = *${r2(a.reduce((x, y) => x + y) / a.length)}*\nJumlah = ${r2(a.reduce((x, y) => x + y))}`; }, { desc: 'Rata-rata' }),
  C('median', '<angka...>', t => { const a = need(1, 'median 3 1 2')(nums(t)).sort((x, y) => x - y); const h = Math.floor(a.length / 2); return `Median = *${a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2}*`; }),
  C('modus', '<angka...>', t => { const a = need(1, 'modus 1 2 2 3')(nums(t)); const c = {}; a.forEach(x => c[x] = (c[x] || 0) + 1); const mx = Math.max(...Object.values(c)); return mx === 1 ? 'Tidak ada modus (semua angka muncul sekali).' : `Modus = *${Object.keys(c).filter(k => c[k] === mx).join(', ')}* (muncul ${mx}×)`; }),
  C('sd', '<angka...>', t => { const a = need(2, 'sd 2 4 4 4 5 5 7 9')(nums(t)); const m = a.reduce((x, y) => x + y) / a.length; const v = a.reduce((x, y) => x + (y - m) ** 2, 0); return `Simpangan baku populasi = *${r2(Math.sqrt(v / a.length))}*\nSampel = *${r2(Math.sqrt(v / (a.length - 1)))}*`; }, { desc: 'Simpangan baku' }),
  C('luaslingkaran', '<jari-jari>', t => { const [r] = nums(t); return `Luas = π×r² = *${r2(Math.PI * r * r)}*`; }),
  C('kelilinglingkaran', '<jari-jari>', t => { const [r] = nums(t); return `Keliling = 2πr = *${r2(2 * Math.PI * r)}*`; }),
  C('luassegitiga', '<alas> <tinggi>', t => { const [a, h] = need(2, 'luassegitiga 6 4')(nums(t)); return `Luas = ½×a×t = *${r2(a * h / 2)}*`; }),
  C('volumetabung', '<jari-jari> <tinggi>', t => { const [r, h] = need(2, 'volumetabung 7 10')(nums(t)); return `Volume = πr²t = *${r2(Math.PI * r * r * h)}*`; }),
  C('volumebola', '<jari-jari>', t => { const [r] = nums(t); return `Volume = 4/3πr³ = *${r2(4 / 3 * Math.PI * r ** 3)}*`; }),
  C('pythagoras', '<sisi a> <sisi b> (hipotenusa) atau <c> <a> c=miring', t => { const [a, b] = need(2, 'pythagoras 3 4')(nums(t)); return `Sisi miring = √(a²+b²) = *${r2(Math.hypot(a, b))}*`; }),
  C('kuadrat', '<a> <b> <c>', t => { const [a, b, c] = need(3, 'kuadrat 1 -3 2')(nums(t)); if (a === 0) throw new Error('a tidak boleh 0'); const D = b * b - 4 * a * c; if (D < 0) return `D = ${D} < 0\nTidak ada akar real.`; const x1 = (-b + Math.sqrt(D)) / (2 * a), x2 = (-b - Math.sqrt(D)) / (2 * a); return `D = ${D}\nx₁ = *${r2(x1)}*\nx₂ = *${r2(x2)}*`; }, { desc: 'Akar persamaan kuadrat ax²+bx+c=0' }),
  // Satuan
  C('suhu', '<angka> <c|f|k> [ke]', t => { const [v, u, to] = t.split(/\s+/); const x = parseFloat(v); if (isNaN(x) || !u) throw new Error('Contoh: suhu 100 c'); const src = u.toLowerCase(); const out = ['c', 'f', 'k'].filter(k => k !== src && (!to || k === to.toLowerCase())); return `🌡️ ${x}${src === 'k' ? ' ' : '°'}${src.toUpperCase()}\n${out.map(k => `= *${r2(convert(x, src, k))}${k === 'k' ? ' ' : '°'}${k.toUpperCase()}*`).join('\n')}`; }, { desc: 'Konversi suhu C/F/K' }),
  C('konversi', '<angka> <dari> <ke>  (mis. 5 km mi)', t => { const [v, a, b] = t.split(/\s+/); const x = parseFloat(v); if (isNaN(x) || !a || !b) throw new Error('Contoh: konversi 5 km mi'); return `${fnum(x)} ${a} = *${fnum(convert(x, a, b))} ${b}*`; }, { desc: 'Konversi satuan umum' }),
  C('ukuran', '<angka> <byte|kb|mb|gb|tb> <ke>', t => { const [v, a, b] = t.split(/\s+/); const x = parseFloat(v); if (isNaN(x) || !a || !b) throw new Error('Contoh: ukuran 2048 mb gb'); return `${fnum(x)} ${a.toUpperCase()} = *${fnum(convert(x, a.toLowerCase(), b.toLowerCase()))} ${b.toUpperCase()}*`; }, { desc: 'Konversi ukuran data' }),
  ...[['c','f'],['f','c'],['c','k'],['k','c'],['km','mi'],['mi','km'],['kg','lb'],['lb','kg'],['m','ft'],['ft','m'],['cm','in'],['in','cm'],['l','gal'],['gal','l'],['kmh','mph'],['mph','kmh'],['kmh','ms'],['ms','kmh']].map(([a, b]) => pair(a, b)),
  // Kesehatan
  C('bmi', '<berat kg> <tinggi cm>', t => { const [w, h] = need(2, 'bmi 65 170')(nums(t)); if (w < 2 || h < 50 || h > 250) throw new Error('Nilai tidak masuk akal'); const b = w / ((h / 100) ** 2); const k = b < 18.5 ? 'Kurus' : b < 25 ? 'Normal' : b < 30 ? 'Berat berlebih' : 'Obesitas'; return `⚖️ *BMI*: ${r2(b)} — *${k}*\n_Kategori WHO. BMI tidak membedakan otot dan lemak; konsultasikan ke tenaga kesehatan untuk penilaian akurat._`; }),
  C('bmr', '<l|p> <berat> <tinggi> <umur>', t => { const [g, ...r] = t.split(/\s+/); const [w, h, a] = need(3, 'bmr l 65 170 25')(nums(r.join(' '))); const b = 10 * w + 6.25 * h - 5 * a + (/^l/i.test(g) ? 5 : -161); return `🔥 *BMR* (Mifflin-St Jeor): *${Math.round(b)} kkal/hari*\n_Kalori yang dibakar saat istirahat total._`; }),
  C('kalori', '<l|p> <berat> <tinggi> <umur> <aktivitas 1-5>', t => { const [g, ...r] = t.split(/\s+/); const [w, h, a, act] = need(4, 'kalori l 65 170 25 3')(nums(r.join(' '))); const f = [1.2, 1.375, 1.55, 1.725, 1.9][Math.min(5, Math.max(1, Math.round(act))) - 1]; const b = 10 * w + 6.25 * h - 5 * a + (/^l/i.test(g) ? 5 : -161); return `🍽️ *Kebutuhan kalori harian (TDEE)*: *${Math.round(b * f)} kkal*\nAktivitas 1=sangat ringan … 5=sangat berat.`; }),
  C('beratideal', '<l|p> <tinggi cm>', t => { const [g, h] = t.split(/\s+/); const cm = parseFloat(h); if (!cm) throw new Error('Contoh: beratideal l 170'); const inch = cm / 2.54; return `🎯 Berat ideal (rumus Devine): *${r2((/^l/i.test(g) ? 50 : 45.5) + 2.3 * Math.max(0, inch - 60))} kg*`; }),
  C('air', '<berat kg>', t => { const [w] = nums(t); if (!w) throw new Error('Contoh: air 60'); return `💧 Kebutuhan air perkiraan: *${r2(w * 0.03)}–${r2(w * 0.035)} liter/hari*\n_Naik jika berolahraga atau cuaca panas._`; }),
  // Tanggal
  C('umur', '<dd-mm-yyyy>', t => { const d = parseDate(t); if (!d) throw new Error('Format tanggal: 17-08-1995'); const n = nowWITA(); if (d > n) throw new Error('Tanggal lahir di masa depan.'); const x = ymd(d, n); let nb = new Date(Date.UTC(n.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); if (nb < n) nb = new Date(Date.UTC(n.getUTCFullYear() + 1, d.getUTCMonth(), d.getUTCDate())); return `🎂 Umur: *${x.y} tahun ${x.m} bulan ${x.d} hari*\nTotal ${fmt(dayDiff(d, n))} hari\nUlang tahun berikutnya: ${dayDiff(n, nb)} hari lagi`; }),
  C('hitungmundur', '<dd-mm-yyyy>', t => { const d = parseDate(t); if (!d) throw new Error('Format: 31-12-2026'); const n = dayDiff(nowWITA(), d); return n >= 0 ? `⏳ *${fmt(n)} hari* lagi menuju ${HARI[d.getUTCDay()]}, ${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}` : `📆 Sudah lewat ${fmt(-n)} hari yang lalu.`; }, { aliases: ['countdown'] }),
  C('selisihtanggal', '<tgl1> <tgl2>', t => { const [a, b] = t.split(/\s+/).map(parseDate); if (!a || !b) throw new Error('Contoh: selisihtanggal 01-01-2026 17-08-2026'); const [x, y] = a < b ? [a, b] : [b, a]; const d = ymd(x, y); return `📅 Selisih: *${fmt(dayDiff(x, y))} hari*\n(${d.y} tahun ${d.m} bulan ${d.d} hari)`; }),
  C('hari', '<dd-mm-yyyy>', t => { const d = parseDate(t); if (!d) throw new Error('Format: 17-08-1945'); return `📆 ${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()} jatuh pada hari *${HARI[d.getUTCDay()]}*`; }, { desc: 'Cari nama hari dari tanggal' }),
  C('waktu', '<wib|wita|wit|tokyo|london|ny|Asia/Seoul…>', t => { const z = TZ[t.trim().toLowerCase()] || t.trim(); try { return `🕒 *${z}*\n${new Intl.DateTimeFormat('id-ID', { timeZone: z, dateStyle: 'full', timeStyle: 'medium' }).format(new Date())}`; } catch { throw new Error('Zona waktu tidak dikenal. Contoh: waktu tokyo atau waktu Asia/Seoul'); } }, { aliases: ['jam'], noArg: true, desc: 'Jam di zona waktu dunia' }),
  // Keuangan
  C('cicilan', '<pokok> <bunga %/tahun> <bulan>', t => { const [P, r, n] = need(3, 'cicilan 10000000 12 12')(nums(t)); const i = r / 1200; const pmt = i === 0 ? P / n : P * i / (1 - Math.pow(1 + i, -n)); return `🏦 *Cicilan anuitas*\nPokok Rp${fmt(P)} • ${r}%/thn • ${n} bln\nCicilan: *Rp${fmt(Math.round(pmt))}/bulan*\nTotal bayar: Rp${fmt(Math.round(pmt * n))} (bunga Rp${fmt(Math.round(pmt * n - P))})\n_Perkiraan; bank bisa menambah biaya admin/provisi._`; }),
  C('bunga', '<modal> <bunga %/tahun> <tahun> [kali/tahun]', t => { const [P, r, y, k = 12] = need(3, 'bunga 10000000 6 5')(nums(t)); const A = P * Math.pow(1 + r / 100 / k, k * y); return `📈 *Bunga majemuk*\nModal Rp${fmt(P)} • ${r}%/thn • ${y} thn (${k}×/thn)\nNilai akhir: *Rp${fmt(Math.round(A))}*\nKeuntungan: Rp${fmt(Math.round(A - P))}`; }),
  C('diskon', '<harga> <diskon %>', t => { const [h, d] = need(2, 'diskon 250000 30')(nums(t)); return `🏷️ Harga Rp${fmt(h)} − ${d}%\nHemat: Rp${fmt(Math.round(h * d / 100))}\nBayar: *Rp${fmt(Math.round(h * (1 - d / 100)))}*`; }),
  C('ppn', '<harga> [tarif %=11]', t => { const [h, r = 11] = need(1, 'ppn 100000')(nums(t)); return `🧾 Harga dasar Rp${fmt(h)}\nPPN ${r}%: Rp${fmt(Math.round(h * r / 100))}\nTotal: *Rp${fmt(Math.round(h * (1 + r / 100)))}*\n_Tarif bisa berubah — cek aturan pajak terbaru._`; }),
  C('patungan', '<total> <jumlah orang> [tip %]', t => { const [T, n, tip = 0] = need(2, 'patungan 450000 5 10')(nums(t)); const tot = T * (1 + tip / 100); return `🍻 Total Rp${fmt(T)}${tip ? ` + tip ${tip}%` : ''} = Rp${fmt(Math.round(tot))}\nPer orang (${n}): *Rp${fmt(Math.ceil(tot / n))}*`; }),
  C('ingatkan', '<10s|5m|2h> <pesan>', async (t, { sock, m }) => { const mm = t.match(/^(\d+)\s*(s|m|h)\s+(.+)/i); if (!mm) throw new Error('Contoh: ingatkan 10m minum obat'); const ms = +mm[1] * { s: 1e3, m: 6e4, h: 36e5 }[mm[2].toLowerCase()]; if (ms < 1000 || ms > 6 * 36e5) throw new Error('Rentang 1 detik – 6 jam.'); setTimeout(() => sock.sendMessage(m.chat, { text: `⏰ *PENGINGAT*\n${mm[3]}`, mentions: [m.sender] }, { quoted: m }).catch(() => {}), ms); return `✅ Oke, aku ingatkan ${mm[1]}${mm[2]} lagi.\n_Pengingat hilang jika bot di-restart._`; }, { desc: 'Pengingat sementara (maks 6 jam)' })
];
