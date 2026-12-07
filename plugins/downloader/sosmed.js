const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const MAX_BYTES = 60 * 1024 * 1024; // Batas 60 MB agar aman di RAM HP

function extractUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s"'<>]+/i);
  return m ? m[0].replace(/[),.;]+$/, '') : '';
}

function unescapeUrl(raw) {
  return String(raw || '')
    .replace(/\\\//g, '/')
    .replace(/\\u0026/g, '&')
    .replace(/&amp;/g, '&');
}

async function safeJson(res) {
  const text = await res.text();
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    throw new Error(`Respon bukan JSON (HTTP ${res.status})`);
  }
  return JSON.parse(trimmed);
}

async function fetchBuffer(url, extraHeaders = {}) {
  const headers = { 'User-Agent': UA, ...extraHeaders };
  let res = await fetch(url, { headers, redirect: 'follow' });
  if (res.status === 403 && headers.Referer) {
    const noRef = { ...headers };
    delete noRef.Referer;
    res = await fetch(url, { headers: noRef, redirect: 'follow' });
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len && len > MAX_BYTES) throw new Error('Ukuran file melebihi 60 MB.');
  const arr = await res.arrayBuffer();
  if (arr.byteLength > MAX_BYTES) throw new Error('Ukuran file melebihi 60 MB.');
  if (arr.byteLength < 1024) throw new Error('File kosong atau terblokir.');
  return {
    buffer: Buffer.from(arr),
    contentType: (res.headers.get('content-type') || '').toLowerCase()
  };
}

async function downloadTikwm(url) {
  const body = new URLSearchParams({ url, hd: '1' });
  const res = await fetch('https://www.tikwm.com/api/', {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      'Accept': 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'
    },
    body
  });
  const json = await safeJson(res);
  if (json.code !== 0 || !json.data) {
    throw new Error(json.msg || 'Video tidak ditemukan atau akun bersifat privat.');
  }
  return json.data;
}

async function getDouyinTtwid() {
  try {
    const res = await fetch('https://ttwid.bytedance.com/ttwid/union/register/', {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        region: 'cn',
        aid: 1768,
        needFid: false,
        service: 'www.ixigua.com',
        migrate_info: { ticket: '', source: 'node' },
        cbUrlProtocol: 'https',
        union: true
      })
    });
    const rawCookie = res.headers.get('set-cookie') || '';
    const m = rawCookie.match(/ttwid=([^;]+)/);
    return m ? `ttwid=${m[1]}` : '';
  } catch {
    return '';
  }
}

