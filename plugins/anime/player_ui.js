const http = require('http');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const PLAYER_PORT = 8790;
const streams = new Map();
let publicBaseUrl = '';
let serverStarted = false;

async function resolveDohIp(hostname) {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) return hostname;
  try {
    const res = await fetch(`https://1.1.1.1/dns-query?name=${encodeURIComponent(hostname)}&type=A`, {
      headers: { 'Accept': 'application/dns-json' },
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

async function resolveAnimeStream(query, epNum) {
  const base = 'https://otakudesu.blog';
  const sHtml = await dohCurl(`${base}/?s=${encodeURIComponent(query)}&post_type=anime`, { headers: { Referer: `${base}/` } });
  const m = sHtml.match(/href=["'](https?:\/\/[^"']*otakudesu[^"']*\/anime\/[^"'\/]+\/?)["']/i);
  if (!m) throw new Error('Anime tidak ditemukan');

  const animeHtml = await dohCurl(m[1], { headers: { Referer: `${base}/` } });
  const titleMatch = animeHtml.match(/<title>([^<]+)<\/title>/i);
  const title = (titleMatch?.[1] || query).replace(/\s*Subtitle Indonesia.*$/i, '').replace(/\s*-\s*Otakudesu.*$/i, '').trim();
  const posterMatch = animeHtml.match(/<img[^>]+src=["']([^"']+wp-content\/uploads[^"']+)["']/i);
  const posterUrl = posterMatch ? posterMatch[1] : '';

  const epLinks = [...animeHtml.matchAll(/href=["'](https?:\/\/[^"']*\/episode\/[^"']+)["']/gi)].map(x => x[1]);
  const epUrl = epLinks.find(u => new RegExp(`(?:episode|eps?)-0*${epNum}(?:[-/]|$)`, 'i').test(u));
  if (!epUrl) throw new Error(`Episode ${epNum} belum rilis`);

  const epHtml = await dohCurl(epUrl, { headers: { Referer: m[1] } });
  const dcList = [...epHtml.matchAll(/data-content=["']([^"']+)["']/gi)]
    .map(x => { try { return JSON.parse(Buffer.from(x[1], 'base64').toString('utf8')); } catch { return null; } })
    .filter(Boolean)
    .sort((a, b) => (b.q === '480p' ? 2 : 1) - (a.q === '480p' ? 2 : 1));

  const nonceRaw = await dohCurl(`${base}/wp-admin/admin-ajax.php`, {
    method: 'POST',
    postData: 'action=aa1208d27f29ca340c92c66d1926f13f',
    headers: { Referer: epUrl, 'X-Requested-With': 'XMLHttpRequest' }
  });
  const nonce = JSON.parse(nonceRaw).data;

  for (const cand of dcList.slice(0, 5)) {
    try {
      const embRaw = await dohCurl(`${base}/wp-admin/admin-ajax.php`, {
        method: 'POST',
        postData: `id=${cand.id}&i=${cand.i}&q=${cand.q}&nonce=${nonce}&action=2a3505c93b0035d3f455df82bf976b84`,
        headers: { Referer: epUrl, 'X-Requested-With': 'XMLHttpRequest' }
      });
      const iframeHtml = Buffer.from(JSON.parse(embRaw).data || '', 'base64').toString('utf8');
      const srcMatch = iframeHtml.match(/src=["']([^"']+)["']/i);
      if (!srcMatch) continue;

      const embedUrl = new URL(srcMatch[1], epUrl).href;
      const embedOrigin = new URL(embedUrl).origin;
      const playerHtml = await dohCurl(embedUrl, { headers: { Referer: `${base}/` } });
      const packed = playerHtml.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?<\/script>/i);
      const unpacked = packed ? unpackDeanEdwards(packed[0]) : playerHtml;
      const urls = [...unpacked.matchAll(/["']((?:https?:)?\/\/[^"'\s]+\.(?:m3u8|mp4)[^"'\s]*|\/[^"'\s]+\.(?:m3u8|mp4)[^"'\s]*)["']/gi)].map(x => x[1]);
      const chosen = urls.find(u => u.includes('.m3u8')) || urls[0];
      if (chosen) {
        const streamUrl = chosen.startsWith('http') ? chosen : (chosen.startsWith('//') ? `https:${chosen}` : `${embedOrigin}${chosen}`);
        return { title, epNum, quality: cand.q || '480p', streamUrl, referer: `${embedOrigin}/`, posterUrl };
      }
    } catch (_) {}
  }
  throw new Error('Gagal mengekstrak stream video');
}

function buildPlayerHtml(id, meta) {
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
  .video-wrap{position:relative;width:100%;aspect-ratio:16/9;background:#000;border-radius:14px;overflow:hidden;margin-bottom:16px}
  video{width:100%;height:100%;object-fit:contain;background:#000}
  .center-play{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.35);cursor:pointer;transition:.2s}
  .center-play.hidden{opacity:0;pointer-events:none}
  .play-circle{width:64px;height:64px;border-radius:50%;background:#fff;color:#0b1117;display:flex;align-items:center;justify-content:center;font-size:26px;padding-left:4px;box-shadow:0 4px 20px rgba(0,0,0,.5)}
  .title-main{font-size:20px;font-weight:700;color:#fff;margin-bottom:2px}
  .source-sub{font-size:13px;color:#8696a0;margin-bottom:16px}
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
  .log-box{background:#0b1117;border:1px solid #1f2c34;border-radius:10px;padding:10px;font-family:monospace;font-size:12px;color:#8696a0;line-height:1.5;max-height:80px;overflow-y:auto}
</style>
</head>
<body>
  <div class="card">
    <div class="top-row">
      <div>
        <div class="badge">NOW PLAYING ANIME</div>
        <div class="sub-top">${meta.title} • Ep ${meta.epNum}</div>
      </div>
      <button class="icon-btn" id="btnMuteTop">🔊</button>
    </div>

    <div class="video-wrap" id="videoBox">
      <video id="vid" playsinline preload="auto"></video>
      <div class="center-play" id="centerOverlay"><div class="play-circle">▶</div></div>
    </div>

    <div class="title-main">${meta.title} — Ep ${meta.epNum}</div>
    <div class="source-sub">Xenius Anime Stream • ${meta.quality} Sub Indo</div>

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
      <div class="badge">HLS STREAM MONITOR</div>
      <div class="status-pill" id="pillStatus">CONNECTING</div>
    </div>
    <div class="sub-top" id="hostLabel">xenius-anime-stream.local</div>

    <div class="grid">
      <div class="stat-box"><div class="stat-lbl">MIME</div><div class="stat-val" id="stMime">video/mp2t</div></div>
      <div class="stat-box"><div class="stat-lbl">Downloaded</div><div class="stat-val" id="stDown">0.00 MB</div></div>
      <div class="stat-box"><div class="stat-lbl">Quality</div><div class="stat-val">${meta.quality}</div></div>
      <div class="stat-box"><div class="stat-lbl">Progress</div><div class="stat-val" id="stProg">0%</div></div>
      <div class="stat-box"><div class="stat-lbl">Chunks</div><div class="stat-val" id="stChunks">0</div></div>
      <div class="stat-box"><div class="stat-lbl">Loop</div><div class="stat-val" id="stLoop">OFF</div></div>
    </div>

    <div class="log-box" id="logBox">Connecting to anime stream proxy...</div>
  </div>

<script>
  const vid = document.getElementById('vid');
  const seekBar = document.getElementById('seekBar');
  const curTime = document.getElementById('curTime');
  const durTime = document.getElementById('durTime');
  const btnPlay = document.getElementById('btnPlay');
  const overlay = document.getElementById('centerOverlay');
  const pill = document.getElementById('pillStatus');
  const logBox = document.getElementById('logBox');
  let chunks = 0, totalBytes = 0;

  document.getElementById('hostLabel').textContent = location.host;
  const log = (t) => { logBox.innerHTML += '<br>' + t; logBox.scrollTop = logBox.scrollHeight; };
  const fmt = (s) => {
    if (!isFinite(s)) return '00:00';
    const m = Math.floor(s / 60), r = Math.floor(s % 60);
    return String(m).padStart(2,'0') + ':' + String(r).padStart(2,'0');
  };

  const togglePlay = () => {
    if (vid.paused) { vid.play(); btnPlay.textContent = '⏸'; overlay.classList.add('hidden'); }
    else { vid.pause(); btnPlay.textContent = '▶'; overlay.classList.remove('hidden'); }
  };

  overlay.onclick = togglePlay;
  btnPlay.onclick = togglePlay;
  document.getElementById('btnBack').onclick = () => { vid.currentTime = Math.max(0, vid.currentTime - 10); };
  document.getElementById('btnFwd').onclick = () => { vid.currentTime = Math.min(vid.duration || 9999, vid.currentTime + 10); };
  document.getElementById('volBar').oninput = (e) => { vid.volume = e.target.value; };
  document.getElementById('btnMute').onclick = document.getElementById('btnMuteTop').onclick = () => {
    vid.muted = !vid.muted;
    document.getElementById('btnMute').textContent = vid.muted ? '🔇' : '🔊';
  };
  document.getElementById('btnLoop').onclick = () => {
    vid.loop = !vid.loop;
    document.getElementById('stLoop').textContent = vid.loop ? 'ON' : 'OFF';
  };

  vid.ontimeupdate = () => {
    curTime.textContent = fmt(vid.currentTime);
    durTime.textContent = fmt(vid.duration);
    if (vid.duration) {
      const pct = (vid.currentTime / vid.duration) * 100;
      seekBar.value = pct;
      document.getElementById('stProg').textContent = Math.round(pct) + '%';
    }
  };
  seekBar.oninput = () => { if (vid.duration) vid.currentTime = (seekBar.value / 100) * vid.duration; };

  const srcUrl = '/proxy/${id}/master.m3u8';
  if (Hls.isSupported()) {
    const hls = new Hls({ enableWorker: true });
    hls.loadSource(srcUrl);
    hls.attachMedia(vid);
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      pill.textContent = 'STREAMING';
      log('Manifest loaded. Ready to play.');
    });
    hls.on(Hls.Events.FRAG_LOADED, (_, data) => {
      chunks++;
      totalBytes += (data.frag?.stats?.total || 350000);
      document.getElementById('stChunks').textContent = chunks;
      document.getElementById('stDown').textContent = (totalBytes / 1048576).toFixed(2) + ' MB';
    });
    hls.on(Hls.Events.ERROR, (_, data) => {
      if (data.fatal) {
        pill.textContent = 'ERROR';
        pill.classList.add('err');
        log('Stream error: ' + data.details);
      }
    });
  } else {
    vid.src = srcUrl;
  }
</script>
</body>
</html>`;
}

function startPlayerServer() {
  if (serverStarted) return;
  serverStarted = true;

  const srv = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, `http://127.0.0.1:${PLAYER_PORT}`);
      const parts = u.pathname.split('/').filter(Boolean);

      if (parts[0] === 'watch' && parts[1]) {
        const meta = streams.get(parts[1]);
        if (!meta) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          return res.end('Session expired');
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(buildPlayerHtml(parts[1], meta));
      }

      if (parts[0] === 'proxy' && parts[1]) {
        const meta = streams.get(parts[1]);
        if (!meta) {
          res.writeHead(404);
          return res.end();
        }
        const origin = new URL(meta.referer).origin;
        const target = parts[2] === 'seg' ? u.searchParams.get('u') : meta.streamUrl;
        const targetUrl = new URL(target);
        const ip = await resolveDohIp(targetUrl.hostname);

        const args = ['-sSL', '--compressed', '--max-time', '25', '-A', UA,
          '-H', `Referer: ${meta.referer}`, '-H', `Origin: ${origin}`];
        if (ip) args.push('--resolve', `${targetUrl.hostname}:443:${ip}`);
        args.push(target);

        if (target.includes('.m3u8')) {
          const { stdout } = await execFileAsync('curl', args, { maxBuffer: 10 * 1024 * 1024 });
          const rewritten = stdout.split(/\r?\n/).map(line => {
            const t = line.trim();
            if (!t || t.startsWith('#')) return line;
            const abs = new URL(t, target).href;
            return `/proxy/${parts[1]}/seg?u=${encodeURIComponent(abs)}`;
          }).join('\n');
          res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Access-Control-Allow-Origin': '*' });
          return res.end(rewritten);
        } else {
          res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Access-Control-Allow-Origin': '*' });
          const child = spawn('curl', args);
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
  });

  srv.listen(PLAYER_PORT, '127.0.0.1');

  const cf = spawn('cloudflared', ['tunnel', '--url', `http://127.0.0.1:${PLAYER_PORT}`]);
  cf.on('error', () => {});
  cf.stderr.on('data', (chunk) => {
    const m = String(chunk).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
    if (m) publicBaseUrl = m[0];
  });
}

startPlayerServer();

module.exports = [
  {
    name: 'animeplayer',
    aliases: ['player', 'streamui', 'nontonui'],
    category: 'anime',
    description: 'Buka Anime Stream Player UI (dark mode + seekbar + HLS monitor)',
    async execute({ m, text, reply }) {
      const match = String(text || '').trim().match(/^(.+?)\s+(\d+(?:\.\d+)?)$/);
      if (!match) {
        return reply('⚠️ Format: *.animeplayer <judul anime> <episode>*\nContoh: *.animeplayer Sousou no Frieren 1*');
      }

      if (!publicBaseUrl) {
        return reply('⚠️ Tunnel `cloudflared` belum aktif. Jalankan `pkg install -y cloudflared` di Termux lalu ketik `.reload`.');
      }

      const query = match[1].trim();
      const epNum = match[2].trim();
      await reply(`🎬 Menyiapkan *Anime Stream UI* untuk *${query}* Ep *${epNum}*...`);

      try {
        const meta = await resolveAnimeStream(query, epNum);
        const id = crypto.randomBytes(4).toString('hex');
        streams.set(id, meta);

        let imgB64 = '';
        if (meta.posterUrl) {
          try {
            const pRes = await fetch(meta.posterUrl, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(5000) });
            if (pRes.ok) imgB64 = Buffer.from(await pRes.arrayBuffer()).toString('base64');
          } catch (_) {}
        }
        if (!imgB64) {
          imgB64 = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
        }

        const watchUrl = `${publicBaseUrl}/watch/${id}`;
        const nextEp = Number(epNum) + 1;
        const res = await fetch('http://127.0.0.1:8766/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sendCarousel',
            jid: m.chat,
            body: `🎬 *ANIME STREAM PLAYER UI*\n• *Judul:* ${meta.title} (Ep ${epNum})\n• *Kualitas:* ${meta.quality} • Sub Indo\n• Tap tombol pada kartu di bawah untuk membuka pemutar dark-mode + HLS Monitor`,
            footer: 'Xenius Anime Stream UI',
            cards: [
              {
                imageBase64: imgB64,
                title: `NOW PLAYING: ${meta.title}`,
                body: `Episode ${epNum} • ${meta.quality} Sub Indo\nSeekbar, -10s / +10s, Volume & Stream Monitor`,
                footer: 'Xenius Anime Player',
                buttonText: '▶ Buka Anime Player UI',
                buttonUrl: watchUrl
              },
              {
                imageBase64: imgB64,
                title: `NEXT: ${meta.title} Ep ${nextEp}`,
                body: `Lanjut nonton episode berikutnya atau buka sumber asli`,
                footer: 'Xenius Anime Player',
                buttonText: '🌐 Buka Stream Langsung',
                buttonUrl: watchUrl
              }
            ]
          })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.ok) {
          return reply(`🎬 *${meta.title} — Episode ${epNum}*\nBuka Anime Stream UI:\n${watchUrl}`);
        }
      } catch (e) {
        await reply(`❌ Gagal membuka player UI: ${e.message}`);
      }
    }
  }
];
