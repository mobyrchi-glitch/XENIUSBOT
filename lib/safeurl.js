// Penjaga SSRF: hanya izinkan http(s) ke alamat publik, supaya bot tidak bisa dipakai memindai jaringan lokal/HP pemilik.
const dns = require('dns').promises;
const net = require('net');

function isPrivateIP(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('::ffff:');
}

async function assertPublicUrl(raw) {
  let u;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { throw new Error('URL tidak valid.'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Hanya http/https yang diizinkan.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => { throw new Error('Domain tidak ditemukan.'); });
  if (!addrs.length || addrs.some(a => isPrivateIP(a.address))) throw new Error('Alamat lokal/privat diblokir demi keamanan.');
  return u.toString();
}

module.exports = { assertPublicUrl, isPrivateIP };
