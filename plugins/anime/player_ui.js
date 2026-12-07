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

async function findOtakudesuAnimeUrl(base, rawQuery) {
  const normQuery = rawQuery.replace(/season\s*(\d+)/gi, 'Season $1').replace(/s(\d+)$/gi, 'Season $1').trim();
  const baseTitle = normQuery.replace(/\b(?:season|part|cour)\s*\d+\b/gi, '').trim();
  const seasonMatch = normQuery.match(/\b(?:season|s)\s*(\d+)\b/i);
  const targetSeason = seasonMatch ? seasonMatch[1] : '';

  const candidates = [normQuery];
  if (baseTitle && baseTitle.toLowerCase() !== normQuery.toLowerCase()) {
    candidates.push(baseTitle);
  }

  try {
    const jRes = await fetch(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(normQuery)}&limit=3`, {
      signal: AbortSignal.timeout(5000)
    });
    if (jRes.ok) {
      const jData = await jRes.json();
      for (const item of (jData.data || [])) {
        if (item.title) candidates.push(item.title);
        if (item.title_english) candidates.push(item.title_english);
      }
    }
  } catch (_) {}

  const tried = new Set();
  for (const q of candidates) {
    const key = q.toLowerCase().trim();
    if (!key || tried.has(key)) continue;
    tried.add(key);

    try {
      const sHtml = await dohCurl(`${base}/?s=${encodeURIComponent(q)}&post_type=anime`, {
        headers: { Referer: `${base}/` }
      });
      const links = [...sHtml.matchAll(/href=["'](https?:\/\/[^"']*otakudesu[^"']*\/anime\/[^"'\/]+\/?)["']/gi)]
        .map(x => x[1]);
      if (!links.length) continue;

      if (targetSeason) {
        const seasonUrl = links.find(u => new RegExp(`season-${targetSeason}|s${targetSeason}(?:-|/|$)`, 'i').test(u));
        if (seasonUrl) return seasonUrl;
      }
      return links[0];
    } catch (_) {}
  }
  return '';
}

async function resolveAnimeStream(query, epNum) {
  const base = 'https://otakudesu.blog';
  const animePageUrl = await findOtakudesuAnimeUrl(base, query);
  if (!animePageUrl) throw new Error(`Anime "${query}" tidak ditemukan di server`);

  const animeHtml = await dohCurl(animePageUrl, { headers: { Referer: `${base}/` } });
  const titleMatch = animeHtml.match(/<title>([^<]+)<\/title>/i);
  const title = (titleMatch?.[1] || query).replace(/\s*Subtitle Indonesia.*$/i, '').replace(/\s*-\s*Otakudesu.*$/i, '').trim();

  const epLinks = [...animeHtml.matchAll(/href=["'](https?:\/\/[^"']*\/episode\/[^"']+)["']/gi)].map(x => x[1]);
  const epUrl = epLinks.find(u => new RegExp(`(?:episode|eps?)-0*${epNum}(?:[-/]|$)`, 'i').test(u));
  if (!epUrl) throw new Error(`Episode ${epNum} belum rilis`);

  const epHtml = await dohCurl(epUrl, { headers: { Referer: animePageUrl } });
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

  let fallbackEmbedUrl = '';

  for (const cand of dcList.slice(0, 8)) {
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
      if (!fallbackEmbedUrl) fallbackEmbedUrl = embedUrl;
      const embedOrigin = new URL(embedUrl).origin;

      const playerHtml = await dohCurl(embedUrl, { headers: { Referer: `${base}/` } });
      const packed = playerHtml.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?<\/script>/i);
      const unpacked = packed ? unpackDeanEdwards(packed[0]) : playerHtml;
      const urls = [...unpacked.matchAll(/["']((?:https?:)?\/\/[^"'\s]+\.(?:m3u8|mp4)[^"'\s]*|\/[^"'\s]+\.(?:m3u8|mp4)[^"'\s]*)["']/gi)].map(x => x[1]);
      const chosen = urls.find(u => u.includes('.m3u8')) || urls[0];
      if (chosen) {
        const streamUrl = chosen.startsWith('http') ? chosen : (chosen.startsWith('//') ? `https:${chosen}` : `${embedOrigin}${chosen}`);
        return { title, epNum, quality: cand.q || '480p', streamUrl, referer: `${embedOrigin}/`, embedUrl };
      }
    } catch (_) {}
  }

  if (fallbackEmbedUrl) {
    return { title, epNum, quality: '480p', streamUrl: fallbackEmbedUrl, referer: `${base}/`, embedUrl: fallbackEmbedUrl, embedOnly: true };
  }
  throw new Error('Gagal mengekstrak stream video');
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
  video,iframe{width:100%;height:100%;border:none;object-fit:contain;background:#000}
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
  const vid = document.getElementById('vid');
  const embFrame = document.getElementById('embFrame');
  const seekBar = document.getElementById('seekBar');
  const curTime = document.getElementById('curTime');
  const durTime = document.getElementById('durTime');
  const btnPlay = document.getElementById('btnPlay');
  const overlay = document.getElementById('centerOverlay');
  const pill = document.getElementById('pillStatus');
  const logBox = document.getElementById('logBox');
  let chunks = 0, totalBytes = 0, usingEmbed = false;

  const log = (t) => { logBox.innerHTML += '<br>' + t; logBox.scrollTop = logBox.scrollHeight; };
  const fmt = (s) => {
    if (!isFinite(s)) return '00:00';
    const m = Math.floor(s / 60), r = Math.floor(s % 60);
    return String(m).padStart(2,'0') + ':' + String(r).padStart(2,'0');
  };

  const embedUrl = ${JSON.stringify(meta.embedUrl || '')};
  const switchToEmbed = (reason) => {
    if (usingEmbed || !embedUrl) return;
    usingEmbed = true;
    vid.pause();
    vid.style.display = 'none';
    overlay.classList.add('hidden');
    embFrame.style.display = 'block';
    embFrame.src = embedUrl;
    pill.textContent = 'EMBED MODE';
    pill.classList.remove('err');
    document.getElementById('stChunks').textContent = 'EMBED';
    log(reason + ' -> Beralih ke Embed Player langsung.');
  };

  document.getElementById('btnSwitchMode').onclick = () => switchToEmbed('Manual switch');

  const togglePlay = () => {
    if (vid.paused) { vid.play().catch(e => log('Play: ' + e.message)); btnPlay.textContent = '⏸'; overlay.classList.add('hidden'); }
    else { vid.pause(); btnPlay.textContent = '▶'; overlay.classList.remove('hidden'); }
  };

  overlay.onclick = togglePlay;
  btnPlay.onclick = togglePlay;
  document.getElementById('btnBack').onclick = () => { vid.currentTime = Math.max(0, vid.currentTime - 10); };
  document.getElementById('btnFwd').onclick = () => { vid.currentTime = Math.min(vid.duration || 9999, vid.currentTime + 10); };
  document.getElementById('volBar').oninput = (e) => { vid.volume = e.target.value; };
  document.getElementById('btnMute').onclick = () => {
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

  const embedOnly = ${JSON.stringify(Boolean(meta.embedOnly))};
  const isHls = ${JSON.stringify(isHls)};
  const srcUrl = isHls ? '/proxy/${id}/master.m3u8' : '/proxy/${id}/video.mp4';

  if (embedOnly) {
    switchToEmbed('Direct stream tidak tersedia');
  } else if (isHls && Hls.isSupported()) {
    const hls = new Hls({ enableWorker: true });
    hls.loadSource(srcUrl);
    hls.attachMedia(vid);
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      pill.textContent = 'STREAMING';
      log('HLS Manifest loaded. Ready to play.');
    });
    hls.on(Hls.Events.FRAG_LOADED, (_, data) => {
      chunks++;
      totalBytes += (data.frag?.stats?.total || 350000);
      document.getElementById('stChunks').textContent = chunks;
      document.getElementById('stDown').textContent = (totalBytes / 1048576).toFixed(2) + ' MB';
    });
    hls.on(Hls.Events.ERROR, (_, data) => {
      if (data.fatal) switchToEmbed('HLS error: ' + data.details);
    });
  } else {
    let connected = false;
    setTimeout(() => { if (!connected) switchToEmbed('Timeout koneksi MP4 proxy'); }, 7000);

    vid.src = srcUrl;
    vid.onloadedmetadata = () => {
      connected = true;
      pill.textContent = 'STREAMING';
      log('MP4 connected (' + fmt(vid.duration) + '). Tap Play.');
    };
    vid.oncanplay = () => { connected = true; pill.textContent = 'STREAMING'; };
    vid.onprogress = () => {
      if (vid.buffered.length && vid.duration) {
        const bufEnd = vid.buffered.end(vid.buffered.length - 1);
        document.getElementById('stDown').textContent = ((bufEnd / vid.duration) * 52).toFixed(2) + ' MB';
      }
    };
    vid.onerror = () => switchToEmbed('MP4 blocked by CDN');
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
  if (state.started) return;
  state.started = true;

  const srv = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, `http://127.0.0.1:${state.port}`);
      const parts = u.pathname.split('/').filter(Boolean);

      if (parts[0] === 'ping') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }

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
  });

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
