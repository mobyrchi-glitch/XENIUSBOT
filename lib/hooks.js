// Hook pesan non-command: jawaban game & antilink
const { getGroup, getUser, saveDB } = require('./database');

const games = new Map(); // chatJid -> { answer, reward, type, hint, expires, tries }

function startGame(chat, data, ttl = 60000) {
  games.set(chat, { ...data, expires: Date.now() + ttl, tries: 0 });
}
function getGame(chat) {
  const g = games.get(chat);
  if (g && g.expires < Date.now()) { games.delete(chat); return null; }
  return g || null;
}
function endGame(chat) { games.delete(chat); }

const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const LINK_RE = /(chat\.whatsapp\.com\/[A-Za-z0-9]+)/i;

async function onMessage({ sock, m, body, isGroup, isOwner }) {
  // Antilink
  if (isGroup && LINK_RE.test(body)) {
    const g = getGroup(m.chat);
    if (g.antilink && !isOwner) {
      try {
        const meta = await sock.groupMetadata(m.chat);
        const p = meta.participants.find(x => x.id === m.sender);
        const isAdmin = p && (p.admin === 'admin' || p.admin === 'superadmin');
        if (!isAdmin) {
          await sock.sendMessage(m.chat, { delete: m.key });
          await sock.sendMessage(m.chat, { text: `🚫 Antilink aktif. @${m.sender.split('@')[0]} dikeluarkan karena mengirim link grup.`, mentions: [m.sender] });
          await sock.groupParticipantsUpdate(m.chat, [m.sender], 'remove');
          return true;
        }
      } catch (e) { /* bot bukan admin, abaikan */ }
    }
  }

  // Jawaban game aktif
  const g = getGame(m.chat);
  if (g && body && !/^[.!/#]/.test(body)) {
    if (norm(body) === norm(g.answer)) {
      const user = getUser(m.sender);
      user.coins += g.reward;
      user.xp += 50;
      user.wins = (user.wins || 0) + 1;
      saveDB();
      endGame(m.chat);
      await sock.sendMessage(m.chat, {
        text: `✅ *BENAR!* Jawaban: *${g.answer}*\n🎁 +${g.reward} X-Coin & +50 XP untuk @${m.sender.split('@')[0]}`,
        mentions: [m.sender]
      }, { quoted: m });
      return true;
    }
    g.tries++;
    if (g.type === 'angka') {
      const n = parseInt(body, 10);
      if (!isNaN(n)) {
        await sock.sendMessage(m.chat, { text: n < Number(g.answer) ? '⬆️ Terlalu kecil!' : '⬇️ Terlalu besar!' }, { quoted: m });
      }
    }
  }
  return false;
}

module.exports = { onMessage, startGame, getGame, endGame };
