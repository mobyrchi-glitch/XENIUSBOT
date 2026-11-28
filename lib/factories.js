const { pick } = require('./utils');

function quotedText(m) {
  const q = m.message?.extendedTextMessage?.contextInfo?.quotedMessage;
  return q?.conversation || q?.extendedTextMessage?.text || q?.imageMessage?.caption || '';
}

// Perintah teks sederhana: fn(input, ctx) -> string. Input diambil dari argumen atau pesan yang di-reply.
function cmd(category, name, usage, fn, o = {}) {
  return {
    name, category, aliases: o.aliases, cooldown: o.cooldown, description: o.desc || usage,
    async execute(ctx) {
      const { sock, m, prefix } = ctx;
      const input = o.raw ? (ctx.rawText || quotedText(m)) : (ctx.text || quotedText(m));
      if (!input && !o.noArg) return sock.sendMessage(m.chat, { text: `ℹ️ Format: *${prefix}${name}* ${usage}` }, { quoted: m });
      try {
        const out = await fn(input, ctx);
        if (out !== undefined && out !== null && out !== '') await sock.sendMessage(m.chat, { text: String(out) }, { quoted: m });
      } catch (e) {
        await sock.sendMessage(m.chat, { text: `⚠️ ${e.message || 'Terjadi kesalahan.'}` }, { quoted: m });
      }
    }
  };
}

// Perintah pilih acak dari daftar (title opsional)
function listCmd(category, name, items, title, o = {}) {
  return {
    name, category, aliases: o.aliases, description: o.desc || title || `Acak ${name}`,
    async execute({ sock, m }) {
      await sock.sendMessage(m.chat, { text: `${title ? `*${title}*\n\n` : ''}${pick(items)}` }, { quoted: m });
    }
  };
}

module.exports = { cmd, listCmd, quotedText };
