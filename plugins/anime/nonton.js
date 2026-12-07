const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CACHE_DIR = path.join(os.tmpdir(), 'xenius_anime_cache');
const FONT_PATH = '/system/fonts/DroidSans.ttf';
const CLIP_WINDOW_SEC = 180; // 3 menit per segmen putar agar rendering cepat & ringan
const sessions = new Map();

if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function parseTimestamp(str) {
  if (!str) return 0;
  const parts = String(str).trim().split(':').map(Number);
  if (parts.some(Number.isNaN)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return parts[0] || 0;
}

async function resolveDohIp(hostname) {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) return hostname;
  for (const doh of [
    `https://1.1.1.1/dns-query?name=${encodeURIComponent(hostname)}&type=A`,
    `https://dns.google/resolve?name=${encodeURIComponent(hostname)}&type=A`
  ]) {
    try {
      const res = await fetch(doh, {
        headers: { 'Accept': 'application/dns-json' },
        signal: AbortSignal.timeout(5000)
      });
      if (!res.ok) continue;
      const json = await res.json();
      const ans = (json.Answer || []).find(a => a.type === 1 && a.data);
      if (ans) return ans.data;
    } catch (_) {}
  }
  return '';
}

async function dohCurl(targetUrl, { method = 'GET', postData = '', headers = {}, maxRedirects = 6 } = {}) {
  let currentUrl = targetUrl;
  let currentMethod = method;
  let currentData = postData;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const u = new URL(currentUrl);
    const port = u.port || (u.protocol === 'https:' ? '443' : '80');
    const ip = await resolveDohIp(u.hostname);
    const args = ['-sS', '-i', '--compressed', '--max-time', '25', '-A', UA];
    if (ip) args.push('--resolve', `${u.hostname}:${port}:${ip}`);
    if (currentMethod === 'POST') {
      args.push('-X', 'POST', '-d', currentData);
    }
    for (const [k, v] of Object.entries(headers)) {
      args.push('-H', `${k}: ${v}`);
    }
    args.push(currentUrl);

    const { stdout } = await execFileAsync('curl', args, { maxBuffer: 15 * 1024 * 1024 });
    const splitIdx = stdout.indexOf('\r\n\r\n') !== -1 ? stdout.indexOf('\r\n\r\n') : stdout.indexOf('\n\n');
    if (splitIdx === -1) return { body: stdout, finalUrl: currentUrl };

    const rawHeaders = stdout.slice(0, splitIdx);
    const body = stdout.slice(splitIdx).replace(/^(?:\r\n|\n)+/, '');
    const statusMatch = rawHeaders.match(/HTTP\/[\d.]+\s+(\d+)/i);
    const status = statusMatch ? Number(statusMatch[1]) : 200;

    if ([301, 302, 303, 307, 308].includes(status)) {
      const locMatch = rawHeaders.match(/^location:\s*(.+)$/im);
      if (locMatch && locMatch[1]) {
        currentUrl = new URL(locMatch[1].trim(), currentUrl).href;
        if (status === 303 || status === 302 || status === 301) {
          currentMethod = 'GET';
          currentData = '';
        }
        continue;
      }
    }
    return { body, finalUrl: currentUrl };
  }
  throw new Error('Terlalu banyak redirect');
}

function unpackDeanEdwards(packedScript) {
  const m = packedScript.match(/\}\('([\s\S]*?)',\s*(\d+),\s*(\d+),\s*'([\s\S]*?)'\.split\('\|'\)/);
  if (!m) return '';
  let payload = m[1];
  const radix = parseInt(m[2], 10);
  let count = parseInt(m[3], 10);
  const symtab = m[4].split('|');

  const alphabet = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const encodeBase = (c) => {
    const prefix = c < radix ? '' : encodeBase(Math.floor(c / radix));
    const rem = c % radix;
    const ch = rem > 35 ? String.fromCharCode(rem + 29) : alphabet[rem];
    return prefix + ch;
  };

  const dict = {};
  while (count--) {
    const key = encodeBase(count);
    dict[key] = symtab[count] || key;
  }

  return payload.replace(/\b\w+\b/g, (word) => (dict[word] !== undefined ? dict[word] : word));
}

