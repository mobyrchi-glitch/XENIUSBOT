const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const path = require('path');

const execFileAsync = promisify(execFile);
const usedBgUrls = new Set();

const NEWS_KEYWORDS = [
  'berita', 'breaking', 'breaking news', 'viral', 'terkini', 'laporan', 'warga',
  'dihebohkan', 'heboh', 'tv', 'headline', 'resmi', 'pemerintah', 'harga',
  'cuaca', 'banjir', 'macet', 'kecelakaan', 'polisi', 'fenomena', 'diduga',
  'kronologi', 'update', 'siaran', 'wartawan', 'redaksi', 'info terkini'
];

const TOPIC_MAP = [
  { keys: ['kota', 'gedung', 'metropolitan', 'jakarta', 'perkotaan'], q: 'aesthetic city skyline street photography' },
  { keys: ['malam', 'gelap', 'lampu', 'neon'], q: 'moody night city street lights photography' },
  { keys: ['hujan', 'gerimis', 'mendung', 'basah'], q: 'rainy city street window aesthetic photography' },
  { keys: ['senja', 'sore', 'matahari', 'langit'], q: 'aesthetic sunset sky city clouds photography' },
  { keys: ['kopi', 'kafe', 'ngopi', 'coffee'], q: 'aesthetic coffee shop moody photography' },
  { keys: ['jalan', 'pulang', 'perjalanan', 'stasiun', 'kereta'], q: 'empty street aesthetic photography moody' },
  { keys: ['berita', 'tv', 'studio', 'breaking', 'laporan', 'wartawan'], q: 'tv news studio broadcast screen photography' },
  { keys: ['banjir', 'cuaca', 'badai'], q: 'rainy street storm city photography' },
  { keys: ['macet', 'lalu lintas', 'kendaraan'], q: 'city traffic lights evening photography' },
  { keys: ['sekolah', 'kelas', 'kampus', 'ujian'], q: 'aesthetic empty classroom window sunlight' },
  { keys: ['pantai', 'laut', 'ombak'], q: 'moody ocean waves aesthetic photography' },
  { keys: ['gunung', 'hutan', 'kabut', 'alam'], q: 'misty mountain forest aesthetic photography' },
  { keys: ['kamar', 'tidur', 'rebahan', 'sepi', 'sunyi'], q: 'aesthetic minimalist room window light' }
];

function analyzeTextIntent(quoteText, customQuery = '', customArg3 = '') {
  const lowerQuote = quoteText.toLowerCase();
  const lowerQuery = customQuery.toLowerCase();
  const lowerArg3 = customArg3.toLowerCase();

  const isNews =
    lowerArg3 === 'berita' ||
    lowerArg3 === 'news' ||
    lowerQuery === 'berita' ||
    NEWS_KEYWORDS.some(k => lowerQuote.includes(k) || lowerQuery.includes(k));

  const mode = isNews ? 'news' : 'editorial';
  const subText = (lowerArg3 === 'berita' || lowerArg3 === 'news')
    ? ''
    : (customArg3 || (isNews ? 'LAPORAN TERKINI • XENIUS NEWS' : 'ARYA FIRMANSYAH'));

  const queries = [];

  if (customQuery && lowerQuery !== 'berita' && lowerQuery !== 'news') {
    queries.push(`${customQuery} aesthetic photography`);
    queries.push(`${customQuery} wallpaper`);
  } else {
    for (const item of TOPIC_MAP) {
      if (item.keys.some(k => lowerQuote.includes(k))) {
        queries.push(item.q);
      }
    }
    if (!queries.length) {
      if (isNews) {
        queries.push('tv news broadcast studio screen');
        queries.push('city street journalism photography');
      } else {
        queries.push('aesthetic city night street photography');
        queries.push('moody urban architecture photography');
      }
    }
  }

  return { mode, subText, queries: [...new Set(queries)] };
}

