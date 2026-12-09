const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const path = require('path');

const execFileAsync = promisify(execFile);
let defaultCharPool = [];

async function fetchSafebooruUrls(tags) {
  const apiUrl = `https://safebooru.org/index.php?page=dapi&s=post&q=index&json=1&limit=45&tags=${encodeURIComponent(tags)}`;
  const res = await fetch(apiUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0.0.0 Mobile Safari/537.36' },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) return [];
  const data = await res.json();
  if (!Array.isArray(data)) return [];

  return data
    .filter(p => p && p.image && p.directory && (p.height || 800) >= (p.width || 500) * 0.95)
    .map(p => p.file_url || `https://safebooru.org/images/${p.directory}/${p.image}`);
}

async function fetchWaifuImUrls() {
  const res = await fetch('https://api.waifu.im/search?included_tags=waifu&is_nsfw=false&many=true', {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.images || [])
    .filter(img => img && img.url && (img.height || 800) >= (img.width || 500))
    .map(img => img.url);
}

async function downloadAnimeCharacter(destPath, customChar = '') {
  let candidates = [];

  if (customChar) {
    const cleanTag = customChar.toLowerCase().trim().replace(/\s+/g, '_');
    try {
      candidates = await fetchSafebooruUrls(`${cleanTag} transparent_background solo`);
      if (!candidates.length) {
        candidates = await fetchSafebooruUrls(`${cleanTag} solo`);
      }
    } catch (_) {}
  }

  if (!candidates.length) {
    if (defaultCharPool.length < 5) {
      try {
        const urls = await fetchSafebooruUrls('transparent_background 1girl solo standing');
        if (urls.length) defaultCharPool.push(...urls);
      } catch (_) {}

      if (defaultCharPool.length < 5) {
        try {
          const whiteBgUrls = await fetchSafebooruUrls('white_background 1girl solo standing');
          if (whiteBgUrls.length) defaultCharPool.push(...whiteBgUrls);
        } catch (_) {}
      }

      if (defaultCharPool.length < 5) {
        try {
          const waifuUrls = await fetchWaifuImUrls();
          if (waifuUrls.length) defaultCharPool.push(...waifuUrls);
        } catch (_) {}
      }
    }
    candidates = defaultCharPool;
  }

  while (candidates.length > 0) {
    const idx = Math.floor(Math.random() * candidates.length);
    const imgUrl = candidates.splice(idx, 1)[0];
    try {
      const imgRes = await fetch(imgUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://safebooru.org/' },
        signal: AbortSignal.timeout(14000)
      });
      if (!imgRes.ok) continue;
      const buf = Buffer.from(await imgRes.arrayBuffer());
      if (buf.length > 15000) {
        fs.writeFileSync(destPath, buf);
        return imgUrl;
      }
    } catch (_) {}
  }
  return '';
}

function resolveInvocation(callArgs) {
  let sock = null;
  let m = null;
  let ctx = {};
  let rawArgs = null;
  let rawText = '';

  for (const item of callArgs) {
    if (!item) continue;
    if (Array.isArray(item)) {
      rawArgs = item;
      continue;
    }
    if (typeof item === 'string') {
      if (!rawText) rawText = item;
      continue;
    }
    if (typeof item === 'object') {
      if (typeof item.sendMessage === 'function' && !item.key && !item.message) {
        sock = item;
      }
      if (!sock) {
        const cand = item.sock || item.conn || item.client || item.bot;
        if (cand && typeof cand.sendMessage === 'function') sock = cand;
      }
      if (item.key || item.message || item.msg) {
        m = item;
      } else if (item.m && (item.m.key || item.m.message)) {
        m = item.m;
      }
      ctx = { ...ctx, ...item };
    }
  }

  if (!rawArgs && Array.isArray(ctx.args)) rawArgs = ctx.args;
  if (!rawText && typeof ctx.text === 'string') rawText = ctx.text;
  if (!rawText && typeof ctx.q === 'string') rawText = ctx.q;
  if (!rawText && typeof ctx.fullText === 'string') rawText = ctx.fullText;

  const msg = m?.message || {};
  const msgBody =
    msg.conversation ||
    msg.extendedTextMessage?.text ||
    msg.imageMessage?.caption ||
    msg.videoMessage?.caption ||
    m?.text ||
    m?.body ||
    '';

  let cleanQuery = '';
  if (rawArgs && rawArgs.length) {
    cleanQuery = rawArgs.join(' ').trim();
  } else if (rawText) {
    cleanQuery = rawText.replace(/^[.!/#]?(?:qc2|quoteschar2|quote2)\b/i, '').trim();
  } else if (msgBody) {
    cleanQuery = String(msgBody).replace(/^[.!/#]?(?:qc2|quoteschar2|quote2)\b/i, '').trim();
  }

  const jid =
    ctx.chat ||
    ctx.jid ||
    ctx.from ||
    m?.chat ||
    m?.from ||
    m?.key?.remoteJid ||
    '';

  const replyFn =
    (typeof ctx.reply === 'function' && ctx.reply.bind(ctx)) ||
    (m && typeof m.reply === 'function' && m.reply.bind(m)) ||
    null;

  return { sock, m, jid, replyFn, cleanQuery };
}

module.exports = {
  name: 'qc2',
  alias: ['quoteschar2', 'quote2'],
  category: 'maker',
  desc: 'Buat quotes karakter anime transparan (.qc2 teks | author | karakter)',
  async execute(...callArgs) {
    const { sock, m, jid, replyFn, cleanQuery } = resolveInvocation(callArgs);

    const sendText = async (text) => {
      if (replyFn) return replyFn(text);
      if (sock && typeof sock.sendMessage === 'function' && jid) {
        return sock.sendMessage(jid, { text }, m?.key ? { quoted: m } : {});
      }
    };

    if (!cleanQuery) {
      return sendText(
        '🖼️ *QUOTES CHAR 2 (ANIME RENDER)*\n\n' +
        'Format: *.qc2 text | author | karakter*\n' +
        'Contoh: *.qc2 Besok Senin | ARYA FIRMANSYAH*\n' +
        'Author & karakter opsional (otomatis ambil render anime transparan)'
      );
    }

    const parts = cleanQuery.split('|');
    const quoteText = (parts[0] || '').trim() || cleanQuery;
    const authorText = parts.length > 1 && parts[1].trim() ? parts[1].trim() : 'ARYA FIRMANSYAH';
    const customChar = parts.length > 2 && parts[2].trim() ? parts[2].trim() : '';

    const stamp = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const rawCharPath = path.join(__dirname, `qc2_char_${stamp}.png`);
    const outPath = path.join(__dirname, `qc2_out_${stamp}.png`);
    const renderScript = path.join(__dirname, 'qc2_render.py');

    try {
      await downloadAnimeCharacter(rawCharPath, customChar);
      await execFileAsync('python3', [renderScript, quoteText, authorText, outPath, rawCharPath], { timeout: 30000 });
      const buf = fs.readFileSync(outPath);

      if (sock && typeof sock.sendMessage === 'function' && jid) {
        await sock.sendMessage(jid, {
          image: buf,
          caption: `📝 *Quotes Char 2*\n— *${authorText}*`
        }, m?.key ? { quoted: m } : {});
      } else {
        throw new Error(`Socket/JID tidak terbaca (sock=${!!sock}, jid=${jid})`);
      }
    } catch (err) {
      await sendText(`❌ Gagal membuat gambar .qc2: ${err.message}`);
    } finally {
      for (const f of [rawCharPath, outPath]) {
        if (fs.existsSync(f)) {
          try { fs.unlinkSync(f); } catch (_) {}
        }
      }
    }
  }
};