function extractDouyinIdFromStr(str) {
  const s = String(str || '');
  const typeMatch = s.match(/\/(video|note|slides)\/(\d{15,22})/i);
  if (typeMatch) return { id: typeMatch[2], type: typeMatch[1].toLowerCase() === 'note' ? 'note' : 'video' };
  const paramMatch = s.match(/(?:[?&](?:modal_id|aweme_id|item_ids)=|"aweme_id"\s*:\s*")(\d{15,22})/i);
  if (paramMatch) return { id: paramMatch[1], type: 'video' };
  return null;
}

async function resolveDouyinTarget(url, baseCookie) {
  const direct = extractDouyinIdFromStr(url);
  if (direct) return { ...direct, cookie: baseCookie };

  let current = url;
  const jar = baseCookie ? [baseCookie] : [];

  for (let i = 0; i < 8; i++) {
    const res = await fetch(current, {
      headers: {
        'User-Agent': MOBILE_UA,
        'Accept': 'text/html,*/*',
        ...(jar.length ? { Cookie: jar.join('; ') } : {})
      },
      redirect: 'manual'
    });
    const sc = res.headers.get('set-cookie');
    if (sc) {
      const kv = sc.split(';')[0];
      if (kv) jar.push(kv);
    }
    const loc = res.headers.get('location');
    if (!loc) {
      const html = await res.text().catch(() => '');
      const foundInHtml = extractDouyinIdFromStr(html);
      return foundInHtml ? { ...foundInHtml, cookie: jar.join('; ') } : { id: '', type: 'video', cookie: jar.join('; ') };
    }
    const nextUrl = new URL(loc, current).href;
    const found = extractDouyinIdFromStr(nextUrl);
    if (found) return { ...found, cookie: jar.join('; ') };
    current = nextUrl;
  }
  return { id: '', type: 'video', cookie: jar.join('; ') };
}

function extractBalancedJson(html, marker) {
  const idx = html.indexOf(marker);
  if (idx === -1) return null;
  const start = html.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function findAwemeItem(obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (Array.isArray(obj.item_list) && obj.item_list[0]) return obj.item_list[0];
  if (obj.aweme_detail && typeof obj.aweme_detail === 'object') return obj.aweme_detail;
  for (const val of Object.values(obj)) {
    const found = findAwemeItem(val);
    if (found) return found;
  }
  return null;
}

function parseAwemeItem(item, cookie) {
  if (!item) return null;
  const author = item.author?.nickname || '-';
  const title = item.desc || '-';
  const headers = {
    'User-Agent': MOBILE_UA,
    'Referer': 'https://www.iesdouyin.com/',
    ...(cookie ? { Cookie: cookie } : {})
  };

  if (Array.isArray(item.images) && item.images.length) {
    const imgs = item.images
      .map(im => im?.url_list?.[im.url_list.length - 1] || im?.url_list?.[0])
      .filter(Boolean);
    if (imgs.length) return { author, title, images: imgs, videoUrls: [], headers };
  }

  const candidates = [];
  if (Array.isArray(item.video?.bit_rate)) {
    for (const br of item.video.bit_rate) {
      for (const u of br?.play_addr?.url_list || []) {
        if (u) candidates.push(u.replace('/playwm/', '/play/'));
      }
    }
  }
  for (const u of item.video?.play_addr?.url_list || []) {
    if (u) candidates.push(u.replace('/playwm/', '/play/'));
  }
  const uri = item.video?.play_addr?.uri;
  if (uri) {
    candidates.push(`https://www.iesdouyin.com/aweme/v1/play/?video_id=${encodeURIComponent(uri)}&ratio=1080p&line=0`);
    candidates.push(`https://aweme.snssdk.com/aweme/v1/play/?video_id=${encodeURIComponent(uri)}&ratio=1080p&line=0`);
  }

  const videoUrls = [...new Set(candidates)];
  if (!videoUrls.length) return null;
  return { author, title, images: [], videoUrls, headers };
}

async function downloadDouyin(rawUrl) {
  const logs = [];
  const ttwid = await getDouyinTtwid();
  const { id, type, cookie } = await resolveDouyinTarget(rawUrl, ttwid);
  const canonicalUrl = id ? `https://www.douyin.com/${type}/${id}` : rawUrl;

  if (id) {
    // Lapis 1: Halaman share mobile ByteDance (iesdouyin.com) + cookie ttwid
    const shareUrls = [
      `https://www.iesdouyin.com/share/${type}/${id}/`,
      `https://www.iesdouyin.com/share/video/${id}/`,
      `https://www.iesdouyin.com/share/note/${id}/`
    ];
    for (const shareUrl of [...new Set(shareUrls)]) {
      try {
        const res = await fetch(shareUrl, {
          headers: {
            'User-Agent': MOBILE_UA,
            'Accept': 'text/html,application/xhtml+xml,*/*',
            'Accept-Language': 'zh-CN,zh;q=0.9',
            ...(cookie ? { Cookie: cookie } : {})
          },
          redirect: 'follow'
        });
        const html = await res.text();
        const routerData = extractBalancedJson(html, 'window._ROUTER_DATA');
        const item = findAwemeItem(routerData);
        const parsed = parseAwemeItem(item, cookie);
        if (parsed) return parsed;

        const uriMatch = html.match(/"play_addr"\s*:\s*\{[^}]*"uri"\s*:\s*"([^"]+)"/);
        if (uriMatch) {
          return {
            author: '-',
            title: '-',
            images: [],
            videoUrls: [
              `https://www.iesdouyin.com/aweme/v1/play/?video_id=${encodeURIComponent(uriMatch[1])}&ratio=1080p&line=0`,
              `https://aweme.snssdk.com/aweme/v1/play/?video_id=${encodeURIComponent(uriMatch[1])}&ratio=1080p&line=0`
            ],
            headers: { 'User-Agent': MOBILE_UA, 'Referer': 'https://www.iesdouyin.com/', ...(cookie ? { Cookie: cookie } : {}) }
          };
        }
        logs.push(`iesdouyin(${res.status},len=${html.length})`);
      } catch (e) {
        logs.push(`iesdouyin:${e.message}`);
      }
    }

    // Lapis 2: Halaman desktop www.douyin.com (RENDER_DATA / _ROUTER_DATA)
    try {
      const webRes = await fetch(`https://www.douyin.com/video/${id}`, {
        headers: {
          'User-Agent': UA,
          'Accept': 'text/html',
          'Referer': 'https://www.douyin.com/',
          ...(cookie ? { Cookie: cookie } : {})
        },
        redirect: 'follow'
      });
      const html = await webRes.text();
      const rdMatch = html.match(/<script id="RENDER_DATA" type="application\/json">([^<]+)<\/script>/);
      if (rdMatch) {
        const decoded = JSON.parse(decodeURIComponent(rdMatch[1]));
        const item = findAwemeItem(decoded);
        const parsed = parseAwemeItem(item, cookie);
        if (parsed) return parsed;
      }
      const routerData = extractBalancedJson(html, 'window._ROUTER_DATA');
      const parsed2 = parseAwemeItem(findAwemeItem(routerData), cookie);
      if (parsed2) return parsed2;
      logs.push(`web(${webRes.status})`);
    } catch (e) {
      logs.push(`web:${e.message}`);
    }
  } else {
    logs.push('id_not_resolved');
  }

  // Lapis 3: TikWM dengan canonical URL
  try {
    const data = await downloadTikwm(canonicalUrl);
    return {
      author: data.author?.nickname || '-',
      title: data.title || '-',
      images: Array.isArray(data.images) ? data.images : [],
      videoUrls: [data.hdplay, data.play].filter(Boolean),
      headers: {}
    };
  } catch (e) {
    logs.push(`tikwm:${e.message}`);
  }

  // Lapis 4: VKRDownloader API
  try {
    const vkrRes = await fetch(`https://vkrdownloader.xyz/server/?api_key=vkrdownloader&vkr=${encodeURIComponent(canonicalUrl)}`, {
      headers: { 'User-Agent': UA, 'Accept': 'application/json' }
    });
    const vkr = await safeJson(vkrRes);
    const downloads = Array.isArray(vkr?.data?.downloads) ? vkr.data.downloads : [];
    const mp4 = downloads.find(d => d?.url && String(d.format_id || d.ext || '').toLowerCase().includes('mp4')) || downloads[0];
    if (mp4?.url) {
      return {
        author: vkr?.data?.uploader || '-',
        title: vkr?.data?.title || '-',
        images: [],
        videoUrls: [mp4.url],
        headers: {}
      };
    }
    logs.push('vkr:no_link');
  } catch (e) {
    logs.push(`vkr:${e.message}`);
  }

  console.error('[DOUYIN DEBUG]', logs.join(' | '));
  throw new Error(`Tidak dapat mengunduh (${logs.join(' | ')})`);
}

async function downloadInstagram(url) {
  const scMatch = url.match(/\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);

  if (scMatch) {
    try {
      const embedUrl = `https://www.instagram.com/${scMatch[1]}/${scMatch[2]}/embed/captioned/`;
      const res = await fetch(embedUrl, {
        headers: { 'User-Agent': UA, 'Accept': 'text/html' }
      });
      const html = await res.text();
      const vidMatch = html.match(/"video_url":"([^"]+)"/);
      if (vidMatch) return { type: 'video', mediaUrl: unescapeUrl(vidMatch[1]) };
      const imgMatch = html.match(/"display_url":"([^"]+)"/);
      if (imgMatch) return { type: 'image', mediaUrl: unescapeUrl(imgMatch[1]) };
    } catch (_) {}
  }

  const res = await fetch('https://v3.igdownloader.app/api/ajaxSearch', {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      'Accept': 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'Origin': 'https://igdownloader.app',
      'Referer': 'https://igdownloader.app/'
    },
    body: new URLSearchParams({ q: url, t: 'media', lang: 'en' })
  });
  const json = await safeJson(res);
  const html = json?.data || '';
  const links = [...html.matchAll(/href="(https:\/\/[^"]+)"[^>]*class="[^"]*download-items__btn/gi)].map(m => unescapeUrl(m[1]));
  if (!links.length) throw new Error('Gagal mengambil media Instagram (pastikan akun publik).');

  const mediaUrl = links[0];
  const isVideo = mediaUrl.includes('.mp4') || html.includes('Unduh Video') || html.includes('Download Video');
  return { type: isVideo ? 'video' : 'image', mediaUrl };
}

