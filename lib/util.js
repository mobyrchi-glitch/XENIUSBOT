const crypto = require('crypto');
const axios = require('axios');
const config = require('../config');

const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fmt = n => Number(n || 0).toLocaleString('id-ID');

// Hash deterministik (untuk fitur cek*, hasil sama per nama per hari)
function seeded(text, salt = '') {
  const day = new Date().toISOString().slice(0, 10);
  const h = crypto.createHash('md5').update(`${text}|${salt}|${day}`).digest();
  return h.readUInt32BE(0);
}

// Cooldown per user. Return sisa ms (0 = boleh jalan, lalu cooldown dicatat)
function cooldown(user, key, ms) {
  user.cooldowns = user.cooldowns || {};
  const left = (user.cooldowns[key] || 0) + ms - Date.now();
  if (left > 0) return left;
  user.cooldowns[key] = Date.now();
  return 0;
}

function fmtDur(ms) {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600), mnt = Math.floor((s % 3600) / 60), d = s % 60;
  return [h && `${h} jam`, mnt && `${mnt} menit`, (d && !h) && `${d} detik`].filter(Boolean).join(' ') || '1 detik';
}

// Ambil target JID: mention > balasan pesan > nomor di teks
function getTarget(m, text = '') {
  const ctx = m.message?.extendedTextMessage?.contextInfo;
  if (ctx?.mentionedJid?.length) return ctx.mentionedJid[0];
  if (ctx?.participant) return ctx.participant;
  const num = (text.match(/\d{8,15}/) || [])[0];
  return num ? `${num}@s.whatsapp.net` : null;
}

const tag = jid => '@' + String(jid).split('@')[0];

function reply(sock, m, text, extra = {}) {
  return sock.sendMessage(m.chat, { text, ...extra }, { quoted: m });
}

async function askAI(prompt) {
  if (!config.ai.apiKey) throw new Error('GEMINI_API_KEY belum diatur di config.js / environment.');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${config.ai.model}:generateContent?key=${config.ai.apiKey}`;
  const res = await axios.post(url, { contents: [{ parts: [{ text: prompt }] }] }, { timeout: 30000 });
  return res.data?.candidates?.[0]?.content?.parts?.[0]?.text || 'Tidak ada respons dari model AI.';
}

const get = (url, opt = {}) => axios.get(url, { timeout: 15000, ...opt }).then(r => r.data);

// Teks dari balasan pesan jika args kosong
function textOrQuoted(m, text) {
  if (text) return text;
  const q = m.message?.extendedTextMessage?.contextInfo?.quotedMessage;
  return q?.conversation || q?.extendedTextMessage?.text || '';
}

module.exports = { rand, pick, sleep, fmt, seeded, cooldown, fmtDur, getTarget, tag, reply, askAI, get, textOrQuoted };
