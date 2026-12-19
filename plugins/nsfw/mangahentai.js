'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const https = require('https');
const tls = require('tls');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const API_ORIGIN = 'https://nhentai.net';
const UA = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

const FALLBACK_IMG_BASES = [
  'https://i1.nhentai.net',
  'https://i2.nhentai.net',
  'https://i3.nhentai.net',
  'https://i4.nhentai.net',
  'https://i.nhentai.net',
  'https://i5.nhentai.net',
  'https://i7.nhentai.net',
];

const FALLBACK_THUMB_BASES = [
  'https://t1.nhentai.net',
  'https://t2.nhentai.net',
  'https://t3.nhentai.net',
  'https://t4.nhentai.net',
  'https://t.nhentai.net',
  'https://t5.nhentai.net',
  'https://t7.nhentai.net',
];

const dnsCache = new Map();
let cdnCache = { exp: 0, imgBases: FALLBACK_IMG_BASES, thumbBases: FALLBACK_THUMB_BASES };
let lastGoodImgBase = '';
let lastGoodThumbBase = '';

function decodeBody(buf, encoding) {
  const enc = String(encoding || '').toLowerCase().trim();
  if (!enc || enc === 'identity') return buf;
  if (enc === 'gzip' || enc === 'x-gzip') return zlib.gunzipSync(buf);
  if (enc === 'deflate') return zlib.inflateSync(buf);
  if (enc === 'br') return zlib.brotliDecompressSync(buf);
  return buf;
}

