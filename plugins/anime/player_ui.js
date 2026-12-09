const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const state = global.__xeniusAnimePlayer || (global.__xeniusAnimePlayer = {
  streams: new Map(),
  publicBaseUrl: '',
  port: 0,
  started: false,
  cfProc: null
});

async function resolveDohIp(hostname) {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) return hostname;
  try {
    const res = await fetch(`https://1.1.1.1/dns-query?name=${encodeURIComponent(hostname)}&type=A`, {
      headers: { Accept: 'application/dns-json' },
      signal: AbortSignal.timeout(5000)
    });
    const json = await res.json();
    const ans = (json.Answer || []).find(a => a.type === 1 && a.data);
    return ans ? ans.data : '';
  } catch {
    return '';
  }
}

async function dohCurl(targetUrl, { method = 'GET', postData = '', headers = {} } = {}) {
  const u = new URL(targetUrl);
  const ip = await resolveDohIp(u.hostname);
  const args = ['-sSL', '--compressed', '--max-time', '20', '-A', UA];
  if (ip) args.push('--resolve', `${u.hostname}:443:${ip}`);
  if (method === 'POST') args.push('-X', 'POST', '-d', postData);
  for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`);
  args.push(targetUrl);
  const { stdout } = await execFileAsync('curl', args, { maxBuffer: 15 * 1024 * 1024 });
  return stdout;
}

function unpackDeanEdwards(packedScript) {
  const m = packedScript.match(/\}\('([\s\S]*?)',\s*(\d+),\s*(\d+),\s*'([\s\S]*?)'\.split\('\|'\)/);
  if (!m) return '';
  let payload = m[1];
  const radix = parseInt(m[2], 10);
  let count = parseInt(m[3], 10);
  const symtab = m[4].split('|');
  const alphabet = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const encodeBase = (c) => (c < radix ? '' : encodeBase(Math.floor(c / radix))) + (c % radix > 35 ? String.fromCharCode((c % radix) + 29) : alphabet[c % radix]);
  const dict = {};
  while (count--) dict[encodeBase(count)] = symtab[count] || encodeBase(count);
  return payload.replace(/\b\w+\b/g, (w) => (dict[w] !== undefined ? dict[w] : w));
}

const SAMEHADAKU_MIRRORS = [
  'https://v2.samehadaku.how',
  'https://v1.samehadaku.how',
  'https://samehadaku.email',
  'https://samehadaku.now',
  'https://samehadaku.care',
  'https://samehadaku.mba'
];

const OTAKUDESU_MIRRORS = [
  'https://otakudesu.cloud',
  'https://otakudesu.best',
  'https://otakudesu.cam'
];

async function fastCurl(targetUrl, { method = 'GET', postData = '', headers = {}, timeoutSec = 12 } = {}) {
  const u = new URL(targetUrl);
  const ip = await resolveDohIp(u.hostname);
  const buildArgs = (useResolve) => {
    const args = ['-sSL', '--compressed', '--max-time', String(timeoutSec), '-A', UA];
    if (useResolve && ip) args.push('--resolve', `${u.hostname}:443:${ip}`);
    if (method === 'POST') args.push('-X', 'POST', '-d', postData);
    for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`);
    args.push(targetUrl);
    return args;
  };

  try {
    const { stdout } = await execFileAsync('curl', buildArgs(true), { maxBuffer: 15 * 1024 * 1024 });
    if (stdout && stdout.length > 50) return stdout;
  } catch (_) {}

  const { stdout } = await execFileAsync('curl', buildArgs(false), { maxBuffer: 15 * 1024 * 1024 });
  return stdout;
}

