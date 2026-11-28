const crypto = require('crypto');
const { cmd } = require('../../lib/factories');
const { rand, pick, getTarget } = require('../../lib/utils');
const C = (...a) => cmd('tools', ...a);

const MORSE = { A:'.-',B:'-...',C:'-.-.',D:'-..',E:'.',F:'..-.',G:'--.',H:'....',I:'..',J:'.---',K:'-.-',L:'.-..',M:'--',N:'-.',O:'---',P:'.--.',Q:'--.-',R:'.-.',S:'...',T:'-',U:'..-',V:'...-',W:'.--',X:'-..-',Y:'-.--',Z:'--..',0:'-----',1:'.----',2:'..---',3:'...--',4:'....-',5:'.....',6:'-....',7:'--...',8:'---..',9:'----.','.':'.-.-.-',',':'--..--','?':'..--..','!':'-.-.--','/':'-..-.','@':'.--.-.' };
const UNMORSE = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));
const words = s => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean).map(w => w.toLowerCase());
const mapChars = (s, fn) => Array.from(s).map(fn).join('');
const off = (ch, base, a) => { const c = ch.codePointAt(0); return String.fromCodePoint(base + c - a); };
const LOREM = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur'.split(' ');
const FLIP = { a:'ɐ',b:'q',c:'ɔ',d:'p',e:'ǝ',f:'ɟ',g:'ƃ',h:'ɥ',i:'ᴉ',j:'ɾ',k:'ʞ',l:'l',m:'ɯ',n:'u',o:'o',p:'d',q:'b',r:'ɹ',s:'s',t:'ʇ',u:'n',v:'ʌ',w:'ʍ',x:'x',y:'ʎ',z:'z','?':'¿','!':'¡','.':'˙',',':"'" };
const hashCmd = a => C(a, 'teks', t => crypto.createHash(a).update(t).digest('hex'), { desc: `Hash ${a.toUpperCase()} dari teks` });