function singleRequest(url, targetIp, isHttps, opts = {}) {
  const timeoutMs = opts.timeoutMs || 15000;
  const mod = isHttps ? https : http;
  const isIpHost = net.isIP(url.hostname) !== 0;

  return new Promise((resolve, reject) => {
    const req = mod.request(
      {
        protocol: url.protocol,
        host: targetIp,
        port: url.port ? Number(url.port) : (isHttps ? 443 : 80),
        path: url.pathname + url.search,
        method: 'GET',
        agent: false,
        ...(isHttps && !isIpHost
          ? {
              servername: url.hostname,
              checkServerIdentity: (_host, cert) => tls.checkServerIdentity(url.hostname, cert),
            }
          : {}),
        headers: {
          Host: url.host,
          'User-Agent': UA,
          Accept: opts.accept || '*/*',
          'Accept-Encoding': 'identity',
          ...(opts.headers || {}),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            const raw = Buffer.concat(chunks);
            const body = decodeBody(raw, res.headers['content-encoding']);
            resolve({
              status: res.statusCode || 0,
              headers: res.headers,
              body,
              url: url.toString(),
            });
          } catch (err) {
            reject(err);
          }
        });
        res.on('error', reject);
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Timeout ${timeoutMs}ms (${url.hostname})`));
    });
    req.on('error', reject);
    req.end();
  });
}

async function dohQuery(providerUrl, hostname) {
  const url = new URL(`${providerUrl}?name=${encodeURIComponent(hostname)}&type=A`);
  const res = await singleRequest(url, url.hostname, true, {
    timeoutMs: 6000,
    accept: 'application/dns-json',
  });
  if (res.status !== 200) throw new Error(`DoH HTTP ${res.status}`);
  const data = JSON.parse(res.body.toString('utf8'));
  const ips = (data.Answer || [])
    .filter((a) => a && a.type === 1 && net.isIPv4(a.data))
    .map((a) => a.data);
  if (!ips.length) throw new Error(`DoH kosong untuk ${hostname}`);
  return ips;
}

async function resolveViaDoH(hostname) {
  if (net.isIP(hostname) !== 0) return [hostname];
  const cached = dnsCache.get(hostname);
  if (cached && cached.exp > Date.now()) return cached.ips;

  let lastErr;
  for (const provider of ['https://1.1.1.1/dns-query', 'https://8.8.8.8/resolve']) {
    try {
      const ips = await dohQuery(provider, hostname);
      dnsCache.set(hostname, { ips, exp: Date.now() + 5 * 60 * 1000 });
      return ips;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error(`Gagal resolve DoH: ${hostname}`);
}

async function requestDoH(urlStr, opts = {}, redirects = 0) {
  const url = new URL(urlStr);
  const isHttps = url.protocol === 'https:';
  const ips = await resolveViaDoH(url.hostname);

  let lastErr;
  for (const ip of ips.slice(0, 2)) {
    try {
      const res = await singleRequest(url, ip, isHttps, opts);
      if (
        [301, 302, 303, 307, 308].includes(res.status) &&
        res.headers.location &&
        redirects < 5
      ) {
        const nextUrl = new URL(res.headers.location, url.toString()).toString();
        return requestDoH(nextUrl, opts, redirects + 1);
      }
      return res;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error(`Gagal koneksi ke ${url.hostname}`);
}

function apiHeaders() {
  const h = { Referer: `${API_ORIGIN}/` };
  if (process.env.NHENTAI_API_KEY) {
    h.Authorization = `Key ${process.env.NHENTAI_API_KEY}`;
  }
  return h;
}

async function apiGetJson(apiPath) {
  const res = await requestDoH(`${API_ORIGIN}${apiPath}`, {
    timeoutMs: 15000,
    accept: 'application/json',
    headers: apiHeaders(),
  });
  const text = res.body.toString('utf8');
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}

  if (res.status < 200 || res.status >= 300) {
    const err = new Error(
      (json && (json.error || json.detail || json.message)) ||
      `HTTP ${res.status}: ${text.slice(0, 120)}`
    );
    err.status = res.status;
    throw err;
  }
  if (json === null) {
    throw new Error(`Respon bukan JSON dari ${apiPath}`);
  }
  return json;
}

function normalizeBase(val) {
  if (typeof val !== 'string') return '';
  let s = val.trim();
  if (!s) return '';
  if (s.startsWith('//')) s = `https:${s}`;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(s) && !/^https?:\/\//i.test(s)) {
    s = `https://${s}`;
  }
  try {
    const u = new URL(s);
    if (!['http:', 'https:'].includes(u.protocol)) return '';
    return `${u.origin}${u.pathname}`.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function collectCdnHosts(node, hint, imgSet, thumbSet) {
  if (!node) return;
  if (typeof node === 'string') {
    const norm = normalizeBase(node);
    if (!norm) return;
    if (/thumb|cover/i.test(hint)) thumbSet.add(norm);
    else if (/img|image|page|media|cdn|server/i.test(hint)) imgSet.add(norm);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectCdnHosts(item, hint, imgSet, thumbSet);
    return;
  }
  if (typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      collectCdnHosts(v, `${hint}.${k}`, imgSet, thumbSet);
    }
  }
}

async function getCdn() {
  if (cdnCache.exp > Date.now()) return cdnCache;
  try {
    const data = await apiGetJson('/api/v2/cdn');
    const imgSet = new Set();
    const thumbSet = new Set();
    collectCdnHosts(data, '', imgSet, thumbSet);
    cdnCache = {
      exp: Date.now() + 30 * 60 * 1000,
      imgBases: [...imgSet, ...FALLBACK_IMG_BASES.filter((b) => !imgSet.has(b))],
      thumbBases: [...thumbSet, ...FALLBACK_THUMB_BASES.filter((b) => !thumbSet.has(b))],
    };
  } catch {
    cdnCache = {
      exp: Date.now() + 2 * 60 * 1000,
      imgBases: FALLBACK_IMG_BASES,
      thumbBases: FALLBACK_THUMB_BASES,
    };
  }
  return cdnCache;
}

function extractPath(val) {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'object' && typeof val.path === 'string') return val.path.trim();
  return '';
}

function joinCdnUrl(base, relPath) {
  if (/^https?:\/\//i.test(relPath)) return relPath;
  const rel = String(relPath).replace(/^\/+/, '');
  let b = String(base).replace(/\/+$/, '');
  if (b.endsWith('/galleries') && rel.startsWith('galleries/')) {
    b = b.slice(0, -'/galleries'.length);
  }
  return `${b}/${rel}`;
}

function prioritize(list, preferred) {
  if (!preferred || !list.includes(preferred)) return list;
  return [preferred, ...list.filter((x) => x !== preferred)];
}

async function downloadAsset(relPath, kind = 'img') {
  const clean = extractPath(relPath);
  if (!clean) throw new Error('Path gambar kosong');

  if (/^https?:\/\//i.test(clean)) {
    const res = await requestDoH(clean, {
      timeoutMs: 12000,
      accept: 'image/*,*/*',
      headers: { Referer: `${API_ORIGIN}/` },
    });
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status} (${clean})`);
    return res.body;
  }

  const cdn = await getCdn();
  const candidates = kind === 'thumb'
    ? [
        ...prioritize(cdn.thumbBases, lastGoodThumbBase),
        ...prioritize(cdn.imgBases, lastGoodImgBase).filter((b) => !cdn.thumbBases.includes(b)),
      ]
    : [
        ...prioritize(cdn.imgBases, lastGoodImgBase),
        ...prioritize(cdn.thumbBases, lastGoodThumbBase).filter((b) => !cdn.imgBases.includes(b)),
      ];

  let lastErr;
  for (const base of candidates.slice(0, 4)) {
    const url = joinCdnUrl(base, clean);
    try {
      const res = await requestDoH(url, {
        timeoutMs: 12000,
        accept: 'image/*,*/*',
        headers: { Referer: `${API_ORIGIN}/` },
      });
      if (res.status === 200 && res.body.length > 0) {
        if (kind === 'thumb') lastGoodThumbBase = base;
        else lastGoodImgBase = base;
        return res.body;
      }
      lastErr = new Error(`HTTP ${res.status} (${url})`);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error(`Gagal unduh ${clean}`);
}

async function getGallery(code) {
  return apiGetJson(`/api/v2/galleries/${encodeURIComponent(code)}`);
}

async function searchGalleries(query, page = 1) {
  return apiGetJson(`/api/v2/search?query=${encodeURIComponent(query)}&page=${encodeURIComponent(page)}`);
}

function extractItems(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.result)) return data.result;
  if (Array.isArray(data?.galleries)) return data.galleries;
  if (data && data.id) return [data];
  return [];
}

function formatTagGroup(tags, type, max = 6) {
  if (!Array.isArray(tags) || !tags.length) return '';
  return tags
    .filter((t) => t && typeof t === 'object' && t.type === type && t.name)
    .slice(0, max)
    .map((t) => t.name)
    .join(', ');
}

function formatGallery(g) {
  const title =
    g?.title?.pretty ||
    g?.title?.english ||
    g?.title?.japanese ||
    g?.english_title ||
    g?.japanese_title ||
    `Gallery ${g?.id}`;
  const pages = g?.num_pages || (Array.isArray(g?.pages) ? g.pages.length : 0);
  const fav = g?.num_favorites ?? '-';

  const lines = [
    '🔞 *MANGA HENTAI (API v2)*',
    `• Judul: *${title}*`,
    `• Kode: \`${g.id}\``,
    `• Halaman: *${pages}* | Fav: *${fav}*`,
  ];

  const parody = formatTagGroup(g?.tags, 'parody', 4);
  const char = formatTagGroup(g?.tags, 'character', 4);
  const artist = formatTagGroup(g?.tags, 'artist', 4);
  const lang = formatTagGroup(g?.tags, 'language', 3);
  const tag = formatTagGroup(g?.tags, 'tag', 8);

  if (parody) lines.push(`• Parodi: ${parody}`);
  if (char) lines.push(`• Karakter: ${char}`);
  if (artist) lines.push(`• Artist: ${artist}`);
  if (lang) lines.push(`• Bahasa: ${lang}`);
  if (tag) lines.push(`• Tag: ${tag}`);

  return lines.join('\n');
}

function formatList(items, heading) {
  if (!items.length) return '❌ Tidak ada hasil.';
  return (
    `*${heading}*\n` +
    items.slice(0, 8).map((it, i) => {
      const t =
        it?.english_title ||
        it?.japanese_title ||
        it?.title?.pretty ||
        it?.title?.english ||
        `Gallery ${it?.id}`;
      return `${i + 1}. *${t}*\n   Kode: \`${it.id}\` | ${it.num_pages || '?'} hal`;
    }).join('\n')
  );
}

function webpToJpegBuffer(buf) {
  try {
    const py = [
      'import sys, io',
      'from PIL import Image',
      'raw = sys.stdin.buffer.read()',
      'with Image.open(io.BytesIO(raw)) as im:',
      '    out = io.BytesIO()',
      '    im.convert("RGB").save(out, "JPEG", quality=88)',
      '    sys.stdout.buffer.write(out.getvalue())',
    ].join('\n');
    const out = execFileSync('python', ['-c', py], {
      input: buf,
      maxBuffer: 25 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (out && out.length > 0) return out;
  } catch (err) {
    console.log('[MH] webp->jpg ERR:', err.message);
  }
  return null;
}

function buildPdfFromImages(imgPaths, outPdf) {
  try {
    const py = [
      'import sys',
      'from PIL import Image',
      'out = sys.argv[-1]',
      'imgs = []',
      'for p in sys.argv[1:-1]:',
      '    try:',
      '        with Image.open(p) as im:',
      '            imgs.append(im.convert("RGB"))',
      '    except Exception as e:',
      '        sys.stderr.write(f"skip {p}: {e}\\n")',
      'if not imgs:',
      '    raise SystemExit(1)',
      'imgs[0].save(out, "PDF", save_all=True, append_images=imgs[1:], resolution=100.0)',
      'for im in imgs:',
      '    im.close()',
    ].join('\n');
    execFileSync('python', ['-c', py, ...imgPaths, outPdf], {
      stdio: 'pipe',
      timeout: 120000,
    });
    return fs.existsSync(outPdf) && fs.statSync(outPdf).size > 0;
  } catch (err) {
    console.log('[MH] buildPdf ERR:', err.message);
  }
  return false;
}

function extFromPath(p) {
  const m = String(p || '').match(/\.(webp|jpe?g|png|gif)(\?|$)/i);
  return m ? m[1].toLowerCase() : 'webp';
}

function createSender(ctx) {
  const sock = ctx.sock;
  const m = ctx.m;
  const chat = m?.key?.remoteJid || ctx.chat;
  const quoted = m ? { quoted: m } : {};

  return {
    async text(msg) {
      if (typeof ctx.reply === 'function') return ctx.reply(msg);
      if (typeof ctx.send === 'function') return ctx.send(msg);
      if (sock && chat) return sock.sendMessage(chat, { text: msg }, quoted);
    },
    async image(buf, caption) {
      if (typeof ctx.sendImage === 'function') return ctx.sendImage(buf, caption);
      if (sock && chat) {
        const jpg = webpToJpegBuffer(buf);
        return sock.sendMessage(
          chat,
          {
            image: jpg || buf,
            caption,
            mimetype: jpg ? 'image/jpeg' : 'image/webp',
          },
          quoted
        );
      }
      throw new Error('Tidak ada sock/sendImage untuk kirim cover');
    },
    async document(filePath, fileName, caption) {
      if (typeof ctx.sendDocument === 'function') {
        return ctx.sendDocument(filePath, fileName, caption);
      }
      if (sock && chat) {
        const docBuf = fs.readFileSync(filePath);
        return sock.sendMessage(
          chat,
          {
            document: docBuf,
            fileName,
            mimetype: 'application/pdf',
            caption,
          },
          quoted
        );
      }
      throw new Error('Tidak ada sock/sendDocument untuk kirim PDF');
    },
  };
}

async function sendGalleryDetail(ctx, gallery, wantPdf) {
  const out = createSender(ctx);
  const caption = formatGallery(gallery);

  const rawCover = extractPath(gallery?.cover);
  const fixedCover = rawCover.replace(/(\.(?:webp|jpe?g|png|gif))\1$/i, '$1');
  const thumb = extractPath(gallery?.thumbnail);
  const coverCandidates = [...new Set([fixedCover, rawCover, thumb].filter(Boolean))];

  let sentCover = false;
  for (const cp of coverCandidates) {
    try {
      const buf = await downloadAsset(cp, 'thumb');
      console.log('[MH] cover OK:', cp, buf.length, 'bytes');
      await out.image(buf, caption);
      sentCover = true;
      break;
    } catch (err) {
      console.log('[MH] cover ERR:', cp, err.message);
    }
  }
  if (!sentCover) {
    await out.text(caption);
  }

  if (!wantPdf) return true;

  const pages = Array.isArray(gallery?.pages) ? gallery.pages : [];
  const limit = Math.min(pages.length, 40);
  if (!limit) {
    await out.text('⚠️ Data halaman kosong dari API.');
    return true;
  }

  await out.text(`⏳ Mengunduh ${limit} halaman \`${gallery.id}\` dan membuat PDF...`);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `mh_${gallery.id}_`));
  const outPdf = path.join(os.tmpdir(), `mangahentai_${gallery.id}.pdf`);
  const savedByIndex = new Array(limit);

  try {
    let cursor = 0;
    const concurrency = Math.min(4, limit);
    const workers = Array.from({ length: concurrency }, async () => {
      while (cursor < limit) {
        const i = cursor++;
        const rel = extractPath(pages[i]?.path || pages[i]);
        if (!rel) continue;
        try {
          const buf = await downloadAsset(rel, 'img');
          const ext = extFromPath(rel);
          const fp = path.join(tmpDir, `${String(i + 1).padStart(3, '0')}.${ext}`);
          fs.writeFileSync(fp, buf);
          savedByIndex[i] = fp;
        } catch (err) {
          console.log(`[MH] page ${i + 1} ERR:`, err.message);
        }
      }
    });
    await Promise.all(workers);

    const saved = savedByIndex.filter(Boolean);
    console.log(`[MH] downloaded ${saved.length}/${limit} pages for ${gallery.id}`);

    if (!saved.length) {
      await out.text(`⚠️ Gagal mengunduh halaman untuk \`${gallery.id}\`.`);
      return true;
    }

    if (!buildPdfFromImages(saved, outPdf)) {
      await out.text('⚠️ Gagal membuat PDF dengan Pillow.');
      return true;
    }

    const mb = (fs.statSync(outPdf).size / (1024 * 1024)).toFixed(2);
    const note = pages.length > limit ? ` (dibatasi ${limit}/${pages.length} hal)` : '';
    const pdfCaption = `📄 *${gallery.id}* — ${saved.length} hal${note} • ${mb} MB`;

    console.log(`[MH] sending PDF: ${outPdf} (${mb} MB)`);
    await out.document(outPdf, `mangahentai_${gallery.id}.pdf`, pdfCaption);
    console.log('[MH] PDF SENT OK');
  } catch (err) {
    console.log('[MH] PDF ERR:', err.message);
    await out.text(`⚠️ Gagal kirim PDF \`${gallery.id}\`: ${err.message}`);
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(outPdf, { force: true }); } catch {}
  }

  return true;
}