async function resolveOtakudesuStream(query, epNum) {
  const mirrors = [
    'https://otakudesu.blog',
    'https://otakudesu.cloud',
    'https://otakudesu.best',
    'https://otakudesu.cam',
    'https://otakudesu.wiki'
  ];

  let animeUrl = '';
  let baseOrigin = '';

  for (const base of mirrors) {
    try {
      const { body, finalUrl } = await dohCurl(`${base}/?s=${encodeURIComponent(query)}&post_type=anime`, {
        headers: { 'Referer': `${base}/` }
      });
      const m = body.match(/href=["'](https?:\/\/[^"']*otakudesu[^"']*\/anime\/[^"'\/]+\/?)["']/i);
      if (m && m[1]) {
        animeUrl = m[1];
        baseOrigin = new URL(finalUrl).origin;
        break;
      }
    } catch (_) {}
  }

  if (!animeUrl) throw new Error('Anime tidak ditemukan di Otakudesu');

  const { body: animeHtml } = await dohCurl(animeUrl, { headers: { 'Referer': `${baseOrigin}/` } });
  const titleMatch = animeHtml.match(/<title>([^<]+)<\/title>/i);
  const animeTitle = (titleMatch?.[1] || query)
    .replace(/\s*Subtitle Indonesia.*$/i, '')
    .replace(/\s*-\s*Otakudesu.*$/i, '')
    .trim();

  const epLinks = [...animeHtml.matchAll(/href=["'](https?:\/\/[^"']*\/episode\/[^"']+)["']/gi)].map(m => m[1]);
  const epExactRx = new RegExp(`(?:episode|eps?)-0*${epNum}(?:[-/]|$)`, 'i');
  const epUrl = epLinks.find(u => epExactRx.test(u));
  if (!epUrl) throw new Error(`Episode ${epNum} belum tersedia untuk ${animeTitle}`);

  const { body: epHtml } = await dohCurl(epUrl, { headers: { 'Referer': animeUrl } });

  const ajaxActions = [...epHtml.matchAll(/action:\s*["']([a-f0-9]{32})["']/gi)].map(m => m[1]);
  const nonceAction = ajaxActions[1] || 'aa1208d27f29ca340c92c66d1926f13f';
  const embedAction = ajaxActions[0] || '2a3505c93b0035d3f455df82bf976b84';

  const dcList = [];
  for (const m of epHtml.matchAll(/data-content=["']([^"']+)["']/gi)) {
    try {
      const obj = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
      if (obj && obj.id !== undefined) dcList.push(obj);
    } catch (_) {}
  }
  if (!dcList.length) throw new Error('Mirror player tidak ditemukan di halaman episode');

  dcList.sort((a, b) => {
    const rank = (q) => (q === '480p' ? 3 : q === '360p' ? 2 : 1);
    return rank(b.q) - rank(a.q);
  });

  const ajaxUrl = `${baseOrigin}/wp-admin/admin-ajax.php`;
  const { body: nonceRaw } = await dohCurl(ajaxUrl, {
    method: 'POST',
    postData: `action=${nonceAction}`,
    headers: { 'Referer': epUrl, 'X-Requested-With': 'XMLHttpRequest' }
  });
  const nonce = JSON.parse(nonceRaw).data;
  if (!nonce) throw new Error('Gagal mendapatkan nonce player Otakudesu');

  for (const cand of dcList.slice(0, 6)) {
    try {
      const { body: embRaw } = await dohCurl(ajaxUrl, {
        method: 'POST',
        postData: `id=${cand.id}&i=${cand.i}&q=${cand.q}&nonce=${nonce}&action=${embedAction}`,
        headers: { 'Referer': epUrl, 'X-Requested-With': 'XMLHttpRequest' }
      });
      const embJson = JSON.parse(embRaw);
      const iframeHtml = Buffer.from(embJson.data || '', 'base64').toString('utf8');
      const srcMatch = iframeHtml.match(/src=["']([^"']+)["']/i);
      if (!srcMatch) continue;

      const embedUrl = new URL(srcMatch[1], epUrl).href;
      const embedOrigin = new URL(embedUrl).origin;
      const { body: playerHtml } = await dohCurl(embedUrl, {
        headers: { 'Referer': `${baseOrigin}/` }
      });

      const packedMatch = playerHtml.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?<\/script>/i);
      const unpacked = packedMatch ? unpackDeanEdwards(packedMatch[0]) : playerHtml;

      const urlMatches = [...unpacked.matchAll(/["']((?:https?:)?\/\/[^"'\s]+\.(?:m3u8|mp4)[^"'\s]*|\/[^"'\s]+\.(?:m3u8|mp4)[^"'\s]*)["']/gi)]
        .map(m => m[1]);

      const rawStream = urlMatches.find(u => u.includes('.m3u8')) || urlMatches[0];
      if (rawStream) {
        const streamUrl = rawStream.startsWith('http')
          ? rawStream
          : (rawStream.startsWith('//') ? `https:${rawStream}` : `${embedOrigin}${rawStream}`);
        return {
          title: animeTitle,
          quality: cand.q || '480p',
          streamUrl,
          referer: `${embedOrigin}/`,
          pageUrl: epUrl
        };
      }
    } catch (_) {}
  }

  throw new Error(`Semua mirror player gagal diekstrak (tonton di browser: ${epUrl})`);
}

async function getVideoDuration(filePath) {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath
    ]);
    const dur = parseFloat(stdout.trim());
    return Number.isFinite(dur) ? dur : 1440;
  } catch {
    return 1440;
  }
}

async function downloadBinaryDoh(targetUrl, outPath, extraHeaders = {}) {
  const u = new URL(targetUrl);
  const port = u.port || (u.protocol === 'https:' ? '443' : '80');
  const ip = await resolveDohIp(u.hostname);
  const args = ['-sSL', '--compressed', '--max-time', '60', '-A', UA, '-o', outPath];
  if (ip) args.push('--resolve', `${u.hostname}:${port}:${ip}`);
  for (const [k, v] of Object.entries(extraHeaders)) {
    args.push('-H', `${k}: ${v}`);
  }
  args.push(targetUrl);
  await execFileAsync('curl', args, { timeout: 65000 });
}

async function ensureCachedEpisode(cacheKey, streamInfo) {
  const cachedPath = path.join(CACHE_DIR, `${cacheKey}.mp4`);
  if (fs.existsSync(cachedPath) && fs.statSync(cachedPath).size > 200 * 1024) {
    return cachedPath;
  }

  const origin = new URL(streamInfo.referer).origin;
  const reqHeaders = {
    'Referer': streamInfo.referer,
    'Origin': origin,
    'Accept': '*/*'
  };

  const tmpDownload = path.join(CACHE_DIR, `${cacheKey}_part.mp4`);

  // Jika bukan m3u8, unduh langsung via curl + DoH
  if (!streamInfo.streamUrl.includes('.m3u8')) {
    await downloadBinaryDoh(streamInfo.streamUrl, tmpDownload, reqHeaders);
    if (!fs.existsSync(tmpDownload) || fs.statSync(tmpDownload).size < 200 * 1024) {
      throw new Error('Gagal mengunduh file MP4 episode');
    }
    fs.renameSync(tmpDownload, cachedPath);
    return cachedPath;
  }

  // Ambil master playlist via curl + DoH + Origin
  const { body: masterText, finalUrl: masterUrl } = await dohCurl(streamInfo.streamUrl, { headers: reqHeaders });
  if (!masterText.includes('#EXTM3U')) {
    throw new Error('Playlist HLS diblokir server CDN');
  }

  let mediaText = masterText;
  let mediaUrl = masterUrl;

  // Jika master playlist berisi daftar varian resolusi, ambil varian terbaik <= 480p
  if (masterText.includes('#EXT-X-STREAM-INF')) {
    const lines = masterText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const variants = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].startsWith('#EXT-X-STREAM-INF') && lines[i + 1] && !lines[i + 1].startsWith('#')) {
        const resM = lines[i].match(/RESOLUTION=(\d+)x(\d+)/i);
        const height = resM ? parseInt(resM[2], 10) : 480;
        variants.push({ height, url: new URL(lines[i + 1], masterUrl).href });
      }
    }
    variants.sort((a, b) => {
      const score = (h) => (h <= 480 ? 1000 + h : 1000 - h);
      return score(b.height) - score(a.height);
    });
    if (variants.length) {
      const sub = await dohCurl(variants[0].url, { headers: reqHeaders });
      mediaText = sub.body;
      mediaUrl = sub.finalUrl;
    }
  }

  // Ekstrak seluruh segmen video dari media playlist
  const segUrls = [];
  for (const rawLine of mediaText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    segUrls.push(new URL(line, mediaUrl).href);
  }
  if (!segUrls.length) throw new Error('Daftar segmen video HLS kosong');

  const workDir = path.join(CACHE_DIR, `seg_${cacheKey}_${Date.now()}`);
  fs.mkdirSync(workDir, { recursive: true });

  try {
    // Unduh segmen secara paralel (6 koneksi bersamaan) dengan Origin & Referer valid
    const segPaths = new Array(segUrls.length);
    for (let i = 0; i < segUrls.length; i += 6) {
      const batch = segUrls.slice(i, i + 6);
      await Promise.all(batch.map(async (sUrl, idx) => {
        const segIdx = i + idx;
        const sPath = path.join(workDir, `seg_${String(segIdx).padStart(4, '0')}.ts`);
        await downloadBinaryDoh(sUrl, sPath, reqHeaders);
        if (fs.existsSync(sPath) && fs.statSync(sPath).size > 512) {
          segPaths[segIdx] = sPath;
        }
      }));
    }

    const validSegs = segPaths.filter(Boolean);
    if (validSegs.length < 3) {
      throw new Error('Segmen video gagal diunduh dari CDN');
    }

    const concatList = path.join(workDir, 'list.txt');
    fs.writeFileSync(concatList, validSegs.map(p => `file '${p}'`).join('\n'));

    await execFileAsync('ffmpeg', [
      '-y',
      '-f', 'concat',
      '-safe', '0',
      '-i', concatList,
      '-c', 'copy',
      '-bsf:a', 'aac_adtstoasc',
      tmpDownload
    ], { timeout: 180000 });

    if (!fs.existsSync(tmpDownload) || fs.statSync(tmpDownload).size < 200 * 1024) {
      throw new Error('Gagal menggabungkan segmen video menjadi MP4');
    }
    fs.renameSync(tmpDownload, cachedPath);
    return cachedPath;
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
  }
}
async function prepareFullOrSeekVideo(sourceMp4, startSec, totalDur, overlayLabel, outClipPath) {
  // Jika mulai dari awal (00:00) dan ukuran cache <= 62 MB, potong cepat tanpa re-encode (-c copy) agar terkirim dalam hitungan detik!
  const rawSize = fs.statSync(sourceMp4).size;
  if (startSec === 0 && rawSize <= 62 * 1024 * 1024) {
    await execFileAsync('ffmpeg', [
      '-y',
      '-i', sourceMp4,
      '-c', 'copy',
      '-movflags', '+faststart',
      outClipPath
    ], { timeout: 60000 });
    return;
  }

  const safeText = overlayLabel
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, '')
    .replace(/%/g, '\\%');

  const remDur = Math.max(10, totalDur - startSec);
  const targetTotalKbps = Math.floor((54 * 8192) / remDur);
  const audioKbps = 64;
  const videoKbps = Math.max(160, Math.min(480, targetTotalKbps - audioKbps));
  const scaleHeight = remDur > 900 ? 360 : 480;

  const drawFilter = fs.existsSync(FONT_PATH)
    ? `scale=-2:${scaleHeight},drawtext=fontfile=${FONT_PATH}:text='${safeText}':fontcolor=white:fontsize=15:box=1:boxcolor=black@0.68:boxborderw=8:x=12:y=12`
    : `scale=-2:${scaleHeight}`;

  await execFileAsync('ffmpeg', [
    '-y',
    '-ss', String(Math.max(0, startSec)),
    '-i', sourceMp4,
    '-vf', drawFilter,
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-b:v', `${videoKbps}k`,
    '-maxrate', `${Math.round(videoKbps * 1.25)}k`,
    '-bufsize', `${videoKbps * 2}k`,
    '-c:a', 'aac',
    '-b:a', `${audioKbps}k`,
    '-movflags', '+faststart',
    outClipPath
  ], { timeout: 420000 });
}