module.exports = [
  ...['md5', 'sha1', 'sha256', 'sha512'].map(hashCmd),
  C('hash', '<algoritma> <teks> (md5/sha1/sha256/sha384/sha512)', t => { const [a, ...r] = t.split(' '); if (!['md5','sha1','sha256','sha384','sha512'].includes(a.toLowerCase()) || !r.length) throw new Error('Pakai: hash sha256 teksmu'); return crypto.createHash(a.toLowerCase()).update(r.join(' ')).digest('hex'); }),
  C('uuid', '[jumlah 1-10]', t => Array.from({ length: Math.min(10, Math.max(1, parseInt(t) || 1)) }, () => crypto.randomUUID()).join('\n'), { noArg: true, desc: 'Buat UUID v4' }),
  C('passgen', '[panjang 8-64]', t => {
    const n = Math.min(64, Math.max(8, parseInt(t) || 16)); const set = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_';
    return `🔐 *Password acak (${n} karakter)*\n\`${Array.from({ length: n }, () => set[crypto.randomInt(set.length)]).join('')}\`\n_Dibuat lokal dengan crypto, tidak dikirim ke server mana pun._`;
  }, { noArg: true, desc: 'Generator password kuat' }),
  C('base64', 'teks', t => Buffer.from(t).toString('base64'), { desc: 'Encode Base64' }),
  C('debase64', 'teks-base64', t => { const o = Buffer.from(t.trim(), 'base64').toString('utf8'); if (!o) throw new Error('Base64 tidak valid'); return o; }, { desc: 'Decode Base64' }),
  C('morse', 'teks', t => t.toUpperCase().split(' ').map(w => Array.from(w).map(c => MORSE[c] || '').filter(Boolean).join(' ')).join(' / '), { desc: 'Teks ke Morse' }),
  C('demorse', 'kode (spasi antar huruf, / antar kata)', t => t.trim().split(/\s*\/\s*/).map(w => w.split(/\s+/).map(c => UNMORSE[c] || '?').join('')).join(' '), { desc: 'Morse ke teks' }),
  C('binary', 'teks', t => Array.from(Buffer.from(t)).map(b => b.toString(2).padStart(8, '0')).join(' '), { desc: 'Teks ke biner' }),
  C('debinary', '01001000 01101001', t => Buffer.from(t.trim().split(/\s+/).map(b => parseInt(b, 2))).toString('utf8'), { desc: 'Biner ke teks' }),
  C('hex', 'teks', t => Buffer.from(t).toString('hex'), { desc: 'Teks ke heksadesimal' }),
  C('dehex', 'hex', t => Buffer.from(t.replace(/\s+/g, ''), 'hex').toString('utf8'), { desc: 'Heksadesimal ke teks' }),
  C('rot13', 'teks', t => t.replace(/[a-z]/gi, c => String.fromCharCode((c <= 'Z' ? 90 : 122) >= (c = c.charCodeAt(0) + 13) ? c : c - 26)), { desc: 'Sandi ROT13' }),
  C('atbash', 'teks', t => t.replace(/[a-z]/gi, c => String.fromCharCode((c <= 'Z' ? 155 : 219) - c.charCodeAt(0))), { desc: 'Sandi Atbash' }),
  C('caesar', '<geser> <teks>', t => { const [n, ...r] = t.split(' '); const k = ((parseInt(n) % 26) + 26) % 26; if (isNaN(parseInt(n)) || !r.length) throw new Error('Pakai: caesar 3 teksmu'); return r.join(' ').replace(/[a-z]/gi, c => { const b = c <= 'Z' ? 65 : 97; return String.fromCharCode(((c.charCodeAt(0) - b + k) % 26) + b); }); }, { desc: 'Sandi Caesar' }),
  C('reverse', 'teks', t => Array.from(t).reverse().join(''), { desc: 'Balik teks' }),
  C('upper', 'teks', t => t.toUpperCase(), { desc: 'HURUF BESAR' }),
  C('lower', 'teks', t => t.toLowerCase(), { desc: 'huruf kecil' }),
  C('title', 'teks', t => t.toLowerCase().replace(/(^|\s)\S/g, s => s.toUpperCase()), { desc: 'Huruf Awal Kapital' }),
  C('snake', 'teks', t => words(t).join('_'), { desc: 'snake_case' }),
  C('camel', 'teks', t => words(t).map((w, i) => i ? w[0].toUpperCase() + w.slice(1) : w).join(''), { desc: 'camelCase' }),
  C('kebab', 'teks', t => words(t).join('-'), { desc: 'kebab-case' }),
  C('slug', 'teks', t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), { desc: 'Buat slug URL' }),
  C('wordcount', 'teks', t => `📝 Kata: *${t.trim().split(/\s+/).length}*\nKarakter: *${t.length}* (tanpa spasi: ${t.replace(/\s/g, '').length})\nBaris: *${t.split('\n').length}*`, { raw: true, desc: 'Hitung kata, karakter, baris' }),
  C('charcount', 'teks', t => `Jumlah karakter: *${Array.from(t).length}*`, { desc: 'Hitung karakter' }),
  C('repeat', '<jumlah> <teks>', t => { const [n, ...r] = t.split(' '); const k = parseInt(n); if (!k || !r.length) throw new Error('Pakai: repeat 5 halo'); return Array(Math.min(k, 50)).fill(r.join(' ')).join(' '); }, { desc: 'Ulangi teks (maks 50)' }),
  C('urlencode', 'teks', t => encodeURIComponent(t), { desc: 'URL encode' }),
  C('urldecode', 'teks', t => decodeURIComponent(t), { desc: 'URL decode' }),
  C('htmlescape', 'teks', t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), { desc: 'Escape karakter HTML' }),
  C('lorem', '[jumlah kalimat 1-10]', t => Array.from({ length: Math.min(10, Math.max(1, parseInt(t) || 3)) }, () => { const s = Array.from({ length: rand(6, 12) }, () => pick(LOREM)).join(' '); return s[0].toUpperCase() + s.slice(1) + '.'; }).join(' '), { noArg: true, desc: 'Teks Lorem Ipsum' }),
  C('palindrome', 'teks', t => { const n = t.toLowerCase().replace(/[^a-z0-9]/g, ''); return n && n === [...n].reverse().join('') ? `✅ *"${t}"* adalah palindrom.` : `❌ *"${t}"* bukan palindrom.`; }, { desc: 'Cek palindrom' }),
  C('sortlines', 'baris1\\nbaris2…', t => t.split('\n').map(s => s.trim()).filter(Boolean).sort((a, b) => a.localeCompare(b, 'id')).join('\n'), { raw: true, desc: 'Urutkan baris A-Z (kirim multi-baris)' }),
  C('uniq', 'baris1\\nbaris2…', t => [...new Set(t.split('\n').map(s => s.trim()).filter(Boolean))].join('\n'), { raw: true, desc: 'Hapus baris duplikat' }),
  C('flipteks', 'teks', t => [...t.toLowerCase()].reverse().map(c => FLIP[c] || c).join(''), { desc: 'Teks terbalik ɥɐlo' }),
  C('mocking', 'teks', t => [...t.toLowerCase()].map((c, i) => (i % 2 ? c.toUpperCase() : c)).join(''), { desc: 'gAyA mOcKiNg' }),
  C('widetext', 'teks', t => mapChars(t, c => c === ' ' ? '\u3000' : (c > ' ' && c < '\u007f' ? String.fromCharCode(c.charCodeAt(0) + 0xFEE0) : c)), { desc: 'Teks lebar ｖａｐｏｒ' }),
  C('boldteks', 'teks', t => mapChars(t, c => /[A-Z]/.test(c) ? off(c, 0x1D400, 65) : /[a-z]/.test(c) ? off(c, 0x1D41A, 97) : /[0-9]/.test(c) ? off(c, 0x1D7CE, 48) : c), { desc: 'Teks 𝐭𝐞𝐛𝐚𝐥' }),
  C('italicteks', 'teks', t => mapChars(t, c => c === 'h' ? 'ℎ' : /[A-Z]/.test(c) ? off(c, 0x1D434, 65) : /[a-z]/.test(c) ? off(c, 0x1D44E, 97) : c), { desc: 'Teks 𝑚𝑖𝑟𝑖𝑛𝑔' }),
  C('monoteks', 'teks', t => mapChars(t, c => /[A-Z]/.test(c) ? off(c, 0x1D670, 65) : /[a-z]/.test(c) ? off(c, 0x1D68A, 97) : /[0-9]/.test(c) ? off(c, 0x1D7F6, 48) : c), { desc: 'Teks 𝚖𝚘𝚗𝚘' }),
  C('circled', 'teks', t => mapChars(t, c => /[A-Z]/.test(c) ? off(c, 0x24B6, 65) : /[a-z]/.test(c) ? off(c, 0x24D0, 97) : c === '0' ? '⓪' : /[1-9]/.test(c) ? off(c, 0x2460, 49) : c), { desc: 'Teks Ⓜⓔⓛⓘⓝⓖⓚⓐⓡ' }),
  {
    name: 'note', aliases: ['catatan'], category: 'tools', description: 'Catatan pribadi: note add/list/del/clear',
    async execute({ sock, m, args, rawText, user, prefix }) {
      const { saveDB } = require('../../lib/database');
      const act = (args[0] || 'list').toLowerCase(); const body = rawText.replace(/^\S+\s*/, '').trim();
      const send = t => sock.sendMessage(m.chat, { text: t }, { quoted: m });
      if (act === 'add' || act === 'tambah') { if (!body) return send(`Contoh: ${prefix}note add beli susu`); if (user.notes.length >= 50) return send('Catatan penuh (maks 50).'); user.notes.push({ t: body.slice(0, 500), at: Date.now() }); saveDB(); return send(`📝 Catatan #${user.notes.length} tersimpan.`); }
      if (act === 'del' || act === 'hapus') { const i = parseInt(body) - 1; if (!user.notes[i]) return send('Nomor catatan tidak ada.'); user.notes.splice(i, 1); saveDB(); return send('🗑️ Catatan dihapus.'); }
      if (act === 'clear') { user.notes = []; saveDB(); return send('🗑️ Semua catatan dihapus.'); }
      return send(user.notes.length ? `📒 *CATATANMU*\n${user.notes.map((n, i) => `${i + 1}. ${n.t}`).join('\n')}` : `Belum ada catatan.\nTambah: ${prefix}note add teks`);
    }
  }
];
