const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const path = require('path');

const execFileAsync = promisify(execFile);
const usedImageUrls = new Set();

const STRICT_RENDER_TAGS = [
  'transparent_background',
  '1girl',
  'solo',
  'full_body',
  '-upper_body',
  '-cowboy_shot',
  '-bust',
  '-portrait',
  '-chibi',
  '-comic',
  '-4koma',
  '-sketch',
  '-lineart',
  '-monochrome',
  '-greyscale',
  '-meme',
  '-parody',
  '-screencap',
  '-speech_bubble',
  '-border',
  '-frame',
  '-2girls',
  '-multiple_girls',
  '-nsfw',
  '-guro',
  '-furry'
].join(' ');

const MOOD_PROFILES = [
  {
    id: 'logic_sarcasm',
    label: 'Cerdas & Sarkas',
    keywords: [
      'pintar', 'bodoh', 'debat', 'berdebat', 'logika', 'otak', 'buang waktu',
      'diam', 'elegan', 'kelas', 'level', 'berisik', 'sok', 'paham', 'ngerti',
      'fakta', 'realita', 'dewasa', 'sikap', 'mental', 'beda', 'tenang'
    ],
    moodTags: ['serious', 'arms_crossed', 'glasses', 'expressionless', 'coat']
  },
  {
    id: 'dim_melancholy',
    label: 'Redup & Melankolis',
    keywords: [
      'redup', 'terang', 'gelap', 'malam', 'hujan', 'sepi', 'sunyi', 'dingin',
      'sendiri', 'hampa', 'langit', 'bintang', 'bulan', 'bayangan', 'abu', 'mendung'
    ],
    moodTags: ['white_hair', 'silver_hair', 'expressionless', 'blue_eyes', 'halo']
  },
  {
    id: 'sad_heartbreak',
    label: 'Galau & Mendalam',
    keywords: [
      'sedih', 'sakit', 'kecewa', 'pergi', 'hilang', 'luka', 'duka', 'nangis',
      'menangis', 'kebohongan', 'bohong', 'patah', 'menyerah', 'lepas', 'ikhlas', 'maaf'
    ],
    moodTags: ['looking_away', 'closed_eyes', 'black_hair', 'long_hair', 'ribbon']
  },
  {
    id: 'love_sweet',
    label: 'Hangat & Romantis',
    keywords: [
      'cinta', 'sayang', 'rindu', 'kangen', 'kamu', 'hati', 'manis', 'senyum',
      'bahagia', 'indah', 'cantik', 'setia', 'bersama', 'peluk', 'jatuh cinta'
    ],
    moodTags: ['smile', 'blush', 'dress', 'flower', 'wink']
  },
  {
    id: 'motivation_strong',
    label: 'Motivasi & Percaya Diri',
    keywords: [
      'semangat', 'sukses', 'mimpi', 'berjuang', 'kuat', 'bangkit', 'masa depan',
      'kerja keras', 'tujuan', 'juara', 'menang', 'yakin', 'berani', 'proses', 'hasil'
    ],
    moodTags: ['standing', 'jacket', 'cape', 'boots', 'smile']
  },
  {
    id: 'tired_chill',
    label: 'Santai & Lelah',
    keywords: [
      'senin', 'ngantuk', 'capek', 'lelah', 'rebahan', 'ngopi', 'kopi', 'santai',
      'tidur', 'malas', 'besok', 'tugas', 'sekolah', 'ujian', 'pusing', 'istirahat'
    ],
    moodTags: ['hoodie', 'cardigan', 'school_uniform', 'sweater', 'skirt']
  },
  {
    id: 'angry_fierce',
    label: 'Tegas & Emosi',
    keywords: [
      'marah', 'kesal', 'muak', 'benci', 'bacot', 'hancur', 'dendam', 'ego',
      'munafik', 'palsu', 'khianat', 'murka', 'emosi'
    ],
    moodTags: ['red_eyes', 'glare', 'weapon', 'gloves', 'serious']
  }
];

const GENERAL_SPRITE_TAGS = [
  'standing',
  'school_uniform',
  'blue_archive',
  'arknights',
  'genshin_impact',
  'dress',
  'coat',
  'white_hair',
  'black_hair'
];

