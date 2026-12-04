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
  let res = await fetch(url, {
    headers: { 'User-Agent': UA, ...extraHeaders },
    redirect: 'follow'
  });
  if (res.status === 403 && extraHeaders.Referer) {
    const retryHeaders = { ...extraHeaders };
    delete retryHeaders.Referer;
    res = await fetch(url, {
      headers: { 'User-Agent': MOBILE_UA, ...retryHeaders },
      redirect: 'follow'
    });
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len && len > MAX_BYTES) throw new Error('Ukuran file melebihi 60 MB.');
  const arr = await res.arrayBuffer();
  if (arr.byteLength > MAX_BYTES) throw new Error('Ukuran file melebihi 60 MB.');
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

function extractDouyinIdFromStr(str) {
  const m = String(str || '').match(/(?:\/(?:video|note|slides)\/|[?&](?:modal_id|aweme_id|item_ids)=|"aweme_id"\s*:\s*")(\d{15,22})/i);
  return m ? m[1] : '';
}

async function resolveDouyinId(url) {
  const direct = extractDouyinIdFromStr(url);
  if (direct) return direct;

  let current = url;
  for (let i = 0; i < 8; i++) {
    const res = await fetch(current, {
      headers: { 'User-Agent': MOBILE_UA, 'Accept': 'text/html,*/*' },
      redirect: 'manual'
    });
    const loc = res.headers.get('location');
    if (!loc) {
      const html = await res.text().catch(() => '');
      return extractDouyinIdFromStr(html);
    }
    const nextUrl = new URL(loc, current).href;
    const found = extractDouyinIdFromStr(nextUrl);
    if (found) return found;
    current = nextUrl;
  }
  return '';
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
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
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

function findItemInRouterData(obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (Array.isArray(obj.item_list) && obj.item_list[0]) return obj.item_list[0];
  for (const val of Object.values(obj)) {
    const found = findItemInRouterData(val);
    if (found) return found;
  }
  return null;
}

async function downloadDouyin(rawUrl) {
  const id = await resolveDouyinId(rawUrl);
  const canonicalUrl = id ? `https://www.douyin.com/video/${id}` : rawUrl;

  // Lapis 1: Ekstrak langsung dari halaman share mobile Douyin (iesdouyin & m.douyin)
  if (id) {
    const shareTargets = [
      `https://www.iesdouyin.com/share/video/${id}/`,
      `https://m.douyin.com/share/video/${id}`
    ];
    for (const target of shareTargets) {
      try {
        const shareRes = await fetch(target, {
          headers: { 'User-Agent': MOBILE_UA, 'Accept': 'text/html' },
          redirect: 'follow'
        });
        const html = await shareRes.text();
        const routerData = extractBalancedJson(html, 'window._ROUTER_DATA');
        const item = findItemInRouterData(routerData);

        if (item) {
          const author = item.author?.nickname || '-';
          const title = item.desc || '-';
          if (Array.isArray(item.images) && item.images.length) {
            const imgs = item.images
              .map(im => im?.url_list?.[im.url_list.length - 1] || im?.url_list?.[0])
              .filter(Boolean);
            if (imgs.length) return { author, title, images: imgs, videoUrl: '', headers: { 'User-Agent': MOBILE_UA } };
          }
          const rawPlayList = item.video?.play_addr?.url_list || [];
          const directPlay = rawPlayList.find(u => u && !u.includes('playwm')) || rawPlayList[0];
          if (directPlay) {
            return {
              author,
              title,
              images: [],
              videoUrl: directPlay.replace('/playwm/', '/play/'),
              headers: { 'User-Agent': MOBILE_UA }
            };
          }
          const uri = item.video?.play_addr?.uri;
          if (uri) {
            return {
              author,
              title,
              images: [],
              videoUrl: `https://aweme.snssdk.com/aweme/v1/play/?video_id=${encodeURIComponent(uri)}&ratio=1080p&line=0`,
              headers: { 'User-Agent': MOBILE_UA }
            };
          }
        }

        const uriFallback = html.match(/"play_addr"\s*:\s*\{[^}]*"uri"\s*:\s*"([^"]+)"/);
        if (uriFallback) {
          return {
            author: '-',
            title: '-',
            images: [],
            videoUrl: `https://aweme.snssdk.com/aweme/v1/play/?video_id=${encodeURIComponent(uriFallback[1])}&ratio=1080p&line=0`,
            headers: { 'User-Agent': MOBILE_UA }
          };
        }
      } catch (_) {}
    }
  }

  // Lapis 2: TiklyDown JSON API
  try {
    const tdRes = await fetch(`https://api.tiklydown.eu.org/api/download?url=${encodeURIComponent(canonicalUrl)}`, {
      headers: { 'User-Agent': UA, 'Accept': 'application/json' }
    });
    const td = await safeJson(tdRes);
    const vid = td?.video?.noWatermark || td?.video?.watermark;
    if (vid) {
      return {
        author: td?.author?.name || '-',
        title: td?.title || '-',
        images: [],
        videoUrl: vid,
        headers: {}
      };
    }
    if (Array.isArray(td?.images) && td.images.length) {
      return {
        author: td?.author?.name || '-',
        title: td?.title || '-',
        images: td.images.map(i => i.url || i).filter(Boolean),
        videoUrl: '',
        headers: {}
      };
    }
  } catch (_) {}

  // Lapis 3: TikWM dengan canonical URL
  try {
    const data = await downloadTikwm(canonicalUrl);
    return {
      author: data.author?.nickname || '-',
      title: data.title || '-',
      images: Array.isArray(data.images) ? data.images : [],
      videoUrl: data.hdplay || data.play || '',
      headers: {}
    };
  } catch (_) {}

  // Lapis 4: LoveTik JSON API
  try {
    const ltRes = await fetch('https://lovetik.com/api/ajax/search', {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Accept': 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'
      },
      body: new URLSearchParams({ query: canonicalUrl })
    });
    const lt = await safeJson(ltRes);
    const links = Array.isArray(lt?.links) ? lt.links : [];
    const mp4 = links.find(l => l?.a && String(l.t || '').toLowerCase().includes('mp4')) || links[0];
    if (mp4?.a) {
      return {
        author: lt.author || '-',
        title: lt.desc || '-',
        images: [],
        videoUrl: mp4.a,
        headers: {}
      };
    }
  } catch (_) {}

  throw new Error('Video Douyin tidak dapat diakses (pastikan video publik dan link masih aktif).');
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

async function searchPinterest(query) {
  const payload = JSON.stringify({ options: { query, scope: 'pins' }, context: {} });
  const apiUrl = `https://www.pinterest.com/resource/BaseSearchResource/get/?source_url=%2Fsearch%2Fpins%2F%3Fq%3D${encodeURIComponent(query)}&data=${encodeURIComponent(payload)}`;
  const res = await fetch(apiUrl, {
    headers: {
      'User-Agent': UA,
      'Accept': 'application/json',
      'X-Requested-With': 'XMLHttpRequest'
    }
  });
  const json = await safeJson(res);
  const results = json?.resource_response?.data?.results || [];
  const valid = results.filter(x => x?.images?.orig?.url || x?.images?.['736x']?.url);
  if (!valid.length) throw new Error(`Tidak ditemukan hasil Pinterest untuk "${query}".`);

  const pick = valid[Math.floor(Math.random() * Math.min(valid.length, 12))];
  return {
    type: 'image',
    mediaUrl: pick.images?.orig?.url || pick.images?.['736x']?.url,
    title: pick.title || pick.grid_title || query,
    source: `https://www.pinterest.com/pin/${pick.id}/`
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
  const tags = (b.tags?.tags || []).slice(0, 6).map(t => `#${t.tag}`).join(' ');
  return {
    id: b.id,
    title: b.title || `Pixiv #${id}`,
    author: b.userName || 'Unknown',
    tags,
    imgUrl
  };
}

async function searchPixiv(query) {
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

  const pick = list[Math.floor(Math.random() * Math.min(list.length, 15))];
  return fetchPixivIllust(pick.id);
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
        const { buffer } = await fetchBuffer(data.videoUrl, data.headers);
        await sock.sendMessage(m.chat, { video: buffer, caption }, { quoted: m });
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
    description: 'Cari gambar atau download Pin/Video Pinterest',
    async execute({ sock, m, text, reply }) {
      if (!text) return reply('⚠️ Masukkan kata kunci atau link Pinterest!\nContoh:\n• *.pinterest anime aesthetic*\n• *.pinterest https://pin.it/xxxxx*');
      const url = extractUrl(text);
      await reply(url ? '⏳ Mengunduh media Pinterest...' : `🔍 Mencari Pinterest: *${text}*...`);
      try {
        const res = url ? await fetchPinterestUrl(url) : await searchPinterest(text);
        const { buffer, contentType } = await fetchBuffer(res.mediaUrl);
        const isVid = res.type === 'video' || contentType.includes('video');
        const caption = `📌 *PINTEREST*\n• *Judul:* ${res.title || '-'}${res.source ? `\n• *Link:* ${res.source}` : ''}`;
        await sock.sendMessage(m.chat, isVid ? { video: buffer, caption } : { image: buffer, caption }, { quoted: m });
      } catch (e) {
        await reply(`❌ Gagal memproses Pinterest: ${e.message}`);
      }
    }
  },
  {
    name: 'pixiv',
    aliases: ['pixivdl'],
    category: 'downloader',
    description: 'Cari ilustrasi atau download artwork Pixiv via link/ID',
    async execute({ sock, m, text, reply }) {
      if (!text) return reply('⚠️ Masukkan kata kunci, ID, atau link Pixiv!\nContoh:\n• *.pixiv Raiden Shogun*\n• *.pixiv https://www.pixiv.net/artworks/12345678*');
      const url = extractUrl(text);
      const idMatch = url ? url.match(/artworks\/(\d+)/i) : text.trim().match(/^(\d+)$/);
      await reply(idMatch ? '⏳ Mengunduh artwork Pixiv...' : `🎨 Mencari ilustrasi Pixiv: *${text}*...`);
      try {
        const art = idMatch ? await fetchPixivIllust(idMatch[1]) : await searchPixiv(text);
        const { buffer } = await fetchBuffer(art.imgUrl, { Referer: 'https://www.pixiv.net/' });
        const caption = `🎨 *PIXIV ARTWORK*\n• *Judul:* ${art.title}\n• *Artist:* ${art.author}\n• *ID:* ${art.id}${art.tags ? `\n• *Tags:* ${art.tags}` : ''}`;
        await sock.sendMessage(m.chat, { image: buffer, caption }, { quoted: m });
      } catch (e) {
        await reply(`❌ Gagal memproses Pixiv: ${e.message}`);
      }
    }
  }
];