async function searchPinterestImages(query) {
  const urls = [];
  const cleanQ = `${query} -quotes -text -meme -cartoon -anime`;

  // 1. Bing Image Search khusus site:pinterest.com (mengambil URL full-res i.pinimg.com)
  try {
    const bingUrl = `https://www.bing.com/images/search?q=${encodeURIComponent(cleanQ + ' site:pinterest.com')}&first=1&count=35`;
    const res = await fetch(bingUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8'
      },
      signal: AbortSignal.timeout(12000)
    });
    if (res.ok) {
      const html = await res.text();
      const matches = [...html.matchAll(/murl&quot;:&quot;(https?:\/\/[^&"']+)&quot;/gi)].map(m => m[1]);
      for (const u of matches) {
        if (u.includes('pinimg.com') && !u.includes('/avatars/') && !u.includes('/75x75') && !u.includes('/236x/')) {
          urls.push(u);
        }
      }
    }
  } catch (_) {}

  // 2. Direct Pinterest Search HTML fallback
  if (urls.length < 5) {
    try {
      const pinUrl = `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(cleanQ)}`;
      const res = await fetch(pinUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
        },
        signal: AbortSignal.timeout(12000)
      });
      if (res.ok) {
        const html = await res.text();
        const matches = [...html.matchAll(/https:\/\/i\.pinimg\.com\/(?:736x|originals)\/[a-zA-Z0-9\/_-]+\.(?:jpg|jpeg|png)/g)].map(m => m[0]);
        urls.push(...matches);
      }
    } catch (_) {}
  }

  // 3. Bing Image general photography fallback jika Pinterest sedang ketat
  if (urls.length < 4) {
    try {
      const bingGen = `https://www.bing.com/images/search?q=${encodeURIComponent(cleanQ)}&first=1&count=25`;
      const res = await fetch(bingGen, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
        },
        signal: AbortSignal.timeout(12000)
      });
      if (res.ok) {
        const html = await res.text();
        const matches = [...html.matchAll(/murl&quot;:&quot;(https?:\/\/[^&"']+\.(?:jpg|jpeg|png))&quot;/gi)].map(m => m[1]);
        urls.push(...matches);
      }
    } catch (_) {}
  }

  const unique = [...new Set(urls)];
  const fresh = unique.filter(u => !usedBgUrls.has(u));
  const pool = fresh.length >= 3 ? fresh : unique;

  // Acak di antara 12 hasil teratas yang paling relevan
  const topSlice = pool.slice(0, 12).sort(() => Math.random() - 0.5);
  return [...topSlice, ...pool.slice(12)];
}

async function tryExtractQuotedImage(m, destPath) {
  try {
    if (m && typeof m.download === 'function') {
      const buf = await m.download();
      if (Buffer.isBuffer(buf) && buf.length > 5000) {
        fs.writeFileSync(destPath, buf);
        return true;
      }
    }
    if (m?.quoted && typeof m.quoted.download === 'function') {
      const buf = await m.quoted.download();
      if (Buffer.isBuffer(buf) && buf.length > 5000) {
        fs.writeFileSync(destPath, buf);
        return true;
      }
    }
    const ctxInfo = m?.message?.extendedTextMessage?.contextInfo;
    const quotedImg = ctxInfo?.quotedMessage?.imageMessage || m?.message?.imageMessage;
    if (quotedImg) {
      let baileys = null;
      for (const pkg of ['@whiskeysockets/baileys', 'baileys', '@adiwajshing/baileys']) {
        try { baileys = require(pkg); break; } catch (_) {}
      }
      if (baileys && typeof baileys.downloadContentFromMessage === 'function') {
        const stream = await baileys.downloadContentFromMessage(quotedImg, 'image');
        const chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        const buf = Buffer.concat(chunks);
        if (buf.length > 5000) {
          fs.writeFileSync(destPath, buf);
          return true;
        }
      }
    }
  } catch (_) {}
  return false;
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
    cleanQuery = rawText.replace(/^[.!/#]?(?:timpa|nimpa|overlay|timpatext|beritatimpa)\b/i, '').trim();
  } else if (msgBody) {
    cleanQuery = String(msgBody).replace(/^[.!/#]?(?:timpa|nimpa|overlay|timpatext|beritatimpa)\b/i, '').trim();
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
  name: 'timpa',
  alias: ['nimpa', 'overlay', 'timpatext', 'beritatimpa'],
  category: 'maker',
  desc: 'Timpa kata-kata rapi & realistis di atas foto Pinterest atau berita (.timpa teks | foto)',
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
        '🖼️ *TIMPA FOTO REALISTIS (PINTEREST & BERITA)*\n\n' +
        '1️⃣ *Otomatis sesuai kata:*\n' +
        '   *.timpa malam ini kota terasa lebih sepi dari biasanya*\n\n' +
        '2️⃣ *Pilih latar foto Pinterest:*\n' +
        '   *.timpa tetap tenang walau hujan | jalanan kota malam*\n\n' +
        '3️⃣ *Mode Breaking News TV:*\n' +
        '   *.timpa warga dihebohkan fenomena langit merah | langit malam | berita*\n\n' +
        '4️⃣ *Reply gambar:* balas foto apa saja dengan *.timpa teks kamu*'
      );
    }

    const parts = cleanQuery.split('|');
    const quoteText = (parts[0] || '').trim() || cleanQuery;
    const customBgQuery = parts.length > 1 ? parts[1].trim() : '';
    const customArg3 = parts.length > 2 ? parts[2].trim() : '';

    const { mode, subText, queries } = analyzeTextIntent(quoteText, customBgQuery, customArg3);
    const stamp = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const outPath = path.join(__dirname, `timpa_out_${stamp}.jpg`);
    const renderScript = path.join(__dirname, 'timpa_render.py');

    try {
      let rendered = false;

      // Cek apakah user me-reply / mengirim gambar langsung
      const quotedBgPath = path.join(__dirname, `timpa_qbg_${stamp}.jpg`);
      const hasQuotedImg = await tryExtractQuotedImage(m, quotedBgPath);
      if (hasQuotedImg) {
        try {
          await execFileAsync('python3', [renderScript, quoteText, subText, outPath, quotedBgPath, mode], { timeout: 25000 });
          rendered = true;
        } finally {
          if (fs.existsSync(quotedBgPath)) try { fs.unlinkSync(quotedBgPath); } catch (_) {}
        }
      }

      // Jika tidak reply gambar, cari otomatis di Pinterest sesuai konteks kata/query
      if (!rendered) {
        let candidateUrls = [];
        for (const q of queries.slice(0, 2)) {
          const found = await searchPinterestImages(q);
          candidateUrls.push(...found);
          if (candidateUrls.length >= 8) break;
        }
        candidateUrls = [...new Set(candidateUrls)];

        for (let i = 0; i < Math.min(candidateUrls.length, 8); i++) {
          const imgUrl = candidateUrls[i];
          const tmpBg = path.join(__dirname, `timpa_bg_${stamp}_${i}.jpg`);
          try {
            const res = await fetch(imgUrl, {
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Referer': 'https://www.pinterest.com/'
              },
              signal: AbortSignal.timeout(12000)
            });
            if (!res.ok) continue;
            const buf = Buffer.from(await res.arrayBuffer());
            if (buf.length < 22000) continue;

            fs.writeFileSync(tmpBg, buf);
            await execFileAsync('python3', [renderScript, quoteText, subText, outPath, tmpBg, mode], { timeout: 25000 });

            usedBgUrls.add(imgUrl);
            if (usedBgUrls.size > 300) {
              const oldest = usedBgUrls.values().next().value;
              usedBgUrls.delete(oldest);
            }
            rendered = true;
            if (fs.existsSync(tmpBg)) try { fs.unlinkSync(tmpBg); } catch (_) {}
            break;
          } catch (_) {
            if (fs.existsSync(tmpBg)) try { fs.unlinkSync(tmpBg); } catch (_) {}
          }
        }
      }

      if (!rendered || !fs.existsSync(outPath)) {
        throw new Error('Tidak menemukan foto Pinterest dengan resolusi memadai untuk kata tersebut.');
      }

      const outBuf = fs.readFileSync(outPath);
      const modeBadge = mode === 'news' ? 'Breaking News TV' : 'Editorial Photo';

      if (sock && typeof sock.sendMessage === 'function' && jid) {
        await sock.sendMessage(jid, {
          image: outBuf,
          caption: `✨ *Timpa Foto (${modeBadge})*\n🔍 *Latar:* ${customBgQuery || queries[0]}`
        }, m?.key ? { quoted: m } : {});
      } else {
        throw new Error(`Socket/JID tidak terbaca (sock=${!!sock}, jid=${jid})`);
      }
    } catch (err) {
      await sendText(`❌ Gagal menimpa gambar: ${err.message}`);
    } finally {
      if (fs.existsSync(outPath)) {
        try { fs.unlinkSync(outPath); } catch (_) {}
      }
    }
  }
};
