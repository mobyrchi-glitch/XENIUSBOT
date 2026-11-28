const crypto = require('crypto');
const { cmd } = require('../../lib/factories');
const { fmt, rand, pick, parseDate, HARI, BULAN, fetchJSON } = require('../../lib/utils');
const T = (...a) => cmd('tools', ...a);
const nums = t => t.split(/[\s,;]+/).map(Number).filter(n => Number.isFinite(n));
const r2 = n => Math.round(n * 100) / 100;
const r4 = n => Math.round(n * 10000) / 10000;

// 1. Unit Converter pairs (+80 commands)
const UNIT_CATS = {
  panjang: { mm: 0.001, cm: 0.01, dm: 0.1, m: 1, dam: 10, hm: 100, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344, nmi: 1852 },
  massa: { mg: 1e-6, g: 0.001, ons: 0.1, kg: 1, kuintal: 100, ton: 1000, oz: 0.028349523125, lb: 0.45359237 },
  luas: { mm2: 1e-6, cm2: 1e-4, m2: 1, are: 100, ha: 1e4, km2: 1e6, ft2: 0.09290304, acre: 4046.8564224 },
  volume: { ml: 0.001, cl: 0.01, dl: 0.1, l: 1, m3: 1000, gal: 3.785411784, qt: 0.946352946, pt: 0.473176473, cup: 0.2365882365 },
  waktu: { ms: 0.001, detik: 1, menit: 60, jam: 3600, hari: 86400, minggu: 604800, bulan: 2629746, tahun: 31556952 },
  data: { bit: 0.125, byte: 1, kb: 1024, mb: 1048576, gb: 1073741824, tb: 1099511627776, pb: 1125899906842624 },
  tekanan: { pa: 1, kpa: 1000, mpa: 1e6, bar: 1e5, atm: 101325, psi: 6894.757, torr: 133.322 },
  energi: { j: 1, kj: 1000, mj: 1e6, cal: 4.184, kcal: 4184, wh: 3600, kwh: 3600000, btu: 1055.06 },
  daya: { w: 1, kw: 1000, mw: 1e6, hp: 745.7, ps: 735.49875 },
  sudut: { deg: 1, rad: 57.295779513, grad: 0.9 }
};

function convUnit(v, from, to) {
  for (const cat of Object.values(UNIT_CATS)) {
    if (cat[from] !== undefined && cat[to] !== undefined) return v * cat[from] / cat[to];
  }
  throw new Error(`Konversi ${from} -> ${to} tidak tersedia.`);
}

const PAIRS = [
  ['mm', 'cm'], ['cm', 'mm'], ['cm', 'm'], ['m', 'cm'], ['m', 'km'], ['km', 'm'],
  ['mm', 'in'], ['in', 'mm'], ['yd', 'm'], ['m', 'yd'], ['mi', 'nmi'], ['nmi', 'mi'],
  ['mg', 'g'], ['g', 'mg'], ['g', 'kg'], ['kg', 'g'], ['kg', 'ton'], ['ton', 'kg'],
  ['kg', 'ons'], ['ons', 'kg'], ['kg', 'kuintal'], ['kuintal', 'kg'], ['g', 'oz'], ['oz', 'g'],
  ['m2', 'cm2'], ['cm2', 'm2'], ['m2', 'ha'], ['ha', 'm2'], ['ha', 'km2'], ['km2', 'ha'],
  ['m2', 'ft2'], ['ft2', 'm2'], ['ha', 'acre'], ['acre', 'ha'],
  ['ml', 'l'], ['l', 'ml'], ['l', 'm3'], ['m3', 'l'], ['ml', 'cup'], ['cup', 'ml'],
  ['detik', 'menit'], ['menit', 'detik'], ['menit', 'jam'], ['jam', 'menit'], ['jam', 'hari'], ['hari', 'jam'],
  ['hari', 'minggu'], ['minggu', 'hari'], ['hari', 'tahun'], ['tahun', 'hari'],
  ['byte', 'kb'], ['kb', 'byte'], ['kb', 'mb'], ['mb', 'kb'], ['mb', 'gb'], ['gb', 'mb'], ['gb', 'tb'], ['tb', 'gb'],
  ['pa', 'kpa'], ['kpa', 'pa'], ['bar', 'psi'], ['psi', 'bar'], ['atm', 'kpa'], ['kpa', 'atm'],
  ['j', 'kj'], ['kj', 'j'], ['cal', 'j'], ['j', 'cal'], ['kcal', 'kj'], ['kj', 'kcal'], ['kwh', 'mj'], ['mj', 'kwh'],
  ['w', 'kw'], ['kw', 'w'], ['hp', 'kw'], ['kw', 'hp'], ['hp', 'w'], ['w', 'hp'],
  ['deg', 'rad'], ['rad', 'deg']
];