async function downloadFacebook(url) {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Sec-Fetch-Mode': 'navigate'
      },
      redirect: 'follow'
    });
    const html = await res.text();
    const patterns = [
      /"browser_native_hd_url":"([^"]+)"/,
      /"playable_url_quality_hd":"([^"]+)"/,
      /"browser_native_sd_url":"([^"]+)"/,
      /"playable_url":"([^"]+)"/
    ];
    for (const rx of patterns) {
      const m = html.match(rx);
      if (m && m[1]) return unescapeUrl(m[1]);
    }
  } catch (_) {}

  const res = await fetch('https://fdownloader.net/api/ajaxSearch', {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      'Accept': 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'Origin': 'https://fdownloader.net',
      'Referer': 'https://fdownloader.net/'
    },
    body: new URLSearchParams({ q: url, lang: 'en' })
  });
  const json = await safeJson(res);
  const html = json?.data || '';
  const mp4Match = html.match(/href="(https:\/\/[^"]+)"[^>]*download/i) || html.match(/href="(https:\/\/[^"]*fbcdn[^"]+)"/i);
  if (!mp4Match) throw new Error('Gagal mengambil video Facebook (pastikan video bersifat publik).');
  return unescapeUrl(mp4Match[1]);
}

async function fetchPinterestUrl(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept': 'text/html' },
    redirect: 'follow'
  });
  const html = await res.text();

  const vidMatch = html.match(/https:\/\/v1?\.pinimg\.com\/videos\/[^"'\\\s]+\.mp4/i);
  if (vidMatch) return { type: 'video', mediaUrl: unescapeUrl(vidMatch[0]), title: 'Pinterest Video' };

  const origMatch = html.match(/https:\/\/i\.pinimg\.com\/originals\/[^"'\\\s]+\.(?:jpg|jpeg|png|webp)/i);
  const ogMatch = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i);
  const imgUrl = origMatch ? unescapeUrl(origMatch[0]) : (ogMatch ? unescapeUrl(ogMatch[1]) : '');
  if (!imgUrl) throw new Error('Media Pinterest tidak ditemukan.');

  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  return { type: 'image', mediaUrl: imgUrl, title: (titleMatch?.[1] || 'Pinterest').replace(/\s*\|\s*Pinterest.*$/i, '') };
}

async function searchPinterest(query, limit = 7) {
  const seenHash = new Set();
  const candidates = [];

  const addCandidate = (raw) => {
    const u = unescapeUrl(raw);
    if (!u.includes('i.pinimg.com/')) return;
    if (/\/(?:75x75|140x140|236x|webapp|default_)\//i.test(u)) return;
    const hm = u.match(/\/([0-9a-f]{16,})\.(?:jpg|jpeg|png|webp)$/i);
    const key = hm ? hm[1] : u;
    if (seenHash.has(key)) return;
    seenHash.add(key);
    candidates.push(u);
  };

  // Jalur 1: Pinterest BaseSearchResource API dengan CSRF token sesi tamu
  try {
    const homeRes = await fetch('https://www.pinterest.com/', {
      headers: { 'User-Agent': UA, 'Accept': 'text/html' }
    });
    const setCookies = typeof homeRes.headers.getSetCookie === 'function'
      ? homeRes.headers.getSetCookie()
      : [homeRes.headers.get('set-cookie') || ''];
    const cookiePairs = setCookies.map(c => c.split(';')[0]).filter(Boolean);
    const csrfMatch = cookiePairs.join('; ').match(/csrftoken=([^;]+)/);
    const csrf = csrfMatch ? csrfMatch[1] : '';

    const sourceUrl = `/search/pins/?q=${encodeURIComponent(query)}&rs=typed`;
    const dataParam = JSON.stringify({
      options: { query, scope: 'pins', rs: 'typed', redux_normalize_feed: true },
      context: {}
    });
    const apiUrl = `https://www.pinterest.com/resource/BaseSearchResource/get/?source_url=${encodeURIComponent(sourceUrl)}&data=${encodeURIComponent(dataParam)}`;
    const res = await fetch(apiUrl, {
      headers: {
        'User-Agent': UA,
        'Accept': 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Pinterest-AppState': 'active',
        'X-Pinterest-PWS-Handler': 'www/search/[scope].js',
        'X-Pinterest-Source-Url': sourceUrl,
        'Referer': `https://www.pinterest.com${sourceUrl}`,
        ...(csrf ? { 'X-CSRFToken': csrf, 'Cookie': cookiePairs.join('; ') } : {})
      }
    });
    if (res.ok) {
      const json = await safeJson(res);
      const list = json?.resource_response?.data?.results || [];
      for (const item of list) {
        const u = item?.images?.orig?.url || item?.images?.['736x']?.url || item?.images?.['564x']?.url;
        if (u) addCandidate(u);
      }
    }
  } catch (_) {}

  // Jalur 2: DuckDuckGo Images JSON API khusus pin Pinterest
  if (candidates.length < limit * 2) {
    try {
      const ddgQuery = `site:pinterest.com/pin/ ${query}`;
      const ddgPage = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(ddgQuery)}&iax=images&ia=images`, {
        headers: { 'User-Agent': UA }
      });
      const ddgHtml = await ddgPage.text();
      const vqdMatch = ddgHtml.match(/vqd=["']?([0-9-]+)["']?/i);
      if (vqdMatch) {
        const iRes = await fetch(`https://duckduckgo.com/i.js?l=us-en&o=json&q=${encodeURIComponent(ddgQuery)}&vqd=${encodeURIComponent(vqdMatch[1])}&f=,,,,,&p=1`, {
          headers: { 'User-Agent': UA, 'Referer': 'https://duckduckgo.com/' }
        });
        const iJson = await safeJson(iRes);
        for (const r of iJson?.results || []) {
          if (r?.image) addCandidate(r.image);
        }
      }
    } catch (_) {}
  }

  // Jalur 3: Bing Images (hanya ambil murl hasil pencarian asli, bukan template halaman)
  if (candidates.length < limit) {
    try {
      const bingUrl = `https://www.bing.com/images/search?q=${encodeURIComponent('site:pinterest.com/pin/ ' + query)}&form=HDRSC2&first=1`;
      const bRes = await fetch(bingUrl, {
        headers: { 'User-Agent': UA, 'Accept': 'text/html', 'Accept-Language': 'en-US,en;q=0.9' }
      });
      const bHtml = await bRes.text();
      for (const m of bHtml.matchAll(/murl&quot;:&quot;(https:\/\/i\.pinimg\.com\/[^&]+)&quot;/gi)) {
        addCandidate(m[1]);
      }
    } catch (_) {}
  }

  if (!candidates.length) throw new Error(`Tidak ditemukan hasil Pinterest untuk "${query}".`);

  const pool = candidates.slice(0, 20);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const results = [];
  for (let i = 0; i < pool.length && results.length < limit; i += 5) {
    const batch = pool.slice(i, i + 5);
    const settled = await Promise.allSettled(
      batch.map(async (imgUrl) => {
        const { buffer, contentType } = await fetchBuffer(imgUrl, { Referer: 'https://www.pinterest.com/' });
        if (!contentType.startsWith('image/') || buffer.length < 15360) {
          throw new Error('Invalid image');
        }
        return { buffer, url: imgUrl };
      })
    );
    for (const s of settled) {
      if (s.status === 'fulfilled' && results.length < limit) {
        results.push(s.value);
      }
    }
  }

  if (!results.length) throw new Error(`Gagal mengunduh gambar Pinterest untuk "${query}".`);
  return {
    type: 'album',
    images: results,
    title: query,
    source: `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(query)}`
  };
}

