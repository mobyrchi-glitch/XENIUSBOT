const fs = require('fs');
const path = require('path');

const DB_FILE = path.join(__dirname, '..', '..', 'database', 'group_security.json');

function readDb() {
  try {
    if (fs.existsSync(DB_FILE)) {
      return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    }
  } catch {}
  return { global: { antibug: false }, groups: {} };
}

function writeDb(db) {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

function parseToggle(text, currentVal) {
  const arg = String(text || '').trim().toLowerCase();
  if (['on', 'aktif', 'enable', '1', 'true'].includes(arg)) return true;
  if (['off', 'mati', 'disable', '0', 'false'].includes(arg)) return false;
  return !currentVal;
}

function formatStatusBoard(db, chat) {
  const g = db.groups[chat] || {};
  const icon = (v) => (v ? '🟢 ON' : '🔴 OFF');
  return [
    '🛡️ *STATUS KEAMANAN XENIUS*',
    `• *.antibug* (Global): ${icon(db.global?.antibug)}`,
    `• *.antibuggroup*: ${icon(g.antibuggroup)}`,
    `• *.antispamgroup*: ${icon(g.antispamgroup)}`,
    `• *.antitoxicgroup*: ${icon(g.antitoxicgroup)}`,
    `• *.antikudetagroup*: ${icon(g.antikudetagroup)}`,
    '',
    '_Ketik perintah diikuti on/off (contoh: .antispamgroup on)_'
  ].join('\n');
}

function createToggleCommand(cmdName, desc, isGlobal = false) {
  return {
    name: cmdName,
    aliases: [],
    category: 'group',
    description: desc,
    async execute({ m, text, reply }) {
      const chat = m.key.remoteJid;
      if (!isGlobal && !chat.endsWith('@g.us')) {
        return reply(`⚠️ Perintah *.${cmdName}* hanya dapat digunakan di dalam grup.`);
      }

      const db = readDb();
      if (String(text || '').trim().toLowerCase() === 'status') {
        return reply(formatStatusBoard(db, chat));
      }

      if (isGlobal) {
        const next = parseToggle(text, Boolean(db.global?.antibug));
        db.global = { ...(db.global || {}), antibug: next };
        writeDb(db);
        return reply(
          `🛡️ *ANTI-BUG GLOBAL* sekarang *${next ? 'AKTIF 🟢' : 'NONAKTIF 🔴'}*\n\n` +
          formatStatusBoard(db, chat)
        );
      }

      db.groups[chat] = db.groups[chat] || {};
      const next = parseToggle(text, Boolean(db.groups[chat][cmdName]));
      db.groups[chat][cmdName] = next;
      writeDb(db);

      return reply(
        `🛡️ *${cmdName.toUpperCase()}* pada grup ini sekarang *${next ? 'AKTIF 🟢' : 'NONAKTIF 🔴'}*\n\n` +
        formatStatusBoard(db, chat)
      );
    }
  };
}

module.exports = [
  createToggleCommand('antibug', 'Aktifkan/nonaktifkan proteksi anti-bug/virtex global', true),
  createToggleCommand('antibuggroup', 'Aktifkan/nonaktifkan anti-bug/virtex khusus grup', false),
  createToggleCommand('antispamgroup', 'Aktifkan/nonaktifkan anti-spam flood di grup', false),
  createToggleCommand('antitoxicgroup', 'Aktifkan/nonaktifkan filter kata kasar di grup', false),
  createToggleCommand('antikudetagroup', 'Aktifkan/nonaktifkan proteksi anti-kudeta admin grup', false)
];