const pairCmds = PAIRS.map(([a, b]) => T(`${a}to${b}`, '<angka>', t => {
  const v = parseFloat(t.replace(',', '.'));
  if (!Number.isFinite(v)) throw new Error(`Contoh: ${a}to${b} 10`);
  const res = convUnit(v, a, b);
  return `🔄 ${v} ${a.toUpperCase()} = *${Number(res.toPrecision(7))} ${b.toUpperCase()}*`;
}, { desc: `Konversi ${a.toUpperCase()} ke ${b.toUpperCase()}` }));

// 2. Engineering, Math, Physics, Chemistry, Finance, Dev & Text Tools (+100 commands)
const extraTools = [
  // Geometry
  T('luaspersegi', '<sisi>', t => { const [s] = nums(t); return `Luas persegi = *${r2(s * s)}*`; }),
  T('kelilingpersegi', '<sisi>', t => { const [s] = nums(t); return `Keliling persegi = *${r2(4 * s)}*`; }),
  T('luaspersegipanjang', '<panjang> <lebar>', t => { const [p, l] = nums(t); return `Luas = *${r2(p * l)}*`; }),
  T('kelilingpersegipanjang', '<panjang> <lebar>', t => { const [p, l] = nums(t); return `Keliling = *${r2(2 * (p + l))}*`; }),
  T('luastrapesium', '<sisi_atas> <sisi_bawah> <tinggi>', t => { const [a, b, h] = nums(t); return `Luas trapesium = *${r2(0.5 * (a + b) * h)}*`; }),
  T('luasjajargenjang', '<alas> <tinggi>', t => { const [a, h] = nums(t); return `Luas jajargenjang = *${r2(a * h)}*`; }),
  T('luasbelahketupat', '<d1> <d2>', t => { const [d1, d2] = nums(t); return `Luas belah ketupat = *${r2(0.5 * d1 * d2)}*`; }),
  T('volumekubus', '<sisi>', t => { const [s] = nums(t); return `Volume kubus = *${r2(s ** 3)}*`; }),
  T('luaskubus', '<sisi>', t => { const [s] = nums(t); return `Luas permukaan kubus = *${r2(6 * s * s)}*`; }),
  T('volumebalok', '<p> <l> <t>', t => { const [p, l, h] = nums(t); return `Volume balok = *${r2(p * l * h)}*`; }),
  T('luasbalok', '<p> <l> <t>', t => { const [p, l, h] = nums(t); return `Luas permukaan balok = *${r2(2 * (p * l + p * h + l * h))}*`; }),
  T('volumekerucut', '<jari_jari> <tinggi>', t => { const [r, h] = nums(t); return `Volume kerucut = *${r2((1 / 3) * Math.PI * r * r * h)}*`; }),
  T('volumelimas', '<luas_alas> <tinggi>', t => { const [la, h] = nums(t); return `Volume limas = *${r2((1 / 3) * la * h)}*`; }),
  T('luasbola', '<jari_jari>', t => { const [r] = nums(t); return `Luas permukaan bola = *${r2(4 * Math.PI * r * r)}*`; }),
  T('luastabung', '<jari_jari> <tinggi>', t => { const [r, h] = nums(t); return `Luas permukaan tabung = *${r2(2 * Math.PI * r * (r + h))}*`; }),

  // Algebra & Number Theory
  T('permutasi', '<n> <r>', t => { const [n, r] = nums(t); if (n < r || n < 0 || r < 0 || n > 170) throw new Error('Syarat: 0 <= r <= n <= 170'); let res = 1; for (let i = 0; i < r; i++) res *= (n - i); return `P(${n}, ${r}) = *${fmt(res)}*`; }),
  T('kombinasi', '<n> <r>', t => { const [n, r] = nums(t); if (n < r || n < 0 || r < 0 || n > 170) throw new Error('Syarat: 0 <= r <= n <= 170'); const k = Math.min(r, n - r); let res = 1; for (let i = 1; i <= k; i++) res = res * (n - i + 1) / i; return `C(${n}, ${r}) = *${fmt(Math.round(res))}*`; }),
  T('aritmatika', '<a1> <beda> <n>', t => { const [a, d, n] = nums(t); const un = a + (n - 1) * d; const sn = (n / 2) * (2 * a + (n - 1) * d); return `Barisan Aritmatika:\n• Suku ke-${n} (Un) = *${r2(un)}*\n• Jumlah ${n} suku (Sn) = *${r2(sn)}*`; }),
  T('geometri', '<a1> <rasio> <n>', t => { const [a, r, n] = nums(t); const un = a * Math.pow(r, n - 1); const sn = r === 1 ? a * n : a * (Math.pow(r, n) - 1) / (r - 1); return `Barisan Geometri:\n• Suku ke-${n} (Un) = *${r4(un)}*\n• Jumlah ${n} suku (Sn) = *${r4(sn)}*`; }),
  T('logaritma', '<basis> <angka>', t => { const [b, x] = nums(t); if (b <= 0 || b === 1 || x <= 0) throw new Error('Basis > 0 (!=1) dan angka > 0'); return `log_${b}(${x}) = *${r4(Math.log(x) / Math.log(b))}*`; }),
  T('pangkat', '<basis> <eksponen>', t => { const [a, b] = nums(t); return `${a}^${b} = *${Math.pow(a, b)}*`; }),
  T('modulo', '<a> <b>', t => { const [a, b] = nums(t); if (b === 0) throw new Error('Pembagi tidak boleh 0'); return `${a} mod ${b} = *${a % b}*`; }),
  T('jarak2d', '<x1> <y1> <x2> <y2>', t => { const [x1, y1, x2, y2] = nums(t); return `Jarak Euclidean = *${r4(Math.hypot(x2 - x1, y2 - y1))}*`; }),
  T('gradien', '<x1> <y1> <x2> <y2>', t => { const [x1, y1, x2, y2] = nums(t); if (x2 === x1) return 'Gradien tak terdefinisi (garis vertikal)'; return `Gradien (m) = *${r4((y2 - y1) / (x2 - x1))}*`; }),
  T('diskriminan', '<a> <b> <c>', t => { const [a, b, c] = nums(t); return `Diskriminan D = b² - 4ac = *${r2(b * b - 4 * a * c)}*`; }),
  T('sinus', '<derajat>', t => { const [d] = nums(t); return `sin(${d}°) = *${r4(Math.sin(d * Math.PI / 180))}*`; }),
  T('cosinus', '<derajat>', t => { const [d] = nums(t); return `cos(${d}°) = *${r4(Math.cos(d * Math.PI / 180))}*`; }),
  T('tangen', '<derajat>', t => { const [d] = nums(t); return `tan(${d}°) = *${r4(Math.tan(d * Math.PI / 180))}*`; }),
  T('varians', '<angka1> <angka2> ...', t => { const a = nums(t); if (a.length < 2) throw new Error('Minimal 2 angka'); const m = a.reduce((x, y) => x + y, 0) / a.length; const v = a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length; return `Varians populasi = *${r4(v)}*`; }),
  T('minmax', '<angka1> <angka2> ...', t => { const a = nums(t); if (!a.length) throw new Error('Masukkan deret angka'); return `Min: *${Math.min(...a)}* | Max: *${Math.max(...a)}* | Range: *${Math.max(...a) - Math.min(...a)}*`; }),

  // Physics & Automotive Engineering
  T('kecepatan', '<jarak_km> <waktu_jam>', t => { const [s, w] = nums(t); if (!w) throw new Error('Waktu > 0'); return `Kecepatan = *${r2(s / w)} km/jam* (${r2((s / w) / 3.6)} m/s)`; }),
  T('jaraktempuh', '<kecepatan_kmh> <waktu_jam>', t => { const [v, w] = nums(t); return `Jarak tempuh = *${r2(v * w)} km*`; }),
  T('waktutempuh', '<jarak_km> <kecepatan_kmh>', t => { const [s, v] = nums(t); if (!v) throw new Error('Kecepatan > 0'); const h = s / v; return `Waktu tempuh = *${r2(h)} jam* (${Math.round(h * 60)} menit)`; }),
  T('gaya', '<massa_kg> <percepatan_ms2>', t => { const [m, a] = nums(t); return `Gaya F = m × a = *${r2(m * a)} Newton*`; }),
  T('energikinetik', '<massa_kg> <kecepatan_ms>', t => { const [m, v] = nums(t); return `Energi Kinetik Ek = ½mv² = *${r2(0.5 * m * v * v)} Joule*`; }),
  T('energipotensial', '<massa_kg> <tinggi_m>', t => { const [m, h] = nums(t); return `Energi Potensial Ep = mgh = *${r2(m * 9.81 * h)} Joule*`; }),
  T('tekanan', '<gaya_N> <luas_m2>', t => { const [f, a] = nums(t); if (!a) throw new Error('Luas > 0'); return `Tekanan P = F/A = *${r2(f / a)} Pa*`; }),
  T('massajenis', '<massa_kg> <volume_m3>', t => { const [m, v] = nums(t); if (!v) throw new Error('Volume > 0'); return `Massa jenis ρ = *${r2(m / v)} kg/m³*`; }),
  T('hukumohm', '<arus_A> <hambatan_Ohm>', t => { const [i, r] = nums(t); return `Tegangan V = I × R = *${r2(i * r)} Volt*`; }),
  T('dayalistrik', '<tegangan_V> <arus_A>', t => { const [v, i] = nums(t); return `Daya listrik P = V × I = *${r2(v * i)} Watt*`; }),
  T('biayalistrik', '<watt> <jam_per_hari> [tarif=1445]', t => { const [w, h, tr = 1445] = nums(t); const kwhBln = (w * h * 30) / 1000; return `Pemakaian: *${r2(kwhBln)} kWh/bulan*\nEstimasi biaya (Rp${fmt(tr)}/kWh): *Rp${fmt(Math.round(kwhBln * tr))}/bulan*`; }),
  T('torsi', '<daya_HP> <rpm>', t => { const [hp, rpm] = nums(t); if (!rpm) throw new Error('RPM > 0'); const nm = (hp * 745.7 * 60) / (2 * Math.PI * rpm); return `Torsi mesin ≈ *${r2(nm)} Nm* pada ${rpm} RPM`; }),
  T('rasio_gigi', '<rpm_mesin> <rasio_gigi> <final_drive> <diameter_ban_inci>', t => {
    const [rpm, gr, fd, dIn] = nums(t);
    if (!gr || !fd || !dIn) throw new Error('Contoh: rasio_gigi 3000 1.5 4.1 24');
    const wheelRpm = rpm / (gr * fd);
    const circM = (dIn * 0.0254) * Math.PI;
    const kmh = (wheelRpm * circM * 60) / 1000;
    return `⚙️ Kecepatan teoretis: *${r2(kmh)} km/jam* (Roda: ${r2(wheelRpm)} RPM)`;
  }),
  T('konsumsibbm', '<jarak_km> <liter_bbm>', t => { const [km, l] = nums(t); if (!l) throw new Error('Liter > 0'); return `⛽ Efisiensi BBM: *${r2(km / l)} km/liter* (${r2((l / km) * 100)} L/100km)`; }),
  T('kalor', '<massa_kg> <kalor_jenis> <delta_T>', t => { const [m, c, dt] = nums(t); return `Kalor Q = m·c·ΔT = *${fmt(r2(m * c * dt))} Joule*`; }),
  T('frekuensi', '<periode_detik>', t => { const [T0] = nums(t); if (!T0) throw new Error('Periode > 0'); return `Frekuensi f = 1/T = *${r4(1 / T0)} Hz*`; }),
  T('panjanggelombang', '<cepat_rambat_ms> <frekuensi_Hz>', t => { const [v, f] = nums(t); if (!f) throw new Error('Frekuensi > 0'); return `Panjang gelombang λ = *${r4(v / f)} meter*`; }),

  // Chemistry & Science
  T('molaritas', '<mol> <volume_liter>', t => { const [n, v] = nums(t); if (!v) throw new Error('Volume > 0'); return `Molaritas M = *${r4(n / v)} M*`; }),
  T('ph', '<konsentrasi_H+>', t => { const [h] = nums(t); if (h <= 0) throw new Error('[H+] > 0'); const p = -Math.log10(h); return `pH = *${r2(p)}* (${p < 7 ? 'Asam' : p > 7 ? 'Basa' : 'Netral'})`; }),
  T('unsur', '<simbol/nomor atom>', t => {
    const EL = { h: '1 - Hidrogen (H)', he: '2 - Helium (He)', li: '3 - Litium (Li)', c: '6 - Karbon (C)', n: '7 - Nitrogen (N)', o: '8 - Oksigen (O)', na: '11 - Natrium (Na)', mg: '12 - Magnesium (Mg)', al: '13 - Aluminium (Al)', si: '14 - Silikon (Si)', p: '15 - Fosfor (P)', s: '16 - Belerang (S)', cl: '17 - Klorin (Cl)', k: '19 - Kalium (K)', ca: '20 - Kalsium (Ca)', fe: '26 - Besi (Fe)', cu: '29 - Tembaga (Cu)', zn: '30 - Seng (Zn)', ag: '47 - Perak (Ag)', au: '79 - Emas (Au)', hg: '80 - Raksa (Hg)', pb: '82 - Timbal (Pb)', u: '92 - Uranium (U)' };
    const k = t.trim().toLowerCase();
    return EL[k] ? `⚛️ Unsur: *${EL[k]}*` : 'Simbol unsur umum: H, He, Li, C, N, O, Na, Mg, Al, Si, P, S, Cl, K, Ca, Fe, Cu, Zn, Ag, Au, Hg, Pb, U';
  }),

  // Finance & Business
  T('roi', '<keuntungan_bersih> <modal_investasi>', t => { const [p, c] = nums(t); if (!c) throw new Error('Modal > 0'); return `📊 ROI = *${r2((p / c) * 100)}%*`; }),
  T('margin', '<harga_jual> <harga_modal>', t => { const [s, c] = nums(t); if (!s) throw new Error('Harga jual > 0'); const profit = s - c; return `💰 Profit: Rp${fmt(profit)}\n• Margin: *${r2((profit / s) * 100)}%*\n• Markup: *${r2((profit / c) * 100)}%*`; }),
  T('bep', '<biaya_tetap> <harga_jual_unit> <biaya_variabel_unit>', t => { const [fc, p, vc] = nums(t); if (p <= vc) throw new Error('Harga jual harus > biaya variabel'); const u = Math.ceil(fc / (p - vc)); return `⚖️ Break-Even Point (BEP):\n• *${fmt(u)} unit*\n• Omzet BEP: *Rp${fmt(u * p)}*`; }),
  T('zakatmaal', '<total_harta_rupiah>', t => { const [h] = nums(t); const nisab = 85 * 1400000; return h >= nisab ? `🕌 Harta Rp${fmt(h)} telah mencapai nisab.\nZakat Maal (2,5%): *Rp${fmt(Math.round(h * 0.025))}*` : `🕌 Harta Rp${fmt(h)} belum mencapai nisab (~Rp${fmt(nisab)}).`; }),
  T('zakatemas', '<gram_emas> [harga_per_gram=1400000]', t => { const [g, p = 1400000] = nums(t); return g >= 85 ? `🪙 Emas ${g}g >= 85g (nisab).\nZakat (2,5%): *${r2(g * 0.025)} gram* (≈ Rp${fmt(Math.round(g * 0.025 * p))})` : `🪙 Emas ${g}g belum mencapai nisab 85 gram.`; }),
  T('pph21', '<gaji_bulanan>', t => {
    const [g] = nums(t); const thn = g * 12; const ptkp = 54000000;
    const pkp = Math.max(0, thn - ptkp);
    const tax = pkp <= 60000000 ? pkp * 0.05 : 3000000 + (pkp - 60000000) * 0.15;
    return `🧾 Estimasi PPh 21 (TK/0):\n• Penghasilan tahunan: Rp${fmt(thn)}\n• PKP: Rp${fmt(pkp)}\n• Pajak/tahun: *Rp${fmt(Math.round(tax))}* (≈ Rp${fmt(Math.round(tax / 12))}/bln)`;
  }),
  T('tip', '<tagihan> <persen_tip>', t => { const [b, p] = nums(t); const tip = b * p / 100; return `💵 Tip (${p}%): Rp${fmt(Math.round(tip))}\nTotal bayar: *Rp${fmt(Math.round(b + tip))}*`; }),
  T('kursidr', '<jumlah_usd>', t => { const [u] = nums(t); return `💵 $${fmt(u)} ≈ *Rp${fmt(Math.round(u * 16200))}* (asumsi kurs Rp16.200)`; }),

  // Developer, Network, Encoding & Text Tools
  T('hex2rgb', '<#RRGGBB>', t => { const m = t.trim().replace(/^#/, ''); if (!/^[0-9a-f]{6}$/i.test(m)) throw new Error('Contoh: hex2rgb #8B5CF6'); const n = parseInt(m, 16); return `🎨 #${m.toUpperCase()} = *rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})*`; }),
  T('rgb2hex', '<r> <g> <b>', t => { const [r, g, b] = nums(t).map(v => Math.max(0, Math.min(255, Math.round(v)))); return `🎨 rgb(${r}, ${g}, ${b}) = *#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()}*`; }),
  T('epoch', '[detik_unix]', t => { if (!t.trim()) return `⏱️ Unix Timestamp sekarang: *${Math.floor(Date.now() / 1000)}*`; const n = Number(t.trim()); const ms = n > 1e11 ? n : n * 1000; return `📅 ${n} = *${new Date(ms).toISOString()}*`; }, { noArg: true }),
  T('jsonformat', '<json_string>', t => { const o = JSON.parse(t); return '```json\n' + JSON.stringify(o, null, 2).slice(0, 3500) + '\n```'; }),
  T('jsonminify', '<json_string>', t => JSON.stringify(JSON.parse(t))),
  T('jwtdecode', '<token_jwt>', t => {
    const p = t.trim().split('.'); if (p.length < 2) throw new Error('Token JWT tidak valid');
    const dec = s => JSON.stringify(JSON.parse(Buffer.from(s, 'base64url').toString('utf8')), null, 2);
    return `🔑 *JWT DECODED*\nHeader:\n${dec(p[0])}\n\nPayload:\n${dec(p[1])}`;
  }),
  T('chmod', '<3_digit_oktal>', t => {
    const s = t.trim(); if (!/^[0-7]{3}$/.test(s)) throw new Error('Contoh: chmod 755');
    const M = ['---', '--x', '-w-', '-wx', 'r--', 'r-x', 'rw-', 'rwx'];
    return `🔐 chmod ${s} = *${[...s].map(d => M[+d]).join('')}* (Owner: ${M[+s[0]]}, Group: ${M[+s[1]]}, Public: ${M[+s[2]]})`;
  }),
  T('httpstatus', '<kode>', t => {
    const S = { 200: 'OK - Sukses', 201: 'Created - Berhasil dibuat', 204: 'No Content', 301: 'Moved Permanently', 302: 'Found / Redirect', 400: 'Bad Request - Permintaan salah', 401: 'Unauthorized - Butuh autentikasi', 403: 'Forbidden - Akses ditolak', 404: 'Not Found - Tidak ditemukan', 408: 'Request Timeout', 429: 'Too Many Requests - Rate limit', 500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout' };
    const c = parseInt(t); return S[c] ? `🌐 HTTP *${c}*: ${S[c]}` : 'Kode HTTP umum: 200, 201, 301, 302, 400, 401, 403, 404, 429, 500, 502, 503';
  }),
  T('portinfo', '<nomor_port>', t => {
    const P = { 21: 'FTP', 22: 'SSH', 25: 'SMTP', 53: 'DNS', 80: 'HTTP', 110: 'POP3', 143: 'IMAP', 443: 'HTTPS', 3000: 'Node.js / Dev Server', 3306: 'MySQL', 5432: 'PostgreSQL', 6379: 'Redis', 8080: 'HTTP Proxy / Alt', 25565: 'Minecraft Server', 27017: 'MongoDB' };
    const p = parseInt(t); return P[p] ? `🔌 Port *${p}*: ${P[p]}` : `🔌 Port ${p}: Port kustom / tidak terdaftar di daftar umum.`;
  }),
  T('subnet', '<cidr 1-32>', t => {
    const c = parseInt(t.replace('/', '')); if (!(c >= 1 && c <= 32)) throw new Error('Masukkan CIDR 1-32, mis. 24');
    const hosts = c >= 31 ? (c === 32 ? 1 : 2) : Math.pow(2, 32 - c) - 2;
    const mask = (0xffffffff << (32 - c)) >>> 0;
    const oct = [24, 16, 8, 0].map(s => (mask >>> s) & 255).join('.');
    return `🌐 */${c}*\n• Netmask: *${oct}*\n• Usable Hosts: *${fmt(hosts)}*`;
  }),
  T('macgen', '', () => `🖧 MAC Acak: \`${Array.from({ length: 6 }, () => rand(0, 255).toString(16).padStart(2, '0')).join(':').toUpperCase()}\``, { noArg: true }),
  T('ipv4gen', '', () => `🌐 IPv4 Acak: \`${[rand(11, 223), rand(0, 255), rand(0, 255), rand(1, 254)].join('.')}\``, { noArg: true }),
  T('useragent', '', () => `🧭 \`Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36\``, { noArg: true }),
  T('sha384', '<teks>', t => crypto.createHash('sha384').update(t).digest('hex')),
  T('hmac256', '<secret>|<teks>', t => { const [k, ...r] = t.split('|'); if (!r.length) throw new Error('Format: secret|teks'); return crypto.createHmac('sha256', k).update(r.join('|')).digest('hex'); }),
  T('tokenhex', '[byte=16]', t => crypto.randomBytes(Math.min(64, Math.max(4, parseInt(t) || 16))).toString('hex'), { noArg: true }),
  T('rot47', '<teks>', t => t.replace(/[\x21-\x7e]/g, c => String.fromCharCode(33 + ((c.charCodeAt(0) + 14) % 94)))),
  T('leet', '<teks>', t => t.replace(/[aeiost]/gi, c => ({ a: '4', e: '3', i: '1', o: '0', s: '5', t: '7' }[c.toLowerCase()]))),
  T('uwu', '<teks>', t => t.replace(/[rl]/g, 'w').replace(/[RL]/g, 'W').replace(/n([aeiou])/gi, 'ny$1') + ' uwu~'),
  T('alay', '<teks>', t => [...t].map((c, i) => i % 2 ? c.toUpperCase() : c.toLowerCase()).join('').replace(/a/gi, '4').replace(/e/gi, '3').replace(/i/gi, '1').replace(/o/gi, '0')),
  T('vapor', '<teks>', t => [...t].join(' ')),
  T('clap', '<teks>', t => t.trim().split(/\s+/).join(' 👏 ')),
  T('spoiler', '<teks>', t => `||${t}||`),
  T('strike', '<teks>', t => `~${t}~`),
  T('mono', '<teks>', t => `\`\`\`${t}\`\`\``),
  T('quote', '<teks>', t => t.split('\n').map(l => `> ${l}`).join('\n')),
  T('extracturl', '<teks>', t => { const m = t.match(/https?:\/\/[^\s]+/g); return m ? `🔗 Ditemukan ${m.length} URL:\n${m.join('\n')}` : 'Tidak ada URL ditemukan.'; }),
  T('extractemail', '<teks>', t => { const m = t.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g); return m ? `📧 Ditemukan ${m.length} email:\n${m.join('\n')}` : 'Tidak ada email ditemukan.'; }),
  T('extractnum', '<teks>', t => { const m = t.match(/-?\d+(\.\d+)?/g); return m ? `🔢 Angka ditemukan: ${m.join(', ')}` : 'Tidak ada angka ditemukan.'; }),
  T('initial', '<nama lengkap>', t => `🔠 Inisial: *${t.trim().split(/\s+/).map(w => w[0].toUpperCase()).join('.')}*`),
  T('acronym', '<kalimat>', t => `📌 Akronim: *${t.trim().split(/\s+/).map(w => w[0].toUpperCase()).join('')}*`),
  T('longestword', '<kalimat>', t => { const w = t.trim().split(/\s+/).sort((a, b) => b.length - a.length)[0]; return `📏 Kata terpanjang: *${w}* (${w.length} huruf)`; }),
  T('vowelcount', '<teks>', t => { const v = (t.match(/[aiueo]/gi) || []).length; const c = (t.match(/[bcdfghjklmnpqrstvwxyz]/gi) || []).length; return `🔤 Vokal: *${v}* | Konsonan: *${c}*`; }),
  T('revwords', '<kalimat>', t => t.trim().split(/\s+/).reverse().join(' ')),
  T('shufflewords', '<kalimat>', t => t.trim().split(/\s+/).sort(() => Math.random() - 0.5).join(' ')),
  T('numberlines', '<baris1\\nbaris2>', t => t.split('\n').map((l, i) => `${i + 1}. ${l}`).join('\n'), { raw: true }),
  T('removepunct', '<teks>', t => t.replace(/[^\w\s]/g, '')),
  T('onlydigits', '<teks>', t => t.replace(/\D/g, '') || '(kosong)'),
  T('onlyletters', '<teks>', t => t.replace(/[^a-zA-Z\s]/g, '') || '(kosong)'),
  T('readingtime', '<teks>', t => { const w = t.trim().split(/\s+/).length; const sec = Math.ceil((w / 200) * 60); return `📖 ${w} kata • Estimasi waktu baca: *${sec < 60 ? sec + ' detik' : Math.ceil(sec / 60) + ' menit'}*`; }),
  T('kabisat', '<tahun>', t => { const y = parseInt(t); if (!y) throw new Error('Masukkan tahun'); const k = (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0); return `📅 Tahun ${y} ${k ? '✅ adalah tahun kabisat (366 hari)' : '❌ bukan tahun kabisat (365 hari)'}`; }),
  T('harike', '<dd-mm-yyyy>', t => { const d = parseDate(t); if (!d) throw new Error('Format: dd-mm-yyyy'); const start = new Date(Date.UTC(d.getUTCFullYear(), 0, 1)); const dayNum = Math.floor((d - start) / 86400000) + 1; return `📆 Hari ke-*${dayNum}* dalam tahun ${d.getUTCFullYear()}`; }),
  T('mingguke', '<dd-mm-yyyy>', t => { const d = parseDate(t); if (!d) throw new Error('Format: dd-mm-yyyy'); const start = new Date(Date.UTC(d.getUTCFullYear(), 0, 1)); const wk = Math.ceil((((d - start) / 86400000) + start.getUTCDay() + 1) / 7); return `📆 Minggu ke-*${wk}* dalam tahun ${d.getUTCFullYear()}`; }),
  T('harikerja', '<tgl1> <tgl2>', t => {
    const [a, b] = t.split(/\s+/).map(parseDate); if (!a || !b) throw new Error('Contoh: harikerja 01-11-2026 30-11-2026');
    let [cur, end] = a < b ? [new Date(a), b] : [new Date(b), a];
    let work = 0; while (cur <= end) { const day = cur.getUTCDay(); if (day !== 0 && day !== 6) work++; cur.setUTCDate(cur.getUTCDate() + 1); }
    return `💼 Jumlah hari kerja (Sen–Jum): *${work} hari*`;
  }),
  T('ultah', '<dd-mm>', t => {
    const m = t.trim().match(/^(\d{1,2})[-\/](\d{1,2})$/); if (!m) throw new Error('Format: dd-mm, contoh 17-08');
    const now = new Date(); const y = now.getFullYear();
    let next = new Date(Date.UTC(y, +m[2] - 1, +m[1]));
    const today = new Date(Date.UTC(y, now.getMonth(), now.getDate()));
    if (next < today) next = new Date(Date.UTC(y + 1, +m[2] - 1, +m[1]));
    const diff = Math.round((next - today) / 86400000);
    return diff === 0 ? '🎉 Selamat ulang tahun hari ini!' : `🎂 Ulang tahun berikutnya dalam *${diff} hari* (${HARI[next.getUTCDay()]}).`;
  }),
  T('gempa5', '', async () => {
    const d = await fetchJSON('https://data.bmkg.go.id/DataMKG/TEWS/gempaterkini.json');
    const list = (d?.Infogempa?.gempa || []).slice(0, 5);
    return `🌋 *5 GEMPA M 5.0+ TERKINI (BMKG)*\n${list.map((g, i) => `${i + 1}. *M${g.Magnitude}* — ${g.Wilayah} (${g.Tanggal} ${g.Jam})`).join('\n')}`;
  }, { noArg: true }),
  T('gempdirasakan', '', async () => {
    const d = await fetchJSON('https://data.bmkg.go.id/DataMKG/TEWS/gempadirasakan.json');
    const list = (d?.Infogempa?.gempa || []).slice(0, 5);
    return `🫨 *5 GEMPA DIRASAKAN TERKINI*\n${list.map((g, i) => `${i + 1}. *M${g.Magnitude}* — ${g.Wilayah} (${g.Dirasakan})`).join('\n')}`;
  }, { noArg: true }),
  T('goldprice', '', async () => {
    const r = await fetchJSON('https://open.er-api.com/v6/latest/USD');
    const idr = r?.rates?.IDR || 16200;
    return `🪙 *REFERENSI KURS USD/IDR*\n• 1 USD = *Rp${fmt(Math.round(idr))}*\n• 1 EUR = *Rp${fmt(Math.round(idr / (r?.rates?.EUR || 0.92)))}*\n• 1 SGD = *Rp${fmt(Math.round(idr / (r?.rates?.SGD || 1.34)))}*\n• 1 JPY = *Rp${fmt(Math.round(idr / (r?.rates?.JPY || 153)))}*`;
  }, { noArg: true })
];

module.exports = [...pairCmds, ...extraTools];