async function fetchPixivIllust(id) {
  const res = await fetch(`https://www.pixiv.net/ajax/illust/${id}`, {
    headers: {
      'User-Agent': UA,
      'Accept': 'application/json',
      'Referer': 'https://www.pixiv.net/'
    }
  });
  const json = await safeJson(res);
  if (json.error || !json.body) throw new Error('Artwork Pixiv tidak ditemukan atau memerlukan login (R-18).');
  const b = json.body;
  const imgUrl = b.urls?.regular || b.urls?.original;
  if (!imgUrl) throw new Error('URL gambar Pixiv tidak tersedia.');
  const tags = (b.tags?.tags || []).slice(0, 5).map(t => `#${t.tag}`).join(' ');
  let pageUrls = [imgUrl];
  if (Number(b.pageCount || 1) > 1) {
    try {
      const pRes = await fetch(`https://www.pixiv.net/ajax/illust/${id}/pages`, {
        headers: {
          'User-Agent': UA,
          'Accept': 'application/json',
          'Referer': `https://www.pixiv.net/artworks/${id}`
        }
      });
      const pJson = await safeJson(pRes);
      if (Array.isArray(pJson?.body) && pJson.body.length) {
        pageUrls = pJson.body
          .slice(0, 7)
          .map(p => p?.urls?.regular || p?.urls?.original)
          .filter(Boolean);
      }
    } catch (_) {}
  }
  return {
    id: b.id,
    title: b.title || `Pixiv #${id}`,
    author: b.userName || 'Unknown',
    tags,
    imgUrl,
    pageUrls
  };
}