async function sendPlayerSlide(chatJid, session, startSec) {
  const totalDur = session.duration || 1440;
  const clampedStart = Math.max(0, Math.min(startSec, Math.max(0, totalDur - 5)));
  session.currentSec = clampedStart;

  const layerText = `${session.title} | Ep ${session.epNum} [Mulai ${formatTime(clampedStart)} / ${formatTime(totalDur)}]`;
  const clipPath = path.join(os.tmpdir(), `full_${session.id}_${Date.now()}.mp4`);

  try {
    await prepareFullOrSeekVideo(session.cachedPath, clampedStart, totalDur, layerText, clipPath);
    const sizeMb = (fs.statSync(clipPath).size / (1024 * 1024)).toFixed(1);

    const payload = {
      action: 'sendVideoCard',
      jid: chatJid,
      videoPath: clipPath,
      title: `🎬 ${session.title} — Episode ${session.epNum} (FULL)`,
      body:
        `⏱️ *Durasi:* ${formatTime(clampedStart)} - ${formatTime(totalDur)} (${sizeMb} MB)\n` +
        `🎞️ *Kualitas:* ${session.quality} • Sub Indo (Full Episode)\n` +
        `💡 Tap tombol di bawah untuk mundur/maju 10 detik atau lanjut episode`,
      footer: 'Xenius Anime Player',
      buttons: [
        { text: '⏪ -10 Detik', id: `.animeseek ${session.id} -10` },
        { text: '⏩ +10 Detik', id: `.animeseek ${session.id} +10` },
        { text: '⏭️ Ep Berikutnya', id: `.animeep ${session.query} ${Number(session.epNum) + 1}` }
      ]
    };

    const res = await fetch('http://127.0.0.1:8766/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) {
      throw new Error(json.error || `HTTP ${res.status}`);
    }
  } finally {
    try { if (fs.existsSync(clipPath)) fs.unlinkSync(clipPath); } catch (_) {}
  }
}
async function fetchJikanMeta(query) {
  try {
    const res = await fetch(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(query)}&limit=7&sfw=true`, {
      headers: { 'User-Agent': UA, 'Accept': 'application/json' }
    });
    const json = await res.json();
    return Array.isArray(json?.data) ? json.data : [];
  } catch {
    return [];
  }
}

module.exports = [
  {
    name: 'anime',
    aliases: ['nonton', 'animesearch'],
    category: 'anime',
    description: 'Cari anime dengan kartu slide carousel + tombol langsung tonton',
    async execute({ m, text, reply }) {
      if (!text) {
        return reply('⚠️ Masukkan judul anime!\nContoh:\n• *.anime Sousou no Frieren*\n• *.animeep Sousou no Frieren 1*');
      }
      await reply(`🎬 Mencari anime: *${text}*...`);
      try {
        const jikanList = await fetchJikanMeta(text);
        if (!jikanList.length) {
          return reply(`❌ Anime *"${text}"* tidak ditemukan.`);
        }

        const cards = [];
        for (let i = 0; i < Math.min(jikanList.length, 7); i++) {
          const meta = jikanList[i];
          const thumbUrl = meta?.images?.jpg?.large_image_url || meta?.images?.jpg?.image_url;
          const epsCount = meta?.episodes || '?';
          const score = meta?.score ? `⭐ ${meta.score}` : '⭐ N/A';
          if (!thumbUrl) continue;

          try {
            const imgRes = await fetch(thumbUrl, { headers: { 'User-Agent': UA } });
            if (!imgRes.ok) continue;
            const imgB64 = Buffer.from(await imgRes.arrayBuffer()).toString('base64');
            cards.push({
              imageBase64: imgB64,
              title: `🎬 ${meta.title} (${i + 1}/${Math.min(jikanList.length, 7)})`,
              body: `${score} • Total Ep: ${epsCount}\nKetik: .animeep ${meta.title} 1`,
              footer: 'Geser ke samping 👉',
              buttonText: 'Info MyAnimeList',
              buttonUrl: meta.url || `https://myanimelist.net/anime.php?q=${encodeURIComponent(meta.title)}`
            });
          } catch (_) {}
        }

        if (cards.length) {
          const cRes = await fetch('http://127.0.0.1:8766/action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'sendCarousel',
              jid: m.chat,
              body: `🎬 *HASIL PENCARIAN ANIME: ${text}*\n• Geser kartu ke samping untuk melihat judul\n• Ketik *.animeep <judul> <episode>* untuk memutar player video`,
              footer: 'Xenius Anime',
              cards
            })
          });
          const cJson = await cRes.json().catch(() => ({}));
          if (cRes.ok && cJson.ok) return;
        }

        const lines = jikanList.map((x, idx) => `${idx + 1}. *${x.title}* (⭐ ${x.score || '-'} | Ep: ${x.episodes || '?'})`);
        await reply(`🎬 *HASIL ANIME: ${text}*\n\n${lines.join('\n')}\n\nKetik *.animeep ${jikanList[0].title} 1* untuk menonton.`);
      } catch (e) {
        await reply(`❌ Gagal mencari anime: ${e.message}`);
      }
    }
  },
  {
    name: 'animeep',
    aliases: ['eps', 'watch', 'nontonep'],
    category: 'anime',
    description: 'Tonton anime 1-slide video dengan layer judul & tombol -10s / +10s',
    async execute({ m, text, reply }) {
      const match = String(text || '').trim().match(/^(.+?)\s+(\d+(?:\.\d+)?)(?:\s+(\d+:\d+(?::\d+)?))?$/);
      if (!match) {
        return reply(
          '⚠️ Format salah!\n' +
          'Gunakan: *.animeep <judul anime> <episode> [menit:detik]*\n' +
          'Contoh:\n' +
          '• *.animeep Sousou no Frieren 1*\n' +
          '• *.animeep Sousou no Frieren 1 05:30*'
        );
      }

      const query = match[1].trim();
      const epNum = match[2].trim();
      const startSec = parseTimestamp(match[3]);

      await reply(`⏳ Menyiapkan *${query}* Episode *${epNum}* (Sub Indo + Layer Judul)...`);
      try {
        const streamInfo = await resolveOtakudesuStream(query, epNum);
        const cacheKey = crypto.createHash('md5').update(`${streamInfo.title}_ep${epNum}`).digest('hex').slice(0, 12);

        await reply(`📥 Memuat episode *${streamInfo.title}* Ep *${epNum}* [${streamInfo.quality}]...`);
        const cachedPath = await ensureCachedEpisode(cacheKey, streamInfo);
        const duration = await getVideoDuration(cachedPath);

        const sessionId = crypto.randomBytes(3).toString('hex');
        const session = {
          id: sessionId,
          query,
          title: streamInfo.title,
          epNum,
          quality: streamInfo.quality,
          cachedPath,
          duration,
          currentSec: startSec
        };
        sessions.set(sessionId, session);

        await sendPlayerSlide(m.chat, session, startSec);
      } catch (e) {
        await reply(`❌ Gagal memutar episode: ${e.message}`);
      }
    }
  },
  {
    name: 'animeseek',
    aliases: ['seekanime'],
    category: 'anime',
    description: 'Kontrol geser waktu video anime (-10s / +10s)',
    async execute({ m, text, reply }) {
      const parts = String(text || '').trim().split(/\s+/);
      const sessionId = parts[0];
      const delta = parseInt(parts[1] || '0', 10);

      const session = sessions.get(sessionId);
      if (!session || !fs.existsSync(session.cachedPath)) {
        return reply('⚠️ Sesi pemutar sudah kedaluwarsa. Jalankan ulang *.animeep <judul> <episode>*.');
      }

      const nextSec = Math.max(0, (session.currentSec || 0) + delta);
      await reply(`⏩ Menggeser ke *${formatTime(nextSec)}* (${delta >= 0 ? `+${delta}s` : `${delta}s`})...`);
      try {
        await sendPlayerSlide(m.chat, session, nextSec);
      } catch (e) {
        await reply(`❌ Gagal menggeser waktu: ${e.message}`);
      }
    }
  },
  {
    name: 'animejadwal',
    aliases: ['jadwalanime', 'ongoing'],
    category: 'anime',
    description: 'Cek jadwal anime ongoing yang tayang hari ini',
    async execute({ reply }) {
      const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
      const hariIndo = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
      const d = new Date();
      const dayEn = days[d.getDay()];
      const dayId = hariIndo[d.getDay()];

      await reply(`📅 Mengambil jadwal anime hari *${dayId}*...`);
      try {
        const res = await fetch(`https://api.jikan.moe/v4/schedules?filter=${dayEn}&limit=12&sfw=true`, {
          headers: { 'User-Agent': UA, 'Accept': 'application/json' }
        });
        const json = await res.json();
        const list = json?.data || [];
        if (!list.length) return reply('Tidak ada jadwal anime ditemukan hari ini.');

        const lines = list.map((a, i) =>
          `${i + 1}. *${a.title}*\n   ⭐ ${a.score || '-'} | Ep: ${a.episodes || '?'} | Jam: ${a.broadcast?.time || '-'} JST`
        );
        await reply(`📅 *JADWAL ANIME ONGOING (${dayId.toUpperCase()})*\n\n${lines.join('\n\n')}\n\nKetik *.animeep <judul> <episode>* untuk menonton.`);
      } catch (e) {
        await reply(`❌ Gagal memuat jadwal: ${e.message}`);
      }
    }
  }
];