function analyzeQuoteContext(quoteText) {
  const lower = quoteText.toLowerCase();
  let bestProfile = null;
  let bestScore = 0;

  for (const profile of MOOD_PROFILES) {
    let score = 0;
    for (const kw of profile.keywords) {
      if (lower.includes(kw)) {
        score += kw.includes(' ') ? 3 : 2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestProfile = profile;
    }
  }

  if (bestProfile && bestScore > 0) {
    return { label: bestProfile.label, tags: bestProfile.moodTags };
  }

  return { label: 'Estetik & Reflektif', tags: GENERAL_SPRITE_TAGS };
}

async function fetchTransparentSprites(extraTag, pid) {
  const query = extraTag ? `${STRICT_RENDER_TAGS} ${extraTag}` : STRICT_RENDER_TAGS;
  const apiUrl = `https://safebooru.org/index.php?page=dapi&s=post&q=index&json=1&limit=60&pid=${pid}&tags=${encodeURIComponent(query)}`;
  const res = await fetch(apiUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0.0.0 Mobile Safari/537.36' },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) return [];
  const data = await res.json();
  if (!Array.isArray(data)) return [];

  return data
    .filter(p => {
      if (!p || !p.image || !p.directory) return false;
      if (!String(p.image).toLowerCase().endsWith('.png')) return false;
      const w = p.width || 600;
      const h = p.height || 1000;
      return h >= w * 1.35;
    })
    .map(p => p.file_url || `https://safebooru.org/images/${p.directory}/${p.image}`);
}

async function collectCandidateUrls(quoteText, customChar = '') {
  const mood = analyzeQuoteContext(quoteText);
  const collected = [];

  if (customChar) {
    const cleanTag = customChar.toLowerCase().trim().replace(/\s+/g, '_');
    try {
      const urls = await fetchTransparentSprites(cleanTag, 0);
      collected.push(...urls);
    } catch (_) {}
    return { moodLabel: `Karakter: ${customChar}`, urls: [...new Set(collected)] };
  }

  const pickedTags = [...mood.tags].sort(() => Math.random() - 0.5).slice(0, 2);
  for (const tag of pickedTags) {
    const randPid = Math.floor(Math.random() * 5);
    try {
      let urls = await fetchTransparentSprites(tag, randPid);
      if (!urls.length && randPid > 0) {
        urls = await fetchTransparentSprites(tag, 0);
      }
      const fresh = urls.filter(u => !usedImageUrls.has(u));
      collected.push(...fresh);
    } catch (_) {}
  }

  // Tambah pool general full-body transparent PNG across random pages agar selalu bervariasi
  if (collected.length < 8) {
    const generalPid = Math.floor(Math.random() * 18);
    try {
      let baseUrls = await fetchTransparentSprites('', generalPid);
      if (!baseUrls.length) baseUrls = await fetchTransparentSprites('', 0);
      collected.push(...baseUrls.filter(u => !usedImageUrls.has(u)));
    } catch (_) {}
  }

  const unique = [...new Set(collected)].sort(() => Math.random() - 0.5);
  return { moodLabel: mood.label, urls: unique };
}

async function renderWithQualityFilter(quoteText, authorText, outPath, candidateUrls, stamp) {
  const renderScript = path.join(__dirname, 'qc2_render.py');
  let fallbackPng = '';

  for (let i = 0; i < Math.min(candidateUrls.length, 8); i++) {
    const imgUrl = candidateUrls[i];
    const tmpRaw = path.join(__dirname, `qc2_cand_${stamp}_${i}.png`);

    try {
      const imgRes = await fetch(imgUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://safebooru.org/' },
        signal: AbortSignal.timeout(12000)
      });
      if (!imgRes.ok) continue;
      const buf = Buffer.from(await imgRes.arrayBuffer());
      if (buf.length < 20000) continue;

      fs.writeFileSync(tmpRaw, buf);
      if (!fallbackPng) fallbackPng = tmpRaw;

      await execFileAsync('python3', [renderScript, quoteText, authorText, outPath, tmpRaw], { timeout: 25000 });

      usedImageUrls.add(imgUrl);
      if (usedImageUrls.size > 400) {
        const oldest = usedImageUrls.values().next().value;
        usedImageUrls.delete(oldest);
      }
      if (fs.existsSync(tmpRaw)) try { fs.unlinkSync(tmpRaw); } catch (_) {}
      if (fallbackPng && fallbackPng !== tmpRaw && fs.existsSync(fallbackPng)) {
        try { fs.unlinkSync(fallbackPng); } catch (_) {}
      }
      return true;
    } catch (_) {
      if (tmpRaw !== fallbackPng && fs.existsSync(tmpRaw)) {
        try { fs.unlinkSync(tmpRaw); } catch (_) {}
      }
    }
  }

  await execFileAsync(
    'python3',
    [renderScript, quoteText, authorText, outPath, fallbackPng || '', '--relaxed'],
    { timeout: 25000 }
  );
  if (fallbackPng && fs.existsSync(fallbackPng)) {
    try { fs.unlinkSync(fallbackPng); } catch (_) {}
  }
  return true;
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
  desc: 'Buat quotes karakter anime full-body transparan (.qc2 teks | author)',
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
        '🖼️ *QUOTES CHAR 2 (FULL-BODY SPRITE)*\n\n' +
        'Format: *.qc2 text | author*\n' +
        'Contoh: *.qc2 Orang pintar tidak akan berdebat dengan orang bodoh | ARYA FIRMANSYAH*'
      );
    }

    const parts = cleanQuery.split('|');
    const quoteText = (parts[0] || '').trim() || cleanQuery;
    const authorText = parts.length > 1 && parts[1].trim() ? parts[1].trim() : 'ARYA FIRMANSYAH';
    const customChar = parts.length > 2 && parts[2].trim() ? parts[2].trim() : '';

    const stamp = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const outPath = path.join(__dirname, `qc2_out_${stamp}.png`);

    try {
      const { moodLabel, urls } = await collectCandidateUrls(quoteText, customChar);
      await renderWithQualityFilter(quoteText, authorText, outPath, urls, stamp);
      const buf = fs.readFileSync(outPath);

      if (sock && typeof sock.sendMessage === 'function' && jid) {
        await sock.sendMessage(jid, {
          image: buf,
          caption: `📝 *Quotes Char 2*\n🎭 *Vibe:* ${moodLabel}\n— *${authorText}*`
        }, m?.key ? { quoted: m } : {});
      } else {
        throw new Error(`Socket/JID tidak terbaca (sock=${!!sock}, jid=${jid})`);
      }
    } catch (err) {
      await sendText(`❌ Gagal membuat gambar .qc2: ${err.message}`);
    } finally {
      if (fs.existsSync(outPath)) {
        try { fs.unlinkSync(outPath); } catch (_) {}
      }
    }
  }
};
