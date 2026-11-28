const axios = require('axios');
const crypto = require('crypto');

const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const rand = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const fmt = n => Number(n).toLocaleString('id-ID');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chance = p => Math.random() * 100 < p;

// Hash deterministik (untuk fitur cek/primbon: hasil sama untuk orang & hari yang sama)
function hash(str) {
  const h = crypto.createHash('md5').update(String(str)).digest();
  return h.readUInt32BE(0);
}
function seeded(seed) {
  let s = (typeof seed === 'number' ? seed : hash(seed)) >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const todayKey = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);

function ms2time(ms) {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), d = s % 60;
  return [h ? `${h} jam` : '', m ? `${m} menit` : '', (!h && d) ? `${d} detik` : ''].filter(Boolean).join(' ') || '0 detik';
}

async function fetchJSON(url, opts = {}) {
  const r = await axios.get(url, { timeout: 20000, headers: { 'User-Agent': 'XeniusBot/6.0' }, ...opts });
  return r.data;
}
async function fetchText(url, opts = {}) {
  const r = await axios.get(url, { timeout: 20000, responseType: 'text', headers: { 'User-Agent': 'Mozilla/5.0 XeniusBot/6.0' }, ...opts });
  return String(r.data);
}
async function fetchBuffer(url, opts = {}) {
  const r = await axios.get(url, { timeout: 30000, responseType: 'arraybuffer', headers: { 'User-Agent': 'XeniusBot/6.0' }, ...opts });
  return Buffer.from(r.data);
}

const stripTags = s => String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const cut = (s, n = 900) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));

// Ambil target: mention > reply > nomor di args
function getTarget(m, args = []) {
  const ctx = m.message?.extendedTextMessage?.contextInfo || {};
  if (ctx.mentionedJid?.length) return ctx.mentionedJid[0];
  if (ctx.participant) return ctx.participant;
  const tok = args.map(a => String(a).replace(/[^\d]/g, '')).find((d, i) => d.length >= 8 && d.length <= 15 && /^[@+]?[\d\s-]+$/.test(String(args[i])));
  return tok ? `${tok}@s.whatsapp.net` : null;
}
const jidNum = jid => String(jid || '').split('@')[0].split(':')[0];
const tag = jid => `@${jidNum(jid)}`;

function getQuotedOrSelf(m) {
  const ctx = m.message?.extendedTextMessage?.contextInfo;
  return ctx?.quotedMessage || m.message;
}
function getMediaMsg(m, kinds = ['imageMessage']) {
  const q = getQuotedOrSelf(m);
  for (const k of kinds) if (q?.[k]) return { node: q[k], kind: k.replace('Message', '') };
  if (m.message) for (const k of kinds) if (m.message[k]) return { node: m.message[k], kind: k.replace('Message', '') };
  return null;
}
async function downloadMedia(node, kind) {
  const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
  const stream = await downloadContentFromMessage(node, kind);
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks);
}

// Parse tanggal: dd-mm-yyyy, dd/mm/yyyy, yyyy-mm-dd -> Date (UTC tengah malam)
function parseDate(str) {
  const t = String(str || '').trim();
  let m = t.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/);
  let y, mo, d;
  if (m) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else if ((m = t.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

module.exports = { parseDate, HARI, BULAN, pick, rand, clamp, fmt, sleep, chance, hash, seeded, todayKey, ms2time, fetchJSON, fetchText, fetchBuffer, stripTags, cut, getTarget, jidNum, tag, getQuotedOrSelf, getMediaMsg, downloadMedia };