async function execute(ctx) {
  const isPrivate = ctx.isPrivate ?? (ctx.isGroup === false);
  if (process.env.ALLOW_NSFW_MANGA === '0' && !ctx.isNsfwChat && !isPrivate) {
    const out = createSender(ctx);
    return out.text('⚠️ Fitur NSFW dimatikan (`ALLOW_NSFW_MANGA=0`).');
  }

  const out = createSender(ctx);
  const argSource = Array.isArray(ctx.args) && ctx.args.length
    ? ctx.args.join(' ')
    : (typeof ctx.args === 'string' && ctx.args.trim() ? ctx.args : (ctx.text || ''));

  const rawArgs = String(argSource)
    .replace(/^\.?(manga\s*hentai|mangahentai|mh)\s*/i, '')
    .trim();

  if (!rawArgs) {
    return out.text([
      '📚 *Penggunaan:*',
      '• `.mangahentai <kode>` (contoh: `.mangahentai 707086`)',
      '• `.mangahentai <kode> pdf`',
      '• `.mangahentai search <judul/tag>`',
      '• `.mangahentai latest [halaman]`',
      '• `.mangahentai popular`',
      '• `.mangahentai random`',
    ].join('\n'));
  }

  const parts = rawArgs.split(/\s+/);
  const sub = parts[0].toLowerCase();

  try {
    if (['latest', 'terbaru'].includes(sub)) {
      const page = Math.max(1, parseInt(parts[1] || '1', 10) || 1);
      const data = await apiGetJson(`/api/v2/galleries?page=${page}`);
      return out.text(formatList(extractItems(data), `📚 Terbaru (Hal ${page})`));
    }

    if (['popular', 'populer'].includes(sub)) {
      const data = await apiGetJson('/api/v2/galleries/popular');
      return out.text(formatList(extractItems(data), '🔥 Populer'));
    }

    if (['random', 'acak'].includes(sub)) {
      const data = await apiGetJson('/api/v2/galleries/random');
      const items = extractItems(data);
      const picked = items[0] || data;
      if (!picked?.id) return out.text('❌ Gagal mengambil gallery acak.');
      const detail = Array.isArray(picked.pages) ? picked : await getGallery(picked.id);
      return sendGalleryDetail(ctx, detail, parts.includes('pdf'));
    }

    if (['search', 'cari'].includes(sub)) {
      const q = parts.slice(1).join(' ').trim();
      if (!q) return out.text('Format: `.mangahentai search <kata kunci>`');
      const data = await searchGalleries(q, 1);
      return out.text(formatList(extractItems(data), `🔍 Hasil: "${q}"`));
    }

    if (!/^\d+$/.test(parts[0])) {
      const data = await searchGalleries(rawArgs, 1);
      return out.text(formatList(extractItems(data), `🔍 Hasil: "${rawArgs}"`));
    }

    const code = parts[0];
    const wantPdf = parts.slice(1).some((p) => p.toLowerCase() === 'pdf');
    console.log('[MH] execute:', code, 'pdf:', wantPdf);
    const gallery = await getGallery(code);
    return sendGalleryDetail(ctx, gallery, wantPdf);
  } catch (err) {
    if (err && err.status === 404) {
      return out.text(`❌ Kode \`${parts[0]}\` tidak ditemukan (404). Coba \`.mangahentai latest\` atau \`.mangahentai search <judul>\`.`);
    }
    return out.text(`⚠️ Error API v2: ${err?.message || 'Gagal memproses permintaan'}`);
  }
}

module.exports = {
  name: 'mangahentai',
  command: ['mangahentai', 'mh', 'manga hentai'],
  category: 'nsfw',
  execute,
  handler: execute,
  run: execute,
  _debug: { getCdn, getGallery, searchGalleries, downloadAsset },
};