async function searchPixiv(query, limit = 7) {
  const url = `https://www.pixiv.net/ajax/search/artworks/${encodeURIComponent(query)}?word=${encodeURIComponent(query)}&order=date_d&mode=safe&p=1&s_mode=s_tag&type=all`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      'Accept': 'application/json',
      'Referer': 'https://www.pixiv.net/'
    }
  });
  const json = await safeJson(res);
  const list = (json?.body?.illustManga?.data || []).filter(x => x && x.id && !x.isAdContainer);
  if (!list.length) throw new Error(`Tidak ditemukan ilustrasi Pixiv untuk "${query}".`);

  const pool = list.slice(0, 25);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const results = [];
  for (let i = 0; i < pool.length && results.length < limit; i += 4) {
    const batch = pool.slice(i, i + 4);
    const settled = await Promise.allSettled(
      batch.map(async (item) => {
        const art = await fetchPixivIllust(item.id);
        const { buffer, contentType } = await fetchBuffer(art.imgUrl, { Referer: 'https://www.pixiv.net/' });
        if (!contentType.startsWith('image/') || buffer.length < 10240) {
          throw new Error('Gambar tidak valid');
        }
        return { ...art, buffer };
      })
    );
    for (const s of settled) {
      if (s.status === 'fulfilled' && results.length < limit) {
        results.push(s.value);
      }
    }
  }

  if (!results.length) throw new Error(`Gagal mengunduh ilustrasi Pixiv untuk "${query}".`);
  return results;
}