function slugifyTitle(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

function scoreAnimeCandidate(url, baseTitle, targetSeason) {
  const slug = url.replace(/\/+$/, '').split('/').pop()?.toLowerCase() || '';
  const targetSlug = slugifyTitle(baseTitle);
  const tokens = baseTitle.toLowerCase().split(/\s+/).filter(w => w.length > 2);

  let score = 0;
  if (slug === targetSlug || slug === `${targetSlug}-sub-indo`) score += 80;
  for (const t of tokens) {
    if (slug.includes(t)) score += 15;
  }

  const sMatch = slug.match(/(?:season-|s)(\d+)(?:-|$)/i);
  const urlSeason = sMatch ? sMatch[1] : '1';
  const isExtra = /(?:part-|cour-)[2-9]|movie|ova|special|bd/i.test(slug);

  if (targetSeason) {
    score += (urlSeason === targetSeason) ? 120 : -120;
  } else {
    if (urlSeason === '1' && !isExtra) score += 100;
    else score -= 110;
  }
  return score;
}

function normalizeExtractedUrl(rawUrl, baseOrigin) {
  if (!rawUrl) return '';
  let u = rawUrl
    .replace(/\\\//g, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/&amp;/gi, '&')
    .trim();
  if (u.startsWith('//')) u = `https:${u}`;
  else if (u.startsWith('/')) u = `${baseOrigin}${u}`;
  return /^https?:\/\//i.test(u) ? u : '';
}

function convertDirectHostUrl(url) {
  if (!url) return '';
  const pd = url.match(/pixeldrain\.com\/(?:u|l)\/([a-zA-Z0-9]+)/i);
  if (pd) return `https://pixeldrain.com/api/file/${pd[1]}`;
  return url;
}

function extractVideoUrlsFromHtml(html, baseOrigin) {
  if (!html) return [];
  let corpus = html.replace(/\\\//g, '/').replace(/\\u0026/gi, '&');

  for (const m of html.matchAll(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?<\/script>/gi)) {
    const unpacked = unpackDeanEdwards(m[0]);
    if (unpacked) corpus += '\n' + unpacked.replace(/\\\//g, '/');
  }

  for (const m of html.matchAll(/atob\(\s*["']([A-Za-z0-9+/=]{16,})["']\s*\)/g)) {
    try {
      const decoded = Buffer.from(m[1], 'base64').toString('utf8');
      if (/https?:\/\//i.test(decoded)) corpus += '\n' + decoded.replace(/\\\//g, '/');
    } catch (_) {}
  }

  const found = [];
  const patterns = [
    /["']((?:https?:)?\/\/[^"'\s<>]+\.(?:m3u8|mp4)(?:\?[^"'\s<>]*)?)["']/gi,
    /["']((?:https?:)?\/\/[^"'\s<>]*googlevideo\.com\/videoplayback[^"'\s<>]*)["']/gi,
    /["']((?:https?:)?\/\/[^"'\s<>]*blogger\.com\/video(?:\.g|-play\.mp4)[^"'\s<>]*)["']/gi,
    /["']((?:https?:)?\/\/[^"'\s<>]*pixeldrain\.com\/(?:u|api\/file)\/[a-zA-Z0-9]+[^"'\s<>]*)["']/gi,
    /(?:file|src|source|video_url|stream_url|play_url|vs)\s*[:=]\s*["']((?:https?:)?\/\/[^"'\s<>]+)["']/gi,
    /<source[^>]+src=["']([^"'\s<>]+)["']/gi
  ];

  for (const rx of patterns) {
    for (const m of corpus.matchAll(rx)) {
      let clean = normalizeExtractedUrl(m[1], baseOrigin);
      if (!clean) continue;
      if (/\.(?:js|css|png|jpg|jpeg|webp|svg|woff2?|ico|html?)(?:\?|$)/i.test(clean)) continue;
      clean = convertDirectHostUrl(clean);
      found.push(clean);
    }
  }

  return [...new Set(found)];
}

async function extractDirectVideoFromEmbed(embedUrl, referer, depth = 0) {
  if (!embedUrl || depth > 3) return null;
  const directConverted = convertDirectHostUrl(embedUrl);
  if (directConverted !== embedUrl) {
    return { streamUrl: directConverted, referer, embedUrl };
  }

  try {
    const embedOrigin = new URL(embedUrl).origin;
    const playerHtml = await fastCurl(embedUrl, { headers: { Referer: referer }, timeoutSec: 12 });

    const urls = extractVideoUrlsFromHtml(playerHtml, embedOrigin);
    const chosen = urls.find(u => u.includes('.m3u8'))
      || urls.find(u => /googlevideo|blogger\.com|pixeldrain|\.mp4/i.test(u))
      || urls[0];
    if (chosen) {
      return { streamUrl: chosen, referer: `${embedOrigin}/`, embedUrl };
    }

    const metaRedir = playerHtml.match(/<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"'\s>]+)/i)?.[1];
    if (metaRedir) {
      const nextUrl = new URL(metaRedir, embedUrl).href;
      if (nextUrl !== embedUrl) {
        const res = await extractDirectVideoFromEmbed(nextUrl, embedUrl, depth + 1);
        if (res) return res;
      }
    }

    const nestedIframes = [...playerHtml.matchAll(/<iframe[^>]+src=["']([^"']+)["']/gi)]
      .map(m => { try { return new URL(m[1], embedUrl).href; } catch { return ''; } })
      .filter(u => u && u !== embedUrl && !/googleads|doubleclick|facebook|twitter|histats/i.test(u));

    for (const innerUrl of nestedIframes.slice(0, 4)) {
      const res = await extractDirectVideoFromEmbed(innerUrl, embedUrl, depth + 1);
      if (res) return res;
    }
  } catch (_) {}
  return null;
}

async function getActiveSamehadakuBase() {
  for (const domain of SAMEHADAKU_MIRRORS) {
    try {
      const html = await fastCurl(`${domain}/`, { headers: { Referer: `${domain}/` }, timeoutSec: 6 });
      if (html && html.length > 2000 && !/Just a moment|cf-browser-verification/i.test(html)) {
        const canonical = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["'](https?:\/\/[^"'\/]+)/i)?.[1];
        return canonical || domain;
      }
    } catch (_) {}
  }
  return '';
}

async function findSamehadakuAnimeUrl(base, rawQuery) {
  if (!base) return '';
  const normQuery = rawQuery.replace(/season\s*(\d+)/gi, 'Season $1').replace(/s(\d+)$/gi, 'Season $1').trim();
  const baseTitle = normQuery.replace(/\b(?:season|part|cour)\s*\d+\b/gi, '').trim();
  const seasonMatch = normQuery.match(/\b(?:season|s)\s*(\d+)\b/i);
  const targetSeason = seasonMatch ? seasonMatch[1] : '';
  const baseSlug = slugifyTitle(baseTitle);

  const foundUrls = new Set();

  if ((!targetSeason || targetSeason === '1') && baseSlug) {
    for (const directSlug of [baseSlug, `${baseSlug}-sub-indo`]) {
      const testUrl = `${base}/anime/${directSlug}/`;
      try {
        const html = await fastCurl(testUrl, { headers: { Referer: `${base}/` }, timeoutSec: 7 });
        if (html && html.length > 3000 && !/Nothing Found|Halaman tidak ditemukan|Error 404/i.test(html) && /<title>/i.test(html)) {
          return testUrl;
        }
      } catch (_) {}
    }
  }

  const candidates = [normQuery];
  if (baseTitle && baseTitle.toLowerCase() !== normQuery.toLowerCase()) {
    candidates.push(baseTitle);
  }
  const words = baseTitle.split(/\s+/).filter(Boolean);
  if (words.length >= 3) {
    candidates.push(words.slice(0, 3).join(' '));
  }

  const tried = new Set();
  for (const q of candidates) {
    const key = q.toLowerCase().trim();
    if (!key || tried.has(key)) continue;
    tried.add(key);

    for (const pagePath of [`/?s=${encodeURIComponent(q)}`, `/page/2/?s=${encodeURIComponent(q)}`]) {
      try {
        const sHtml = await fastCurl(`${base}${pagePath}`, { headers: { Referer: `${base}/` }, timeoutSec: 8 });
        const matches = [...sHtml.matchAll(/href=["']((?:https?:\/\/[^"']+)?\/anime\/[^"'\/?#]+\/?)["']/gi)]
          .map(x => { try { return new URL(x[1], base).href; } catch { return ''; } })
          .filter(u => u && !/\/anime\/?$/i.test(u));

        for (const u of matches) foundUrls.add(u);

        const rankedNow = [...foundUrls].sort((a, b) =>
          scoreAnimeCandidate(b, baseTitle, targetSeason) - scoreAnimeCandidate(a, baseTitle, targetSeason)
        );
        if (rankedNow.length && scoreAnimeCandidate(rankedNow[0], baseTitle, targetSeason) >= 90) {
          return rankedNow[0];
        }
      } catch (_) {}
    }
  }

  const ranked = [...foundUrls].sort((a, b) =>
    scoreAnimeCandidate(b, baseTitle, targetSeason) - scoreAnimeCandidate(a, baseTitle, targetSeason)
  );
  return ranked[0] || '';
}

async function resolveOtakudesuFallback(query, epNum) {
  const normQuery = query.replace(/season\s*(\d+)/gi, 'Season $1').replace(/s(\d+)$/gi, 'Season $1').trim();
  const baseTitle = normQuery.replace(/\b(?:season|part|cour)\s*\d+\b/gi, '').trim();
  const seasonMatch = normQuery.match(/\b(?:season|s)\s*(\d+)\b/i);
  const targetSeason = seasonMatch ? seasonMatch[1] : '';

  for (const oBase of OTAKUDESU_MIRRORS) {
    try {
      const sHtml = await fastCurl(`${oBase}/?s=${encodeURIComponent(baseTitle)}&post_type=anime`, {
        headers: { Referer: `${oBase}/` },
        timeoutSec: 10
      });
      const links = [...new Set(
        [...sHtml.matchAll(/href=["'](https?:\/\/[^"']*otakudesu[^"']*\/anime\/[^"'\/?#]+\/?)["']/gi)].map(x => x[1])
      )];
      if (!links.length) continue;

      links.sort((a, b) => scoreAnimeCandidate(b, baseTitle, targetSeason) - scoreAnimeCandidate(a, baseTitle, targetSeason));
      const animeUrl = links[0];
      const animeHtml = await fastCurl(animeUrl, { headers: { Referer: `${oBase}/` }, timeoutSec: 10 });
      const title = (animeHtml.match(/<title>([^<]+)<\/title>/i)?.[1] || query)
        .replace(/\s*Subtitle Indonesia.*$/i, '')
        .replace(/\s*Sub Indo.*$/i, '')
        .replace(/\s*\|\s*Otakudesu.*$/i, '')
        .trim();

      const epItems = [...animeHtml.matchAll(/<a[^>]+href=["'](https?:\/\/[^"']*otakudesu[^"']*\/episode\/[^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
        .map(m => ({ url: m[1], text: m[2].replace(/<[^>]+>/g, '').trim() }));

      let epObj = epItems.find(e =>
        new RegExp(`(?:episode|eps?|ep)-?0*${epNum}(?:[-\/]|$)`, 'i').test(e.url) ||
        new RegExp(`(?:Episode|Eps?|Ep)\\s*0*${epNum}\\b`, 'i').test(e.text)
      );
      if (!epObj && epItems.length >= Number(epNum)) {
        epObj = [...epItems].reverse()[Number(epNum) - 1];
      }
      if (!epObj) continue;

      const epHtml = await fastCurl(epObj.url, { headers: { Referer: animeUrl }, timeoutSec: 10 });
      const activeOrigin = new URL(epObj.url).origin;
      const embedCandidates = [];

      // 1. Deteksi pasangan nonceAction & streamAction Otakudesu secara otomatis
      const hexActions = [...new Set([...epHtml.matchAll(/action\s*:\s*["']([a-f0-9]{32})["']/gi)].map(m => m[1]))];
      let nonceToken = '';
      let streamAction = '2a3505c93b0035d3f455df82bf976b84';

      for (const act of hexActions) {
        try {
          const testNonce = await fastCurl(`${activeOrigin}/wp-admin/admin-ajax.php`, {
            method: 'POST',
            postData: `action=${encodeURIComponent(act)}`,
            headers: { Referer: epObj.url, 'X-Requested-With': 'XMLHttpRequest' },
            timeoutSec: 6
          });
          const parsed = JSON.parse(testNonce);
          if (parsed && typeof parsed.data === 'string' && parsed.data.length >= 6 && parsed.data.length <= 32) {
            nonceToken = parsed.data;
            streamAction = hexActions.find(x => x !== act) || streamAction;
            break;
          }
        } catch (_) {}
      }

      const mirrorMatches = [...epHtml.matchAll(/data-content=["']([^"']+)["']/gi)].map(m => m[1]);
      for (const b64 of mirrorMatches.slice(0, 12)) {
        try {
          const payload = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
          if (!payload.id || payload.i === undefined || !payload.q) continue;
          let postBody = `id=${encodeURIComponent(payload.id)}&i=${encodeURIComponent(payload.i)}&q=${encodeURIComponent(payload.q)}&action=${encodeURIComponent(streamAction)}`;
          if (nonceToken) postBody += `&nonce=${encodeURIComponent(nonceToken)}`;
          const ajaxRes = await fastCurl(`${activeOrigin}/wp-admin/admin-ajax.php`, {
            method: 'POST',
            postData: postBody,
            headers: { Referer: epObj.url, 'X-Requested-With': 'XMLHttpRequest' },
            timeoutSec: 8
          });
          const dataObj = JSON.parse(ajaxRes);
          const decodedHtml = Buffer.from(dataObj.data || '', 'base64').toString('utf8');
          const mSrc = decodedHtml.match(/src=["']([^"']+)["']/i)?.[1];
          if (mSrc) {
            embedCandidates.push({
              url: new URL(mSrc, epObj.url).href,
              quality: String(payload.q).includes('720') ? '720p' : (String(payload.q).includes('360') ? '360p' : '480p')
            });
          }
        } catch (_) {}
      }

      // 2. Ambil tautan Pixeldrain langsung dari daftar download di bawah pemutar
      const dlLinks = [...epHtml.matchAll(/<a[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>/gi)]
        .map(m => m[1])
        .filter(u => /pixeldrain\.com\/u\//i.test(u));
      for (const dlUrl of [...new Set(dlLinks)]) {
        embedCandidates.push({ url: dlUrl, quality: '720p' });
      }

      const defaultIframe = epHtml.match(/<div[^>]+id=["']pembed["'][\s\S]*?<iframe[^>]+src=["']([^"']+)["']/i)?.[1]
        || epHtml.match(/<iframe[^>]+src=["'](https?:\/\/[^"']+)["']/i)?.[1];
      if (defaultIframe) {
        embedCandidates.push({ url: new URL(defaultIframe, epObj.url).href, quality: '480p' });
      }

      embedCandidates.sort((a, b) => {
        const scoreA = (a.url.includes('pixeldrain') ? 30 : 0) + (a.quality === '720p' ? 15 : 0);
        const scoreB = (b.url.includes('pixeldrain') ? 30 : 0) + (b.quality === '720p' ? 15 : 0);
        return scoreB - scoreA;
      });

      for (const cand of embedCandidates) {
        const direct = await extractDirectVideoFromEmbed(cand.url, epObj.url);
        if (direct) {
          return {
            title,
            epNum,
            quality: cand.quality,
            streamUrl: direct.streamUrl,
            referer: direct.referer,
            embedUrl: cand.url
          };
        }
      }

      if (embedCandidates.length) {
        const fallbackUrl = embedCandidates[0].url;
        return {
          title,
          epNum,
          quality: embedCandidates[0].quality,
          streamUrl: fallbackUrl,
          referer: `${oBase}/`,
          embedUrl: fallbackUrl,
          embedOnly: true
        };
      }
    } catch (_) {}
  }
  return null;
}

async function resolveAnimeStream(query, epNum) {
  const base = await getActiveSamehadakuBase();
  const animePageUrl = await findSamehadakuAnimeUrl(base, query);

  if (animePageUrl) {
    const animeHtml = await fastCurl(animePageUrl, { headers: { Referer: `${base}/` }, timeoutSec: 10 });
    const titleMatch = animeHtml.match(/<title>([^<]+)<\/title>/i);
    const title = (titleMatch?.[1] || query)
      .replace(/\s*Sub Indo.*$/i, '')
      .replace(/\s*Subtitle Indonesia.*$/i, '')
      .replace(/\s*-\s*Samehadaku.*$/i, '')
      .trim();

    const listBlock = animeHtml.match(/<div[^>]+class=["'][^"']*lstepsiode[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i)?.[1] || '';
    let epItems = [];

    if (listBlock) {
      epItems = [...listBlock.matchAll(/<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
        .map(m => {
          try {
            return {
              url: new URL(m[1], animePageUrl).href,
              text: m[2].replace(/<[^>]+>/g, '').trim()
            };
          } catch { return null; }
        })
        .filter(x => x && !x.url.includes('/anime/') && !x.url.includes('/genre/') && !x.url.includes('/batch'));
    }

    if (!epItems.length) {
      epItems = [...animeHtml.matchAll(/<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
        .map(m => {
          try {
            return {
              url: new URL(m[1], animePageUrl).href,
              text: m[2].replace(/<[^>]+>/g, '').trim()
            };
          } catch { return null; }
        })
        .filter(x => x && !x.url.includes('/anime/') && !x.url.includes('/genre/') && !x.url.includes('/batch') && /(?:episode|eps?|ep)-?\d+|-\d+-sub-indo/i.test(x.url));
    }

    let epObj = epItems.find(e =>
      new RegExp(`(?:episode|eps?|ep)?-?0*${epNum}(?:-sub-indo|[-\/]|$)`, 'i').test(e.url) ||
      new RegExp(`(?:Episode|Eps?|Ep)?\\s*0*${epNum}\\b`, 'i').test(e.text)
    );
    if (!epObj && epItems.length >= Number(epNum)) {
      epObj = [...epItems].reverse()[Number(epNum) - 1];
    }

    if (epObj) {
      const epHtml = await fastCurl(epObj.url, { headers: { Referer: animePageUrl }, timeoutSec: 10 });
      const activeOrigin = new URL(epObj.url).origin;

      const playerOpts = [];
      const optRegex = /<div[^>]+class=["'][^"']*east_player_option[^"']*["'][^>]*>/gi;
      for (const m of epHtml.matchAll(optRegex)) {
        const tag = m[0];
        const post = tag.match(/data-post=["']([^"']+)["']/i)?.[1];
        const nume = tag.match(/data-nume=["']([^"']+)["']/i)?.[1];
        const type = tag.match(/data-type=["']([^"']+)["']/i)?.[1] || 'schtml';
        if (post && nume) playerOpts.push({ post, nume, type });
      }

      let fallbackEmbedUrl = '';
      const directIframe = epHtml.match(/<div[^>]+id=["']player_embed["'][\s\S]*?<iframe[^>]+src=["']([^"']+)["']/i);
      if (directIframe && directIframe[1]) {
        fallbackEmbedUrl = new URL(directIframe[1], epObj.url).href;
      }

      for (const opt of playerOpts.slice(0, 6)) {
        try {
          const embHtml = await fastCurl(`${activeOrigin}/wp-admin/admin-ajax.php`, {
            method: 'POST',
            postData: `action=player_ajax&post=${encodeURIComponent(opt.post)}&nume=${encodeURIComponent(opt.nume)}&type=${encodeURIComponent(opt.type)}`,
            headers: { Referer: epObj.url, 'X-Requested-With': 'XMLHttpRequest' },
            timeoutSec: 8
          });
          const srcMatch = embHtml.match(/src=["']([^"']+)["']/i);
          if (!srcMatch) continue;

          const embedUrl = new URL(srcMatch[1], epObj.url).href;
          if (!fallbackEmbedUrl) fallbackEmbedUrl = embedUrl;

          const direct = await extractDirectVideoFromEmbed(embedUrl, `${activeOrigin}/`);
          if (direct) {
            return {
              title,
              epNum,
              quality: '720p',
              streamUrl: direct.streamUrl,
              referer: direct.referer,
              embedUrl
            };
          }
        } catch (_) {}
      }

      if (fallbackEmbedUrl) {
        const directFb = await extractDirectVideoFromEmbed(fallbackEmbedUrl, `${activeOrigin}/`);
        if (directFb) {
          return {
            title,
            epNum,
            quality: '720p',
            streamUrl: directFb.streamUrl,
            referer: directFb.referer,
            embedUrl: fallbackEmbedUrl
          };
        }
        return { title, epNum, quality: '480p', streamUrl: fallbackEmbedUrl, referer: `${base}/`, embedUrl: fallbackEmbedUrl, embedOnly: true };
      }
    }
  }

  const backup = await resolveOtakudesuFallback(query, epNum);
  if (backup) return backup;

  throw new Error(`Episode ${epNum} untuk "${query}" tidak ditemukan di server`);
}

async function renderDarkPlayerCardImage(meta, outPngPath) {
  const safeTitle = String(meta.title || 'Anime').replace(/[:'\\]/g, '').slice(0, 34);
  const subLine = `Episode ${meta.epNum}  |  ${meta.quality} Sub Indo`;
  const isHls = meta.streamUrl.includes('.m3u8');
  const statusLine = `STREAMING  |  MIME: ${isHls ? 'video/mp2t' : 'video/mp4'}  |  READY`;
  const font = '/data/data/com.termux/files/usr/share/fonts/TTF/DejaVuSans-Bold.ttf';
  const fontArg = fs.existsSync(font) ? `fontfile=${font}:` : '';

  const filter = [
    'color=c=#0b1117:s=720x540:d=1',
    'drawbox=x=24:y=20:w=672:h=330:color=#121b22:t=fill',
    'drawbox=x=24:y=20:w=672:h=330:color=#222e35:t=2',
    `drawtext=${fontArg}text='NOW PLAYING ANIME':fontcolor=#aebac1:fontsize=16:x=48:y=42`,
    `drawtext=${fontArg}text='${safeTitle}':fontcolor=#ffffff:fontsize=26:x=48:y=72`,
    `drawtext=${fontArg}text='${subLine}':fontcolor=#8696a0:fontsize=18:x=48:y=110`,
    'drawbox=x=48:y=155:w=624:h=6:color=#2a3942:t=fill',
    'drawbox=x=48:y=155:w=180:h=6:color=#00a884:t=fill',
    `drawtext=${fontArg}text='00\\:00':fontcolor=#8696a0:fontsize=15:x=48:y=172`,
    `drawtext=${fontArg}text='24\\:10':fontcolor=#8696a0:fontsize=15:x=622:y=172`,
    `drawtext=${fontArg}text='|<  (-10s)          [  PLAY  ]          (+10s)  >|':fontcolor=#e9edef:fontsize=20:x=155:y=225`,
    'drawbox=x=48:y=280:w=624:h=46:color=#182229:t=fill',
    `drawtext=${fontArg}text='VOL  ========================O====  100%':fontcolor=#00a884:fontsize=16:x=70:y=295`,
    'drawbox=x=24:y=368:w=672:h=150:color=#121b22:t=fill',
    'drawbox=x=24:y=368:w=672:h=150:color=#222e35:t=2',
    `drawtext=${fontArg}text='STREAM MONITOR':fontcolor=#aebac1:fontsize=16:x=48:y=388`,
    `drawtext=${fontArg}text='[ STREAMING ]':fontcolor=#00a884:fontsize=15:x=545:y=388`,
    `drawtext=${fontArg}text='${statusLine}':fontcolor=#ffffff:fontsize=17:x=48:y=428`,
    `drawtext=${fontArg}text='Manifest loaded. Ready to play.':fontcolor=#8696a0:fontsize=15:x=48:y=468`
  ].join(',');

  await execFileAsync('ffmpeg', ['-y', '-f', 'lavfi', '-i', filter, '-frames:v', '1', outPngPath], { timeout: 15000 });
}

function buildPlayerHtml(id, meta) {
  const isHls = meta.streamUrl.includes('.m3u8');
  const srcHost = new URL(meta.streamUrl).hostname;
  const rawEmbed = JSON.stringify(meta.embedUrl || '');
  const proxyEmbed = JSON.stringify('/proxy/' + id + '/embed');
  const isEmbedOnly = JSON.stringify(Boolean(meta.embedOnly));
  const isHlsJson = JSON.stringify(isHls);
  const srcUrlJson = JSON.stringify(isHls ? '/proxy/' + id + '/master.m3u8' : '/proxy/' + id + '/video.mp4');

  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>${meta.title} - Ep ${meta.epNum}</title>
<script src="https://cdn.jsdelivr.net/npm/hls.js@1.5.15/dist/hls.min.js"></script>
<style>
  *{box-sizing:border-box;margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
  body{background:#0b1117;color:#e9edef;padding:12px;display:flex;flex-direction:column;gap:12px;min-height:100vh}
  .card{background:#121b22;border:1px solid #222e35;border-radius:18px;padding:16px;box-shadow:0 8px 24px rgba(0,0,0,.4)}
  .top-row{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:14px}
  .badge{font-size:11px;font-weight:700;letter-spacing:.8px;color:#aebac1;text-transform:uppercase}
  .sub-top{font-size:13px;color:#8696a0;margin-top:2px}
  .icon-btn{background:#1f2c34;border:none;color:#e9edef;width:36px;height:36px;border-radius:10px;display:flex;align-items:center;justify-content:center;cursor:pointer;font-size:16px}
  .video-wrap{position:relative;width:100%;aspect-ratio:16/9;background:#000;border-radius:14px;overflow:hidden;margin-bottom:14px}
  video,iframe{width:100%;height:100%;border:none;object-fit:contain;background:#000}
  .center-play{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.35);cursor:pointer;transition:.2s}
  .center-play.hidden{opacity:0;pointer-events:none}
  .play-circle{width:64px;height:64px;border-radius:50%;background:#fff;color:#0b1117;display:flex;align-items:center;justify-content:center;font-size:26px;padding-left:4px;box-shadow:0 4px 20px rgba(0,0,0,.5)}
  .title-main{font-size:20px;font-weight:700;color:#fff;margin-bottom:2px}
  .source-sub{font-size:13px;color:#8696a0;margin-bottom:12px}
  .direct-btn{display:inline-block;background:#00a884;color:#0b1117;font-weight:700;font-size:12px;padding:7px 14px;border-radius:9px;text-decoration:none;margin-bottom:14px}
  .seek-wrap{width:100%;margin-bottom:4px}
  input[type=range]{-webkit-appearance:none;width:100%;height:4px;background:#2a3942;border-radius:4px;outline:none}
  input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;border-radius:50%;background:#fff;cursor:pointer}
  .time-row{display:flex;justify-content:space-between;font-size:12px;color:#8696a0;margin-bottom:16px}
  .controls{display:flex;justify-content:center;align-items:center;gap:36px;margin-bottom:18px}
  .ctrl-btn{background:none;border:none;color:#e9edef;font-size:22px;cursor:pointer;padding:8px}
  .bottom-bar{display:flex;align-items:center;gap:12px}
  .vol-slider{flex:1}
  .mon-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px}
  .status-pill{font-size:11px;font-weight:700;padding:4px 10px;border-radius:20px;background:#13382c;color:#00a884}
  .status-pill.err{background:#3b181c;color:#f15c6d}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:12px 0}
  .stat-box{background:#182229;border:1px solid #222e35;border-radius:10px;padding:10px}
  .stat-lbl{font-size:11px;color:#8696a0;margin-bottom:4px}
  .stat-val{font-size:14px;font-weight:700;color:#fff}
  .log-box{background:#0b1117;border:1px solid #1f2c34;border-radius:10px;padding:10px;font-family:monospace;font-size:12px;color:#8696a0;line-height:1.5;max-height:95px;overflow-y:auto}
</style>
</head>
<body>
  <div class="card">
    <div class="top-row">
      <div>
        <div class="badge">NOW PLAYING ANIME</div>
        <div class="sub-top">${meta.title} • Ep ${meta.epNum}</div>
      </div>
      <button class="icon-btn" id="btnSwitchMode" title="Ganti Mode Player">🔄</button>
    </div>

    <div class="video-wrap" id="videoBox">
      <video id="vid" playsinline preload="metadata"></video>
      <iframe id="embFrame" style="display:none" allowfullscreen allow="autoplay; fullscreen"></iframe>
      <div class="center-play" id="centerOverlay"><div class="play-circle">▶</div></div>
    </div>

    <div class="title-main">${meta.title} — Ep ${meta.epNum}</div>
    <div class="source-sub">Xenius Anime Stream • ${meta.quality} Sub Indo</div>
    <div id="altLinkWrap"></div>

    <div class="seek-wrap"><input type="range" id="seekBar" min="0" max="100" value="0" step="0.1"></div>
    <div class="time-row"><span id="curTime">00:00</span><span id="durTime">00:00</span></div>

    <div class="controls">
      <button class="ctrl-btn" id="btnBack" title="-10 Detik">⏮</button>
      <button class="ctrl-btn" id="btnPlay" title="Play/Pause">▶</button>
      <button class="ctrl-btn" id="btnFwd" title="+10 Detik">⏭</button>
    </div>

    <div class="bottom-bar">
      <button class="icon-btn" id="btnLoop">🔁</button>
      <button class="icon-btn" id="btnMute">🔊</button>
      <input type="range" class="vol-slider" id="volBar" min="0" max="1" step="0.05" value="1">
    </div>
  </div>

  <div class="card">
    <div class="mon-head">
      <div class="badge">STREAM MONITOR</div>
      <div class="status-pill" id="pillStatus">CONNECTING</div>
    </div>
    <div class="sub-top" id="hostLabel">${srcHost}</div>

    <div class="grid">
      <div class="stat-box"><div class="stat-lbl">MIME</div><div class="stat-val" id="stMime">${isHls ? 'video/mp2t' : 'video/mp4'}</div></div>
      <div class="stat-box"><div class="stat-lbl">Downloaded</div><div class="stat-val" id="stDown">0.00 MB</div></div>
      <div class="stat-box"><div class="stat-lbl">Quality</div><div class="stat-val">${meta.quality}</div></div>
      <div class="stat-box"><div class="stat-lbl">Progress</div><div class="stat-val" id="stProg">0%</div></div>
      <div class="stat-box"><div class="stat-lbl">Mode</div><div class="stat-val" id="stChunks">${isHls ? 'HLS' : 'MP4'}</div></div>
      <div class="stat-box"><div class="stat-lbl">Loop</div><div class="stat-val" id="stLoop">OFF</div></div>
    </div>

    <div class="log-box" id="logBox">Source: ${srcHost} (${isHls ? 'HLS' : 'MP4'})<br>Connecting to anime stream proxy...</div>
  </div>

<script>
  var vid = document.getElementById('vid');
  var embFrame = document.getElementById('embFrame');
  var seekBar = document.getElementById('seekBar');
  var curTime = document.getElementById('curTime');
  var durTime = document.getElementById('durTime');
  var btnPlay = document.getElementById('btnPlay');
  var overlay = document.getElementById('centerOverlay');
  var pill = document.getElementById('pillStatus');
  var logBox = document.getElementById('logBox');
  var chunks = 0, totalBytes = 0, embedStep = 0;

  function log(t) { logBox.innerHTML += '<br>' + t; logBox.scrollTop = logBox.scrollHeight; }
  function fmt(s) {
    if (!isFinite(s)) return '00:00';
    var m = Math.floor(s / 60), r = Math.floor(s % 60);
    return String(m).padStart(2,'0') + ':' + String(r).padStart(2,'0');
  }

  var rawEmbedUrl = ${rawEmbed};
  var proxyEmbedUrl = ${proxyEmbed};
  if (rawEmbedUrl) {
    document.getElementById('altLinkWrap').innerHTML = '<a class="direct-btn" href="' + rawEmbedUrl + '" target="_blank" rel="noopener">🌐 Buka Pemutar Eksternal</a>';
  }

  function switchToEmbed(reason) {
    if (!rawEmbedUrl && !proxyEmbedUrl) return;
    vid.pause();
    vid.style.display = 'none';
    overlay.classList.add('hidden');
    embFrame.style.display = 'block';
    if (embedStep === 0) {
      embedStep = 1;
      embFrame.src = proxyEmbedUrl;
      log(reason + ' -> Memuat lewat Proxy Embed...');
    } else if (embedStep === 1 && rawEmbedUrl) {
      embedStep = 2;
      embFrame.src = rawEmbedUrl;
      log('Beralih ke Embed langsung...');
    }
    pill.textContent = 'EMBED MODE';
    pill.classList.remove('err');
    document.getElementById('stChunks').textContent = 'EMBED';
  }

  document.getElementById('btnSwitchMode').onclick = function() { switchToEmbed('Manual switch'); };

  function togglePlay() {
    if (vid.paused) {
      vid.play().catch(function(e) { log('Play: ' + e.message); });
      btnPlay.textContent = '⏸';
      overlay.classList.add('hidden');
    } else {
      vid.pause();
      btnPlay.textContent = '▶';
      overlay.classList.remove('hidden');
    }
  }

  overlay.onclick = togglePlay;
  btnPlay.onclick = togglePlay;
  document.getElementById('btnBack').onclick = function() { vid.currentTime = Math.max(0, vid.currentTime - 10); };
  document.getElementById('btnFwd').onclick = function() { vid.currentTime = Math.min(vid.duration || 9999, vid.currentTime + 10); };
  document.getElementById('volBar').oninput = function(e) { vid.volume = e.target.value; };
  document.getElementById('btnMute').onclick = function() {
    vid.muted = !vid.muted;
    document.getElementById('btnMute').textContent = vid.muted ? '🔇' : '🔊';
  };
  document.getElementById('btnLoop').onclick = function() {
    vid.loop = !vid.loop;
    document.getElementById('stLoop').textContent = vid.loop ? 'ON' : 'OFF';
  };

  vid.ontimeupdate = function() {
    curTime.textContent = fmt(vid.currentTime);
    durTime.textContent = fmt(vid.duration);
    if (vid.duration) {
      var pct = (vid.currentTime / vid.duration) * 100;
      seekBar.value = pct;
      document.getElementById('stProg').textContent = Math.round(pct) + '%';
    }
  };
  seekBar.oninput = function() { if (vid.duration) vid.currentTime = (seekBar.value / 100) * vid.duration; };

  var embedOnly = ${isEmbedOnly};
  var isHls = ${isHlsJson};
  var srcUrl = ${srcUrlJson};

  if (embedOnly) {
    switchToEmbed('Menggunakan proxy embed');
  } else if (isHls && Hls.isSupported()) {
    var hls = new Hls({ enableWorker: true });
    hls.loadSource(srcUrl);
    hls.attachMedia(vid);
    hls.on(Hls.Events.MANIFEST_PARSED, function() {
      pill.textContent = 'STREAMING';
      log('HLS Manifest loaded. Tap Play.');
    });
    hls.on(Hls.Events.FRAG_LOADED, function(_, data) {
      chunks++;
      totalBytes += (data.frag && data.frag.stats ? data.frag.stats.total : 350000);
      document.getElementById('stChunks').textContent = chunks;
      document.getElementById('stDown').textContent = (totalBytes / 1048576).toFixed(2) + ' MB';
    });
    hls.on(Hls.Events.ERROR, function(_, data) {
      if (data.fatal) switchToEmbed('HLS error: ' + data.details);
    });
  } else {
    var connected = false;
    setTimeout(function() { if (!connected) switchToEmbed('Timeout koneksi MP4 proxy'); }, 10000);

    vid.src = srcUrl;
    vid.onloadedmetadata = function() {
      connected = true;
      pill.textContent = 'STREAMING';
      log('MP4 connected (' + fmt(vid.duration) + '). Tap Play.');
    };
    vid.oncanplay = function() { connected = true; pill.textContent = 'STREAMING'; };
    vid.onprogress = function() {
      if (vid.buffered.length && vid.duration) {
        var bufEnd = vid.buffered.end(vid.buffered.length - 1);
        document.getElementById('stDown').textContent = ((bufEnd / vid.duration) * 52).toFixed(2) + ' MB';
      }
    };
    vid.onerror = function() { switchToEmbed('MP4 blocked by CDN'); };
  }
</script>
</body>
</html>`;
}

function spawnTunnel(port) {
  if (state.cfProc && !state.cfProc.killed) return;
  const cf = spawn('cloudflared', ['tunnel', '--protocol', 'http2', '--heartbeat-interval', '10s', '--retries', '10', '--url', `http://127.0.0.1:${port}`]);
  state.cfProc = cf;
  cf.on('error', () => { state.cfProc = null; });
  cf.stderr.on('data', (chunk) => {
    const m = String(chunk).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
    if (m) state.publicBaseUrl = m[0];
  });
  cf.on('exit', () => {
    state.cfProc = null;
    state.publicBaseUrl = '';
    if (state.port) setTimeout(() => spawnTunnel(state.port), 3000);
  });
}

function spawnSshFallbackTunnel(port) {
  return new Promise((resolve) => {
    let resolved = false;
    const ssh = spawn('ssh', [
      '-o', 'StrictHostKeyChecking=no',
      '-o', 'UserKnownHostsFile=/dev/null',
      '-o', 'ServerAliveInterval=15',
      '-o', 'ExitOnForwardFailure=yes',
      '-R', `80:127.0.0.1:${port}`,
      'nokey@localhost.run'
    ]);
    state.cfProc = ssh;

    const handleOut = (chunk) => {
      const m = String(chunk).match(/https:\/\/[a-z0-9-]+\.lhr\.life/i);
      if (m && !resolved) {
        resolved = true;
        state.publicBaseUrl = m[0];
        resolve(m[0]);
      }
    };

    ssh.stdout.on('data', handleOut);
    ssh.stderr.on('data', handleOut);
    ssh.on('error', () => { if (!resolved) { resolved = true; resolve(''); } });
    ssh.on('exit', () => {
      if (state.cfProc === ssh) {
        state.cfProc = null;
        state.publicBaseUrl = '';
      }
      if (!resolved) { resolved = true; resolve(''); }
    });

    setTimeout(() => {
      if (!resolved) { resolved = true; resolve(''); }
    }, 10000);
  });
}

async function ensureTunnelReady(maxWaitMs = 12000) {
  if (state.publicBaseUrl && state.cfProc && !state.cfProc.killed && state.cfProc.exitCode === null) {
    return state.publicBaseUrl;
  }

  try { require('child_process').execSync('pkill -9 -f "cloudflared tunnel" 2>/dev/null || true'); } catch (_) {}
  if (state.cfProc) {
    try { state.cfProc.kill('SIGKILL'); } catch (_) {}
    state.cfProc = null;
  }
  state.publicBaseUrl = '';

  // 1. Coba cloudflared maksimal 10 detik
  if (state.port) spawnTunnel(state.port);
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    if (state.publicBaseUrl) {
      await new Promise(r => setTimeout(r, 2500));
      return state.publicBaseUrl;
    }
    await new Promise(r => setTimeout(r, 500));
  }

  // 2. Jika cloudflared lambat / terblokir jaringan seluler, beralih ke localhost.run SSH tunnel
  try { require('child_process').execSync('pkill -9 -f "cloudflared tunnel" 2>/dev/null || true'); } catch (_) {}
  state.cfProc = null;
  if (state.port) {
    const sshUrl = await spawnSshFallbackTunnel(state.port);
    if (sshUrl) return sshUrl;
  }

  return '';
}

function startPlayerServer() {
  state.handler = async (req, res) => {
    try {
      const u = new URL(req.url, `http://127.0.0.1:${state.port}`);
      const parts = u.pathname.split('/').filter(Boolean);

      if (parts[0] === 'ping') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        return res.end('ok');
      }

      if (parts[0] === 'watch' && parts[1]) {
        const meta = state.streams.get(parts[1]);
        if (!meta) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          return res.end('Session expired');
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(buildPlayerHtml(parts[1], meta));
      }

      if (parts[0] === 'proxy' && parts[1]) {
        const meta = state.streams.get(parts[1]);
        if (!meta) {
          res.writeHead(404);
          return res.end();
        }

        if (parts[2] === 'embed') {
          const targetEmb = meta.embedUrl || meta.streamUrl;
          let embHtml = await fastCurl(targetEmb, { headers: { Referer: meta.referer }, timeoutSec: 12 });
          embHtml = embHtml
            .replace(/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*>/gi, '')
            .replace(/window\.top\s*!==?\s*window\.self|top\s*!==?\s*self/gi, 'false');
          const baseTag = `<base href="${targetEmb}">`;
          const patchedHtml = /<head[^>]*>/i.test(embHtml)
            ? embHtml.replace(/<head[^>]*>/i, (m) => `${m}${baseTag}`)
            : `${baseTag}${embHtml}`;
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'Access-Control-Allow-Origin': '*'
          });
          return res.end(patchedHtml);
        }

        const origin = new URL(meta.referer).origin;
        const target = parts[2] === 'seg' ? u.searchParams.get('u') : meta.streamUrl;
        const targetUrl = new URL(target);
        const ip = await resolveDohIp(targetUrl.hostname);

        const baseArgs = ['-sSL', '--max-time', '30', '-A', UA,
          '-H', `Referer: ${meta.referer}`, '-H', `Origin: ${origin}`];
        if (ip) baseArgs.push('--resolve', `${targetUrl.hostname}:443:${ip}`);

        if (parts[2] === 'master.m3u8' || target.includes('.m3u8')) {
          const { stdout } = await execFileAsync('curl', ['--compressed', ...baseArgs, target], { maxBuffer: 10 * 1024 * 1024 });
          const rewritten = stdout.split(/\r?\n/).map(line => {
            const t = line.trim();
            if (!t || t.startsWith('#')) return line;
            const abs = new URL(t, target).href;
            return `/proxy/${parts[1]}/seg?u=${encodeURIComponent(abs)}`;
          }).join('\n');
          res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Access-Control-Allow-Origin': '*' });
          return res.end(rewritten);
        } else if (parts[2] === 'video.mp4') {
          const rangeHdr = req.headers.range || 'bytes=0-';
          const headArgs = ['-sSIL', '--max-time', '15', '-A', UA,
            '-H', `Referer: ${meta.referer}`, '-H', `Range: ${rangeHdr}`];
          if (ip) headArgs.push('--resolve', `${targetUrl.hostname}:443:${ip}`);
          headArgs.push(target);

          let statusCode = req.headers.range ? 206 : 200;
          const outHeaders = {
            'Content-Type': 'video/mp4',
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-store',
            'Access-Control-Allow-Origin': '*'
          };

          try {
            const { stdout: rawHdr } = await execFileAsync('curl', headArgs);
            const blocks = rawHdr.trim().split(/\r?\n\r?\n/);
            const lastBlock = blocks[blocks.length - 1] || '';
            const stMatch = lastBlock.match(/^HTTP\/[\d.]+\s+(\d+)/i);
            if (stMatch) statusCode = parseInt(stMatch[1], 10);
            const clMatch = lastBlock.match(/^content-length:\s*(\d+)/im);
            if (clMatch) outHeaders['Content-Length'] = clMatch[1];
            const crMatch = lastBlock.match(/^content-range:\s*([^\r\n]+)/im);
            if (crMatch) outHeaders['Content-Range'] = crMatch[1].trim();
          } catch (_) {}

          res.writeHead(statusCode, outHeaders);
          const streamArgs = [...baseArgs];
          if (req.headers.range) streamArgs.push('-H', `Range: ${req.headers.range}`);
          streamArgs.push(target);

          const child = spawn('curl', streamArgs);
          child.stderr.on('data', () => {});
          req.on('close', () => { try { child.kill('SIGKILL'); } catch(_) {} });
          child.stdout.pipe(res);
          return;
        } else {
          res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Access-Control-Allow-Origin': '*' });
          const child = spawn('curl', [...baseArgs, target]);
          req.on('close', () => { try { child.kill('SIGKILL'); } catch(_) {} });
          child.stdout.pipe(res);
          return;
        }
      }

      res.writeHead(404);
      res.end('Not Found');
    } catch (e) {
      res.writeHead(500);
      res.end(e.message);
    }
  };

  if (state.started) return;
  state.started = true;

  const srv = http.createServer((req, res) => state.handler(req, res));
  srv.on('error', () => { state.started = false; });
  srv.listen(0, '127.0.0.1', () => {
    state.port = srv.address().port;
    spawnTunnel(state.port);
  });
}

startPlayerServer();

module.exports = [
  {
    name: 'animeplayer',
    aliases: ['player', 'streamui', 'nontonui'],
    category: 'anime',
    description: 'Buka Anime Stream Player UI (dark mode + seekbar + HLS/MP4 monitor)',
    async execute({ m, text, reply }) {
      const match = String(text || '').trim().match(/^(.+?)\s+(\d+(?:\.\d+)?)$/);
      if (!match) {
        return reply('⚠️ Format: *.animeplayer <judul anime> <episode>*\nContoh: *.animeplayer Sousou no Frieren 1*');
      }

      const query = match[1].trim();
      const epNum = match[2].trim();
      await reply(`🎬 Menyiapkan *Anime Stream UI* untuk *${query}* Ep *${epNum}*...`);

      try {
        const tunnelBase = await ensureTunnelReady(25000);
        if (!tunnelBase) {
          throw new Error('Tunnel cloudflared belum terhubung. Cek koneksi internet Termux lalu coba lagi.');
        }

        const meta = await resolveAnimeStream(query, epNum);
        const id = crypto.randomBytes(4).toString('hex');
        state.streams.set(id, meta);

        let imgB64 = '';
        const tmpCardPng = path.join(os.tmpdir(), `uicard_${id}.png`);
        try {
          await renderDarkPlayerCardImage(meta, tmpCardPng);
          imgB64 = fs.readFileSync(tmpCardPng).toString('base64');
          fs.unlinkSync(tmpCardPng);
        } catch (_) {}
        if (!imgB64) {
          imgB64 = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
        }

        const watchUrl = `${tunnelBase}/watch/${id}?v=${Date.now()}`;
        const nextEp = Number(epNum) + 1;
        const res = await fetch('http://127.0.0.1:8766/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sendCarousel',
            jid: m.chat,
            body: `🎬 *ANIME STREAM PLAYER UI*\n• *Judul:* ${meta.title} (Ep ${epNum})\n• *Kualitas:* ${meta.quality} • Sub Indo\n• Tap tombol pada kartu di bawah untuk membuka pemutar dark-mode + Stream Monitor`,
            footer: 'Xenius Anime Stream UI',
            cards: [
              {
                imageBase64: imgB64,
                title: `🎬 NOW PLAYING: ${meta.title}`,
                body:
                  `Episode ${epNum} • ${meta.quality} Sub Indo\n` +
                  `⚪────────── 00:00 / 24:10\n` +
                  `⏮ (-10s)   ▶ PLAY   ⏭ (+10s)\n` +
                  `🟢 STREAMING • READY`,
                footer: 'Tap tombol di bawah untuk membuka Player UI',
                buttonText: '▶ Buka Anime Player UI',
                buttonUrl: watchUrl
              },
              {
                imageBase64: imgB64,
                title: `📊 STREAM MONITOR (Ep ${epNum})`,
                body:
                  `• Status: READY TO PLAY\n` +
                  `• Kualitas: ${meta.quality} • Audio: AAC\n` +
                  `• Episode Berikutnya: Ep ${nextEp}`,
                footer: 'Xenius Anime Stream UI',
                buttonText: '🌐 Putar Fullscreen',
                buttonUrl: watchUrl
              }
            ]
          })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.ok) {
          await reply(`🎬 *${meta.title} — Episode ${epNum}*\nBuka Anime Stream UI:\n${watchUrl}`);
        }
      } catch (e) {
        await reply(`❌ Gagal membuka player UI: ${e.message}`);
      }
    }
  }
];