module.exports = [
  {
    name: 'tiktok',
    aliases: ['tt', 'ttdl', 'tiktokdl'],
    category: 'downloader',
    description: 'Download video atau foto slide TikTok tanpa watermark',
    async execute({ sock, m, text, reply }) {
      const url = extractUrl(text);
      if (!url) return reply('⚠️ Masukkan link TikTok!\nContoh: *.tiktok https://vt.tiktok.com/xxxxx/*');
      await reply('⏳ Mengunduh media TikTok...');
      try {
        const data = await downloadTikwm(url);
        const caption = `🎵 *TIKTOK DOWNLOADER*\n• *Author:* ${data.author?.nickname || '-'}\n• *Judul:* ${data.title || '-'}`;
        if (Array.isArray(data.images) && data.images.length) {
          for (let i = 0; i < Math.min(data.images.length, 5); i++) {
            const { buffer } = await fetchBuffer(data.images[i]);
            await sock.sendMessage(m.chat, { image: buffer, caption: i === 0 ? caption : '' }, { quoted: m });
          }
          return;
        }
        const { buffer } = await fetchBuffer(data.hdplay || data.play);
        await sock.sendMessage(m.chat, { video: buffer, caption }, { quoted: m });
      } catch (e) {
        await reply(`❌ Gagal mengunduh TikTok: ${e.message}`);
      }
    }
  },
  {
    name: 'douyin',
    aliases: ['dy', 'douyindl'],
    category: 'downloader',
    description: 'Download video atau slide foto Douyin tanpa watermark',
    async execute({ sock, m, text, reply }) {
      const url = extractUrl(text);
      if (!url) return reply('⚠️ Masukkan link Douyin!\nContoh: *.douyin https://v.douyin.com/xxxxx/*');
      await reply('⏳ Mengunduh video Douyin...');
      try {
        const data = await downloadDouyin(url);
        const caption = `🎶 *DOUYIN DOWNLOADER*\n• *Author:* ${data.author}\n• *Judul:* ${data.title}`;
        if (data.images.length) {
          for (let i = 0; i < Math.min(data.images.length, 5); i++) {
            const { buffer } = await fetchBuffer(data.images[i], data.headers);
            await sock.sendMessage(m.chat, { image: buffer, caption: i === 0 ? caption : '' }, { quoted: m });
          }
          return;
        }
        let downloaded = null;
        let lastErr = null;
        for (const vUrl of data.videoUrls) {
          try {
            downloaded = await fetchBuffer(vUrl, data.headers);
            break;
          } catch (err) {
            lastErr = err;
          }
        }
        if (!downloaded) throw lastErr || new Error('Semua link CDN video gagal diunduh.');
        await sock.sendMessage(m.chat, { video: downloaded.buffer, caption }, { quoted: m });
      } catch (e) {
        await reply(`❌ Gagal mengunduh Douyin: ${e.message}`);
      }
    }
  },
  {
    name: 'instagram',
    aliases: ['ig', 'igdl', 'reels'],
    category: 'downloader',
    description: 'Download Reels, Video, atau Foto Instagram',
    async execute({ sock, m, text, reply }) {
      const url = extractUrl(text);
      if (!url) return reply('⚠️ Masukkan link Instagram!\nContoh: *.instagram https://www.instagram.com/reel/xxxxx/*');
      await reply('⏳ Mengunduh media Instagram...');
      try {
        const media = await downloadInstagram(url);
        const { buffer, contentType } = await fetchBuffer(media.mediaUrl);
        const isVid = media.type === 'video' || contentType.includes('video');
        const payload = isVid
          ? { video: buffer, caption: '📸 *INSTAGRAM DOWNLOADER*' }
          : { image: buffer, caption: '📸 *INSTAGRAM DOWNLOADER*' };
        await sock.sendMessage(m.chat, payload, { quoted: m });
      } catch (e) {
        await reply(`❌ Gagal mengunduh Instagram: ${e.message}`);
      }
    }
  },
  {
    name: 'facebook',
    aliases: ['fb', 'fbdl', 'fbvideo'],
    category: 'downloader',
    description: 'Download video atau Reels Facebook',
    async execute({ sock, m, text, reply }) {
      const url = extractUrl(text);
      if (!url) return reply('⚠️ Masukkan link Facebook!\nContoh: *.facebook https://www.facebook.com/reel/xxxxx*');
      await reply('⏳ Mengunduh video Facebook...');
      try {
        const videoUrl = await downloadFacebook(url);
        const { buffer } = await fetchBuffer(videoUrl);
        await sock.sendMessage(m.chat, { video: buffer, caption: '📘 *FACEBOOK DOWNLOADER*' }, { quoted: m });
      } catch (e) {
        await reply(`❌ Gagal mengunduh Facebook: ${e.message}`);
      }
    }
  },
  {
    name: 'pinterest',
    aliases: ['pin', 'pindl'],
    category: 'downloader',
    description: 'Cari 7 gambar slide carousel atau download Pin/Video Pinterest',
    async execute({ sock, m, text, reply }) {
      if (!text) return reply('⚠️ Masukkan kata kunci atau link Pinterest!\nContoh:\n• *.pinterest anime aesthetic*\n• *.pinterest https://pin.it/xxxxx*');
      const url = extractUrl(text);
      await reply(url ? '⏳ Mengunduh media Pinterest...' : `🔍 Mencari 7 foto slide Pinterest: *${text}*...`);
      try {
        if (url) {
          const res = await fetchPinterestUrl(url);
          const { buffer, contentType } = await fetchBuffer(res.mediaUrl, { Referer: 'https://www.pinterest.com/' });
          const isVid = res.type === 'video' || contentType.includes('video');
          const caption = `📌 *PINTEREST*\n• *Judul:* ${res.title || '-'}`;
          await sock.sendMessage(m.chat, isVid ? { video: buffer, caption } : { image: buffer, caption }, { quoted: m });
          return;
        }

        const album = await searchPinterest(text, 7);
        const cards = album.images.map((item, idx) => ({
          imageBase64: item.buffer.toString('base64'),
          title: `📌 ${album.title} (${idx + 1}/${album.images.length})`,
          body: `Hasil Pinterest untuk "${album.title}"`,
          footer: 'Geser ke samping 👉',
          buttonText: 'Lihat Gambar',
          buttonUrl: item.url || album.source
        }));

        const cRes = await fetch('http://127.0.0.1:8766/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sendCarousel',
            jid: m.chat,
            body: `📌 *PINTEREST (${album.images.length} SLIDE)*\n• *Kata Kunci:* ${album.title}\n• Geser kartu ke samping untuk melihat semua foto 👉`,
            footer: 'Xenius Bot',
            cards
          })
        });
        const cJson = await cRes.json().catch(() => ({}));
        if (!cRes.ok || !cJson.ok) {
          throw new Error(cJson.error || `HTTP ${cRes.status}`);
        }
      } catch (e) {
        await reply(`❌ Gagal memproses Pinterest: ${e.message}`);
      }
    }
  },

  {
    name: 'pixiv',
    aliases: ['pixivdl'],
    category: 'downloader',
    description: 'Cari 7 ilustrasi slide carousel atau download artwork Pixiv via link/ID',
    async execute({ sock, m, text, reply }) {
      if (!text) return reply('⚠️ Masukkan kata kunci, ID, atau link Pixiv!\nContoh:\n• *.pixiv Raiden Shogun*\n• *.pixiv https://www.pixiv.net/artworks/12345678*');
      const url = extractUrl(text);
      const idMatch = url ? url.match(/artworks\/(\d+)/i) : text.trim().match(/^(\d+)$/);
      await reply(idMatch ? '⏳ Mengunduh artwork Pixiv...' : `🎨 Mencari 7 ilustrasi slide Pixiv: *${text}*...`);
      try {
        if (idMatch) {
          const art = await fetchPixivIllust(idMatch[1]);
          if (art.pageUrls.length > 1) {
            const cards = [];
            for (let i = 0; i < art.pageUrls.length; i++) {
              const { buffer } = await fetchBuffer(art.pageUrls[i], { Referer: 'https://www.pixiv.net/' });
              cards.push({
                imageBase64: buffer.toString('base64'),
                title: `🎨 ${art.title} (${i + 1}/${art.pageUrls.length})`,
                body: `Artist: ${art.author}${art.tags ? '\n' + art.tags : ''}`,
                footer: 'Geser ke samping 👉',
                buttonText: 'Lihat di Pixiv',
                buttonUrl: `https://www.pixiv.net/artworks/${art.id}`
              });
            }
            const cRes = await fetch('http://127.0.0.1:8766/action', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'sendCarousel',
                jid: m.chat,
                body: `🎨 *PIXIV ARTWORK (${cards.length} HALAMAN)*\n• *Judul:* ${art.title}\n• *Artist:* ${art.author}\n• *ID:* ${art.id}`,
                footer: 'Xenius Bot',
                cards
              })
            });
            const cJson = await cRes.json().catch(() => ({}));
            if (!cRes.ok || !cJson.ok) throw new Error(cJson.error || `HTTP ${cRes.status}`);
            return;
          }
          const { buffer } = await fetchBuffer(art.imgUrl, { Referer: 'https://www.pixiv.net/' });
          const caption = `🎨 *PIXIV ARTWORK*\n• *Judul:* ${art.title}\n• *Artist:* ${art.author}\n• *ID:* ${art.id}${art.tags ? `\n• *Tags:* ${art.tags}` : ''}`;
          await sock.sendMessage(m.chat, { image: buffer, caption }, { quoted: m });
          return;
        }

        const arts = await searchPixiv(text, 7);
        const cards = arts.map((art, idx) => ({
          imageBase64: art.buffer.toString('base64'),
          title: `🎨 ${art.title} (${idx + 1}/${arts.length})`,
          body: `Artist: ${art.author} • ID: ${art.id}${art.tags ? '\n' + art.tags : ''}`,
          footer: 'Geser ke samping 👉',
          buttonText: 'Buka di Pixiv',
          buttonUrl: `https://www.pixiv.net/artworks/${art.id}`
        }));

        const cRes = await fetch('http://127.0.0.1:8766/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sendCarousel',
            jid: m.chat,
            body: `🎨 *PIXIV (${arts.length} SLIDE)*\n• *Kata Kunci:* ${text}\n• Geser kartu ke samping untuk melihat semua ilustrasi 👉`,
            footer: 'Xenius Bot',
            cards
          })
        });
        const cJson = await cRes.json().catch(() => ({}));
        if (!cRes.ok || !cJson.ok) {
          throw new Error(cJson.error || `HTTP ${cRes.status}`);
        }
      } catch (e) {
        await reply(`❌ Gagal memproses Pixiv: ${e.message}`);
      }
    }
  }
];
