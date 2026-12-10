const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const net = require('net');
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);

const CONFIG_PATH = path.join(__dirname, 'vps_config.json');

const VPS_CATALOG = {
  'dahono-1gb': {
    provider: 'Dahono Router',
    tier: '10k',
    price: 'Rp 10.000 / bulan',
    spec: '0.5 vCPU • 1 GB RAM • 10 GB SSD',
    network: 'NAT IPv4 (100 port) + IPv6 /64',
    location: 'Jakarta, Indonesia'
  },
  'racknerd-1gb': {
    provider: 'RackNerd Promo',
    tier: '10k',
    price: '~$10.98 / tahun (±Rp 14rb/bln)',
    spec: '1 vCPU • 1 GB RAM • 15 GB SSD',
    network: 'KVM • 1 Dedicated IPv4',
    location: 'United States (US)'
  },
  'dahono-2gb': {
    provider: 'Dahono Router (Paket S)',
    tier: '20k',
    price: 'Rp 15.000 / bulan',
    spec: '1 vCPU • 2 GB RAM DDR4 ECC • 15 GB SSD',
    network: 'NAT IPv4 (100 port) + IPv6 /64',
    location: 'Jakarta, Indonesia'
  },
  'awan-2gb': {
    provider: 'AwanVPS (Starter)',
    tier: '20k',
    price: 'Rp 18.000 / bulan',
    spec: '1 Core CPU • 2 GB RAM • 20 GB HDD',
    network: 'NAT IPv4 (2 port + SSH) • 50 Mbps',
    location: 'Indonesia'
  },
  'helipod-2gb': {
    provider: 'Helipod (VPS S EU)',
    tier: '20k',
    price: 'Rp 20.925 / bulan',
    spec: '2 GB RAM • 30 GB SSD • Unlimited BW',
    network: 'Full VPS Non-NAT (Dedicated IPv4)',
    location: 'Eropa (EU)'
  }
};

const CLOUD_PROFILES = {
  do: {
    label: 'DigitalOcean',
    sizes: { '1gb': 's-1vcpu-1gb', '2gb': 's-1vcpu-2gb', '4gb': 's-2vcpu-4gb' },
    images: { ubuntu24: 'ubuntu-24-04-x64', ubuntu22: 'ubuntu-22-04-x64', debian12: 'debian-12-x64' },
    defaultRegion: 'sgp1'
  },
  bitlaunch: {
    label: 'BitLaunch',
    sizes: { '1gb': 's-1vcpu-1gb', '2gb': 's-1vcpu-2gb', '4gb': 's-2vcpu-4gb' },
    images: { ubuntu24: 'ubuntu-24-04-x64', ubuntu22: 'ubuntu-22-04-x64', debian12: 'debian-12-x64' },
    defaultRegion: 'sgp1'
  },
  vultr: {
    label: 'Vultr',
    sizes: { '1gb': 'vc2-1c-1gb', '2gb': 'vc2-1c-2gb', '4gb': 'vc2-2c-4gb' },
    images: { ubuntu24: 2284, ubuntu22: 1743, debian12: 2136 },
    defaultRegion: 'sgp'
  },
  linode: {
    label: 'Linode (Akamai)',
    sizes: { '1gb': 'g6-nanode-1', '2gb': 'g6-standard-1', '4gb': 'g6-standard-2' },
    images: { ubuntu24: 'linode/ubuntu24.04', ubuntu22: 'linode/ubuntu22.04', debian12: 'linode/debian12' },
    defaultRegion: 'ap-south'
  }
};

function loadConfig() {
  const defaultPayment = {
    activeGateway: 'pakasir',
    pakasir: { project: '', apiKey: '' },
    duitku: { merchantCode: '', apiKey: '', sandbox: false },
    staticQris: '',
    prices: { '1gb': 55000, '2gb': 95000, '4gb': 175000 }
  };
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      const pay = parsed.payment || {};
      return {
        activeProvider: parsed.activeProvider || 'bitlaunch',
        tokens: parsed.tokens || { do: '', bitlaunch: '', vultr: '', linode: '' },
        ownerNumbers: Array.isArray(parsed.ownerNumbers) ? parsed.ownerNumbers : [],
        savedServers: Array.isArray(parsed.savedServers) ? parsed.savedServers : [],
        pendingOrders: Array.isArray(parsed.pendingOrders) ? parsed.pendingOrders : [],
        payment: {
          activeGateway: pay.activeGateway || 'pakasir',
          pakasir: { ...defaultPayment.pakasir, ...(pay.pakasir || {}) },
          duitku: { ...defaultPayment.duitku, ...(pay.duitku || {}) },
          staticQris: pay.staticQris || '',
          prices: { ...defaultPayment.prices, ...(pay.prices || {}) }
        }
      };
    }
  } catch (_) {}
  return {
    activeProvider: 'bitlaunch',
    tokens: { do: '', bitlaunch: '', vultr: '', linode: '' },
    ownerNumbers: [],
    savedServers: [],
    pendingOrders: [],
    payment: defaultPayment
  };
}

function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), { mode: 0o600 });
}

function generatePassword(len = 14) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#%';
  const bytes = crypto.randomBytes(len);
  let out = 'Xns@';
  for (let i = 0; i < len - 4; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function checkPortOnline(host, port = 22, timeoutMs = 3500) {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = new net.Socket();
    let done = false;

    const finish = (online) => {
      if (done) return;
      done = true;
      try { socket.destroy(); } catch (_) {}
      resolve({ online, ms: Date.now() - start });
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(Number(port) || 22, host);
  });
}

function parseVpsInput(rawText) {
  // Rapikan spasi nyasar di dalam angka IP (misal "103.150.10 .25" -> "103.150.10.25")
  const normalized = rawText.replace(
    /(\d{1,3})\s*\.\s*(\d{1,3})\s*\.\s*(\d{1,3})\s*\.\s*(\d{1,3})/g,
    '$1.$2.$3.$4'
  );

  const ipRegex = /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g;
  const allIps = (normalized.match(ipRegex) || []).filter(
    ip => ip !== '0.0.0.0' && !ip.startsWith('127.')
  );
  const host = allIps[0] || '';

  // Cari port dari format IP:PORT, -p PORT, atau Port: PORT
  let port = 22;
  if (host) {
    const afterIp = normalized.split(host)[1] || '';
    const colonPort = afterIp.match(/^\s*:\s*(\d{2,5})/);
    if (colonPort) {
      port = Number(colonPort[1]);
    }
  }
  if (port === 22) {
    const flagPort = normalized.match(/(?:-p|--port|port\s*[:=])\s*(\d{2,5})/i);
    if (flagPort) port = Number(flagPort[1]);
  }

  // Cari username
  let user = 'root';
  const atUser = normalized.match(/([a-zA-Z0-9._-]+)@\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/);
  const labelUser = normalized.match(/(?:user(?:name)?|login)\s*[:=]\s*([a-zA-Z0-9._-]+)/i);
  if (atUser) user = atUser[1];
  else if (labelUser) user = labelUser[1];

  // Cari password
  let password = '';
  const labelPass = normalized.match(/(?:pass(?:word)?|sandi|pwd)\s*[:=]\s*([^\s|]+)/i);
  if (labelPass) {
    password = labelPass[1].trim();
  } else if (normalized.includes('|')) {
    const parts = normalized.split('|').map(s => s.trim()).filter(Boolean);
    if (parts.length >= 4) {
      password = parts[3];
      if (parts[2] && !parts[2].includes('.')) user = parts[2];
    } else if (parts.length === 3 && !parts[2].includes('.')) {
      password = parts[2];
    }
  }

  // Nama server
  let name = '';
  if (normalized.includes('|')) {
    const firstPart = normalized.split('|')[0].trim();
    if (firstPart && !firstPart.includes(host)) {
      name = firstPart.toLowerCase().replace(/[^a-z0-9-_]/g, '-').replace(/-+/g, '-');
    }
  }
  if (!name && host) {
    const lastOctet = host.split('.').pop();
    name = `vps-${lastOctet}`;
  }

  return { name, host, port, user, password };
}

function checkOwner(m, ctx = {}) {
  if (ctx.isOwner === true || ctx.isCreator === true || ctx.isSudo === true) return true;
  if (m?.key?.fromMe === true) return true;

  const sender = String(ctx.sender || m?.key?.participant || m?.participant || m?.key?.remoteJid || '');
  const senderNum = sender.replace(/[^0-9]/g, '');
  const cfg = loadConfig();

  if (senderNum && cfg.ownerNumbers.includes(senderNum)) return true;

  const globalOwners = []
    .concat(global.owner || [])
    .concat(global.owners || [])
    .map(v => String(Array.isArray(v) ? v[0] : v).replace(/[^0-9]/g, ''))
    .filter(Boolean);

  return Boolean(senderNum && globalOwners.includes(senderNum));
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
    cleanQuery = rawText.replace(/^[.!/#]?(?:createvps|cvps|vps|buatvps)\b/i, '').trim();
  } else if (msgBody) {
    cleanQuery = String(msgBody).replace(/^[.!/#]?(?:createvps|cvps|vps|buatvps)\b/i, '').trim();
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

  return { sock, m, ctx, jid, replyFn, cleanQuery };
}

async function fetchCloudServers(provider, token) {
  if (!token) return [];
  if (provider === 'do') {
    const res = await fetch('https://api.digitalocean.com/v2/droplets?per_page=30', {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12000)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || `HTTP ${res.status}`);
    return (data.droplets || []).map(d => {
      const pub = (d.networks?.v4 || []).find(n => n.type === 'public');
      return {
        name: d.name,
        host: pub?.ip_address || '',
        port: 22,
        user: 'root',
        password: '(cek email / SSH key)',
        provider: 'DigitalOcean',
        status: d.status
      };
    }).filter(s => s.host);
  }

  if (provider === 'bitlaunch') {
    const res = await fetch('https://app.bitlaunch.io/api/servers', {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12000)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || `HTTP ${res.status}`);
    return (Array.isArray(data) ? data : []).map(s => ({
      name: s.name || `bl-${s.id}`,
      host: s.ipv4 || '',
      port: 22,
      user: 'root',
      password: '(sesuai order BitLaunch)',
      provider: 'BitLaunch',
      status: s.status
    })).filter(s => s.host);
  }

  if (provider === 'vultr') {
    const res = await fetch('https://api.vultr.com/v2/instances', {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12000)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return (data.instances || []).map(i => ({
      name: i.label || i.hostname || `vultr-${i.id.slice(0, 6)}`,
      host: i.main_ip || '',
      port: 22,
      user: 'root',
      password: i.default_password || '(cek panel Vultr)',
      provider: 'Vultr',
      status: i.status
    })).filter(s => s.host && s.host !== '0.0.0.0');
  }

  if (provider === 'linode') {
    const res = await fetch('https://api.linode.com/v4/linode/instances', {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12000)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.errors?.[0]?.reason || `HTTP ${res.status}`);
    return (data.data || []).map(l => ({
      name: l.label || `linode-${l.id}`,
      host: (l.ipv4 || [])[0] || '',
      port: 22,
      user: 'root',
      password: '(sesuai order Linode)',
      provider: 'Linode',
      status: l.status
    })).filter(s => s.host);
  }

  return [];
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function provisionCloudVps({ provider, token, hostname, sizeKey, osKey, regionKey, rootPass }) {
  const prof = CLOUD_PROFILES[provider];
  if (!prof) throw new Error(`Provider ${provider} tidak didukung.`);
  const sizeSlug = prof.sizes[sizeKey] || prof.sizes['1gb'];
  const imageSlug = prof.images[osKey] || prof.images.ubuntu22;
  const region = regionKey || prof.defaultRegion;

  const cloudInit = [
    '#cloud-config',
    'chpasswd:',
    '  list: |',
    `    root:${rootPass}`,
    '  expire: False',
    'ssh_pwauth: True'
  ].join('\n');

  if (provider === 'do') {
    const res = await fetch('https://api.digitalocean.com/v2/droplets', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: hostname, region, size: sizeSlug, image: imageSlug, user_data: cloudInit }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await res.json();
    if (!res.ok || !data.droplet) throw new Error(data.message || `HTTP ${res.status}`);
    const id = data.droplet.id;
    let ipv4 = '';
    for (let i = 0; i < 14 && !ipv4; i++) {
      await sleep(4000);
      const chk = await fetch(`https://api.digitalocean.com/v2/droplets/${id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (chk.ok) {
        const j = await chk.json();
        const pub = (j.droplet?.networks?.v4 || []).find(n => n.type === 'public');
        if (pub?.ip_address) ipv4 = pub.ip_address;
      }
    }
    return { id, ipv4 };
  }

  if (provider === 'bitlaunch') {
    const res = await fetch('https://app.bitlaunch.io/api/servers', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: hostname,
        hostID: 4,
        hostImageID: imageSlug,
        sizeID: sizeSlug,
        regionID: region,
        password: rootPass,
        initscript: cloudInit
      }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await res.json();
    if (!res.ok || !data.id) throw new Error(data.message || `HTTP ${res.status}`);
    let ipv4 = data.ipv4 || '';
    for (let i = 0; i < 14 && !ipv4; i++) {
      await sleep(4000);
      const chk = await fetch(`https://app.bitlaunch.io/api/servers/${data.id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (chk.ok) {
        const j = await chk.json();
        if (j.ipv4) ipv4 = j.ipv4;
      }
    }
    return { id: data.id, ipv4 };
  }

  if (provider === 'vultr') {
    const res = await fetch('https://api.vultr.com/v2/instances', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        label: hostname,
        hostname,
        region,
        plan: sizeSlug,
        os_id: imageSlug,
        user_data: Buffer.from(cloudInit).toString('base64')
      }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await res.json();
    if (!res.ok || !data.instance) throw new Error(data.error || `HTTP ${res.status}`);
    const id = data.instance.id;
    let ipv4 = data.instance.main_ip && data.instance.main_ip !== '0.0.0.0' ? data.instance.main_ip : '';
    const pass = data.instance.default_password || rootPass;
    for (let i = 0; i < 14 && !ipv4; i++) {
      await sleep(4000);
      const chk = await fetch(`https://api.vultr.com/v2/instances/${id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (chk.ok) {
        const j = await chk.json();
        if (j.instance?.main_ip && j.instance.main_ip !== '0.0.0.0') ipv4 = j.instance.main_ip;
      }
    }
    return { id, ipv4, password: pass };
  }

  if (provider === 'linode') {
    const res = await fetch('https://api.linode.com/v4/linode/instances', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        label: hostname,
        region,
        type: sizeSlug,
        image: imageSlug,
        root_pass: rootPass
      }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await res.json();
    if (!res.ok || !data.id) throw new Error(data.errors?.[0]?.reason || `HTTP ${res.status}`);
    return { id: data.id, ipv4: (data.ipv4 || [])[0] || '' };
  }
}

function buildInstallOneLiner(repoUrl = 'https://github.com/mobyrchi/xenius-bot.git') {
  return `((fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048) && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile || true) && apt update -y && apt install -y curl git python3 python3-pip ffmpeg && (pip3 install --break-system-packages pillow || pip3 install pillow) && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt install -y nodejs && npm install -g pm2 && (git clone ${repoUrl} ~/xenius-bot || true) && cd ~/xenius-bot && npm install`;
}

const activePollers = global.__xeniusVpsPollers || (global.__xeniusVpsPollers = new Map());

async function resolveIpv4Doh(hostname) {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) return hostname;

  // 1. Direct UDP/TCP DNS via c-ares Node.js (bypass DNS Android/Termux yang bermasalah)
  try {
    const { Resolver } = require('dns').promises;
    const resolver = new Resolver();
    resolver.setServers(['8.8.8.8', '1.1.1.1', '9.9.9.9', '208.67.222.222']);
    const ips = await Promise.race([
      resolver.resolve4(hostname),
      new Promise((_, rej) => setTimeout(() => rej(new Error('dns_timeout')), 5000))
    ]);
    if (Array.isArray(ips) && ips[0]) return ips[0];
  } catch (_) {}

  // 2. Fallback DNS-over-HTTPS
  for (const doh of [
    `https://1.1.1.1/dns-query?name=${encodeURIComponent(hostname)}&type=A`,
    `https://8.8.8.8/resolve?name=${encodeURIComponent(hostname)}&type=A`,
    `https://9.9.9.9:5053/dns-query?name=${encodeURIComponent(hostname)}&type=A`
  ]) {
    try {
      const { stdout } = await execFileAsync('curl', [
        '-sSL', '-4', '-k', '--max-time', '8',
        '-H', 'Accept: application/dns-json',
        doh
      ]);
      const data = JSON.parse(stdout);
      const ans = (data.Answer || []).find(a => a.type === 1 && a.data);
      if (ans?.data) return ans.data;
    } catch (_) {}
  }
  return '';
}

async function termuxCurl(url, { method = 'GET', jsonBody = null, binary = false, timeoutSec = 20 } = {}) {
  const u = new URL(url);
  const ip = await resolveIpv4Doh(u.hostname);

  const buildArgs = (useResolve) => {
    const args = [
      '-sSL', '-4', '--compressed',
      '--connect-timeout', '12',
      '--max-time', String(timeoutSec),
      '-A', 'Mozilla/5.0 (Linux; Android 15) XeniusBot/1.0'
    ];
    if (useResolve && ip && u.protocol === 'https:') {
      args.push('--resolve', `${u.hostname}:443:${ip}`);
    }
    if (method === 'POST') {
      args.push('-X', 'POST', '-H', 'Content-Type: application/json', '-H', 'Accept: application/json');
      if (jsonBody !== null) args.push('-d', JSON.stringify(jsonBody));
    }
    args.push(url);
    return args;
  };

  const opts = binary
    ? { encoding: 'buffer', maxBuffer: 8 * 1024 * 1024 }
    : { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 };

  try {
    const { stdout } = await execFileAsync('curl', buildArgs(true), opts);
    if (stdout && stdout.length > 0) return stdout;
  } catch (_) {}

  try {
    const { stdout } = await execFileAsync('curl', buildArgs(false), opts);
    if (!stdout || stdout.length === 0) throw new Error(`Respons kosong dari ${u.hostname}`);
    return stdout;
  } catch (err) {
    throw new Error(`Koneksi ke ${u.hostname} gagal (IP=${ip || 'tidak ditemukan'}): ${err.stderr?.toString().trim() || err.message}`);
  }
}

async function termuxCurlJson(url, opts = {}) {
  const raw = await termuxCurl(url, { ...opts, binary: false });
  try {
    return JSON.parse(raw);
  } catch (_) {
    const preview = String(raw).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
    throw new Error(`Respons bukan JSON valid: ${preview || '(kosong)'}`);
  }
}

function crc16Qris(str) {
  let crc = 0xFFFF;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) !== 0 ? (((crc << 1) ^ 0x1021) & 0xFFFF) : ((crc << 1) & 0xFFFF);
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function makeDynamicQris(staticQris, amount) {
  let clean = String(staticQris || '').trim().replace(/6304[0-9A-Fa-f]{4}$/, '');
  clean = clean.replace('010211', '010212').replace(/54\d{2}\d+(?=5802ID)/, '');
  const amtStr = String(Math.round(Number(amount)));
  const tag54 = `54${String(amtStr.length).padStart(2, '0')}${amtStr}`;
  clean = clean.includes('5802ID') ? clean.replace('5802ID', `${tag54}5802ID`) : `${clean}${tag54}`;
  const forCrc = `${clean}6304`;
  return `${forCrc}${crc16Qris(forCrc)}`;
}

async function renderQrisBuffer(qrisString) {
  try {
    const QRCode = require('qrcode');
    return await QRCode.toBuffer(qrisString, { width: 512, margin: 2 });
  } catch (_) {}

  const qrEndpoints = [
    `https://api.qrserver.com/v1/create-qr-code/?size=512x512&margin=16&data=${encodeURIComponent(qrisString)}`,
    `https://quickchart.io/qr?size=512&margin=2&text=${encodeURIComponent(qrisString)}`
  ];

  let lastErr = '';
  for (const endpoint of qrEndpoints) {
    try {
      const buf = await termuxCurl(endpoint, { binary: true, timeoutSec: 15 });
      if (Buffer.isBuffer(buf) && buf.length > 200) return buf;
    } catch (e) {
      lastErr = e.message;
    }
  }
  throw new Error(`Gagal render gambar QR (${lastErr})`);
}

async function createQrisInvoice(payCfg, { orderId, amount, productDetails }) {
  const gw = (payCfg.activeGateway || 'pakasir').toLowerCase();

  if (gw === 'static') {
    const rawQris = String(payCfg.staticQris || '').trim();
    if (!rawQris || !rawQris.startsWith('000201')) {
      throw new Error('String QRIS statis belum diset. Ketik: .createvps pay static 000201...');
    }
    return {
      gateway: 'static',
      orderId,
      amount: Number(amount),
      totalPayment: Number(amount),
      qrisString: makeDynamicQris(rawQris, amount),
      paymentUrl: '',
      expiredAt: '15 menit'
    };
  }

  if (gw === 'pakasir') {
    const { project, apiKey } = payCfg.pakasir || {};
    if (!project || !apiKey || project.includes('<') || apiKey.includes('<')) {
      throw new Error(
        'Kredensial Pakasir asli belum diisi.\n' +
        '• Ketik: .createvps pay pakasir <slug_asli> <apikey_asli>\n' +
        '• Atau pakai QRIS biasa: .createvps pay static <string_qris>'
      );
    }
    let json = null;
    let lastPkErr = '';
    for (const pkBase of ['https://app.pakasir.com', 'https://pakasir.com']) {
      try {
        json = await termuxCurlJson(`${pkBase}/api/transactioncreate/qris`, {
          method: 'POST',
          jsonBody: {
            project,
            order_id: orderId,
            amount: Number(amount),
            api_key: apiKey
          }
        });
        if (json) break;
      } catch (e) {
        lastPkErr = e.message;
      }
    }
    if (!json) throw new Error(lastPkErr || 'Tidak dapat terhubung ke server Pakasir');
    if (!json?.payment?.payment_number) {
      throw new Error(`Pakasir menolak permintaan: ${json?.message || JSON.stringify(json)}`);
    }
    return {
      gateway: 'pakasir',
      orderId,
      amount: Number(amount),
      totalPayment: Number(json.payment.total_payment || amount),
      qrisString: json.payment.payment_number,
      paymentUrl: '',
      expiredAt: json.payment.expired_at || '15 menit'
    };
  }

  if (gw === 'duitku') {
    const { merchantCode, apiKey, sandbox } = payCfg.duitku || {};
    if (!merchantCode || !apiKey || merchantCode.includes('<') || apiKey.includes('<')) {
      throw new Error('Kredensial Duitku asli belum diisi. Ketik: .createvps pay duitku <MERCHANT_CODE_ASLI> <API_KEY_ASLI>');
    }
    const baseUrl = sandbox
      ? 'https://sandbox.duitku.com/webapi/api/merchant/v2/inquiry'
      : 'https://passport.duitku.com/webapi/api/merchant/v2/inquiry';

    const signature = crypto
      .createHash('md5')
      .update(`${merchantCode}${orderId}${amount}${apiKey}`)
      .digest('hex');

    const json = await termuxCurlJson(baseUrl, {
      method: 'POST',
      jsonBody: {
        merchantCode,
        paymentAmount: Number(amount),
        paymentMethod: 'SP',
        merchantOrderId: orderId,
        productDetails,
        email: 'order@xenius-vps.local',
        callbackUrl: 'https://xenius.local/callback',
        returnUrl: 'https://xenius.local/return',
        signature,
        expiryPeriod: 15
      }
    });
    if (!json?.qrString) {
      throw new Error(`Duitku menolak permintaan: ${json?.statusMessage || JSON.stringify(json)}`);
    }
    return {
      gateway: 'duitku',
      orderId,
      amount: Number(amount),
      totalPayment: Number(amount),
      qrisString: json.qrString,
      paymentUrl: json.paymentUrl || '',
      expiredAt: '15 menit'
    };
  }

  throw new Error(`Gateway "${gw}" tidak dikenali.`);
}

async function checkQrisPaid(payCfg, order) {
  const gw = (order.gateway || payCfg.activeGateway || 'pakasir').toLowerCase();
  if (gw === 'static') return false;

  if (gw === 'pakasir') {
    const { project, apiKey } = payCfg.pakasir || {};
    if (!project || !apiKey) return false;
    const url = `https://app.pakasir.com/api/transactiondetail?project=${encodeURIComponent(project)}&amount=${encodeURIComponent(order.amount)}&order_id=${encodeURIComponent(order.orderId)}&api_key=${encodeURIComponent(apiKey)}`;
    const json = await termuxCurlJson(url, { timeoutSec: 12 });
    return json?.transaction?.status === 'completed';
  }

  if (gw === 'duitku') {
    const { merchantCode, apiKey, sandbox } = payCfg.duitku || {};
    if (!merchantCode || !apiKey) return false;
    const baseUrl = sandbox
      ? 'https://sandbox.duitku.com/webapi/api/merchant/transactionStatus'
      : 'https://passport.duitku.com/webapi/api/merchant/transactionStatus';
    const signature = crypto
      .createHash('md5')
      .update(`${merchantCode}${order.orderId}${apiKey}`)
      .digest('hex');
    const json = await termuxCurlJson(baseUrl, {
      method: 'POST',
      jsonBody: {
        merchantCode,
        merchantOrderId: order.orderId,
        signature
      },
      timeoutSec: 12
    });
    return json?.statusCode === '00';
  }

  return false;
}

async function fulfillPaidVpsOrder(order, notifyFn) {
  const latestCfg = loadConfig();
  latestCfg.pendingOrders = latestCfg.pendingOrders.filter(o => o.orderId !== order.orderId);
  saveConfig(latestCfg);

  const prov = order.provider || latestCfg.activeProvider || 'bitlaunch';
  const token = latestCfg.tokens?.[prov] || '';
  const provLabel = CLOUD_PROFILES[prov]?.label || prov;

  if (!token) {
    await notifyFn(
      '✅ *PEMBAYARAN QRIS LUNAS!*\n\n' +
      `• *Order ID:* \`${order.orderId}\`\n` +
      `• *Paket:* VPS ${order.sizeKey.toUpperCase()} (${order.osKey || 'ubuntu22'})\n` +
      `• *Hostname:* \`${order.hostname}\`\n` +
      `• *Nominal:* Rp ${Number(order.totalPayment || order.amount).toLocaleString('id-ID')}\n\n` +
      '📌 *Langkah Selanjutnya:*\n' +
      '• Jika memakai provider lokal (Dahono Router / AwanVPS / Helipod), aktifkan VPS lalu tempel detailnya dengan `.createvps connect IP:PORT root PASSWORD`.\n' +
      '• Jika ingin auto-create Cloud API di pesanan berikutnya, isi token lewat `.createvps token <bitlaunch|do|vultr|linode> <API_TOKEN>`.'
    );
    return;
  }

  await notifyFn(
    '✅ *PEMBAYARAN QRIS DITERIMA!*\n' +
    `• *Order ID:* \`${order.orderId}\`\n` +
    `• *Nominal:* Rp ${Number(order.totalPayment || order.amount).toLocaleString('id-ID')}\n\n` +
    `⏳ Bot sedang mengeksekusi VPS *${order.sizeKey.toUpperCase()}* di *${provLabel}* (\`${order.hostname}\`) secara otomatis...`
  );

  try {
    const rootPass = generatePassword(14);
    const created = await provisionCloudVps({
      provider: prov,
      token,
      hostname: order.hostname,
      sizeKey: order.sizeKey,
      osKey: order.osKey || 'ubuntu22',
      regionKey: order.regionKey || '',
      rootPass
    });

    const finalPass = created.password || rootPass;
    const freshCfg = loadConfig();
    if (created.ipv4) {
      freshCfg.savedServers.push({
        name: order.hostname,
        host: created.ipv4,
        port: 22,
        user: 'root',
        password: finalPass,
        provider: provLabel,
        addedAt: new Date().toISOString()
      });
      saveConfig(freshCfg);
    }

    const ipText = created.ipv4 || 'Masih provisioning (cek .createvps list)';
    const sshCmd = created.ipv4 ? `ssh root@${created.ipv4}` : 'ssh root@<cek-.createvps-list>';
    const oneLiner = buildInstallOneLiner();

    await notifyFn(
      '🎉 *VPS PESANANMU SUDAH AKTIF & SIAP JALAN!*\n\n' +
      `• *Order ID:* \`${order.orderId}\`\n` +
      `• *Provider:* ${provLabel}\n` +
      `• *Nama:* \`${order.hostname}\`\n` +
      `• *IPv4 Asli:* \`${ipText}\`\n` +
      `• *Port SSH:* \`22\`\n` +
      `• *Username:* \`root\`\n` +
      `• *Password:* \`${finalPass}\`\n\n` +
      `1️⃣ *Login SSH dari Termux:*\n\`${sshCmd}\`\n\n` +
      `2️⃣ *Install Bot 1 Baris di VPS:*\n\`${oneLiner}\`\n\n` +
      '3️⃣ *Jalankan Bot 24 Jam:*\n`cd ~/xenius-bot && pm2 start index.js --name xenius && pm2 save && pm2 startup`'
    );
  } catch (err) {
    await notifyFn(`❌ Pembayaran lunas, tetapi provisioning *${provLabel}* gagal: ${err.message}`);
  }
}

function startOrderPoller(order, notifyFn) {
  if (order.gateway === 'static') return;
  if (activePollers.has(order.orderId)) {
    clearInterval(activePollers.get(order.orderId));
  }

  let attempts = 0;
  const maxAttempts = 180;

  const timer = setInterval(async () => {
    attempts++;
    try {
      const latestCfg = loadConfig();
      const stillPending = latestCfg.pendingOrders.find(o => o.orderId === order.orderId);
      if (!stillPending) {
        clearInterval(timer);
        activePollers.delete(order.orderId);
        return;
      }

      if (attempts > maxAttempts) {
        clearInterval(timer);
        activePollers.delete(order.orderId);
        latestCfg.pendingOrders = latestCfg.pendingOrders.filter(o => o.orderId !== order.orderId);
        saveConfig(latestCfg);
        await notifyFn(`⌛ *Tagihan QRIS Kedaluwarsa*\nOrder \`${order.orderId}\` melewati batas waktu 15 menit.`);
        return;
      }

      const paid = await checkQrisPaid(latestCfg.payment, order);
      if (!paid) return;

      clearInterval(timer);
      activePollers.delete(order.orderId);
      await fulfillPaidVpsOrder(order, notifyFn);
    } catch (_) {
      if (attempts >= maxAttempts) {
        clearInterval(timer);
        activePollers.delete(order.orderId);
      }
    }
  }, 5000);

  activePollers.set(order.orderId, timer);
}

module.exports = {
  name: 'createvps',
  alias: ['cvps', 'vps', 'buatvps'],
  category: 'owner',
  desc: 'Kelola VPS, auto-sync IP asli Cloud API, dan parser detail VPS dari billing/email',
  async execute(...callArgs) {
    const { sock, m, ctx, jid, replyFn, cleanQuery } = resolveInvocation(callArgs);

    const sendText = async (text) => {
      if (replyFn) return replyFn(text);
      if (sock && typeof sock.sendMessage === 'function' && jid) {
        return sock.sendMessage(jid, { text }, m?.key ? { quoted: m } : {});
      }
    };

    const sendImage = async (imgBuffer, caption) => {
      if (sock && typeof sock.sendMessage === 'function' && jid) {
        try {
          return await sock.sendMessage(jid, { image: imgBuffer, caption }, m?.key ? { quoted: m } : {});
        } catch (_) {}
      }
      try {
        const res = await fetch('http://127.0.0.1:8766/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sendImage',
            jid,
            imageBase64: imgBuffer.toString('base64'),
            caption
          })
        });
        if (res.ok) return;
      } catch (_) {}
      return sendText(caption);
    };

    if (!checkOwner(m, ctx)) {
      return sendText('⛔ Perintah *.createvps* hanya untuk Owner (ARYA FIRMANSYAH).');
    }

    const cfg = loadConfig();
    const senderNum = String(ctx.sender || m?.key?.participant || m?.key?.remoteJid || '').replace(/[^0-9]/g, '');
    if (senderNum && !cfg.ownerNumbers.includes(senderNum)) {
      cfg.ownerNumbers.push(senderNum);
      saveConfig(cfg);
    }

    if (!cleanQuery) {
      const serverPreview = cfg.savedServers.length
        ? cfg.savedServers.map(s => `• *${s.name}*: \`${s.host}:${s.port}\``).join('\n')
        : '_Belum ada IP VPS yang disambungkan._';

      return sendText(
        '🖥️ *XENIUS VPS MANAGER — IP ASLI & DEPLOY*\n\n' +
        `*Server Terdaftar (${cfg.savedServers.length}):*\n${serverPreview}\n\n` +
        '*1️⃣ Sambungkan VPS yang Sudah Dibeli (Auto-Baca IP):*\n' +
        'Cukup ketik `.createvps connect` lalu tempel IP/Port/Password atau isi email aktivasi dari Dahono Router / Helipod / AwanVPS:\n' +
        'Contoh: `.createvps connect 103.xx.xx.xx:20422 root PasswordKamu`\n\n' +
        '*2️⃣ Beli VPS Otomatis via QRIS (Pakasir / Duitku):*\n' +
        '• `.createvps pay pakasir <PROJECT_SLUG> <API_KEY>`\n' +
        '• `.createvps pay duitku <MERCHANT_CODE> <API_KEY>`\n' +
        '• `.createvps buy <1gb|2gb|4gb>` — Kirim QRIS & auto-deploy saat lunas\n' +
        '• `.createvps order` — Cek/lanjutkan tagihan QRIS tertunda\n\n' +
        '*3️⃣ Tarik IP Otomatis via API Cloud:*\n' +
        '• `.createvps token <bitlaunch|do|vultr|linode> <API_TOKEN>`\n' +
        '• `.createvps cloud <1gb|2gb> | <ubuntu22> | <region> | <nama>`\n\n' +
        '*3️⃣ Cek IP, Status & Setup Bot:*\n' +
        '• `.createvps list` — Tampilkan semua IPv4 asli & cek online/offline\n' +
        '• `.createvps setup` — Perintah SSH pakai IP asli + auto-install bot\n' +
        '• `.createvps myip` — Cek IP publik mesin tempat bot berjalan saat ini\n' +
        '• `.createvps katalog` — Daftar paket 10rb–20rb/bln\n' +
        '• `.createvps del <nama>` — Hapus server dari daftar'
      );
    }

    const tokens = cleanQuery.split(/\s+/);
    const sub = tokens[0].toLowerCase();

    // Cek IP publik mesin saat ini
    if (['myip', 'ip', 'cekip'].includes(sub)) {
      try {
        const [v4Res, v6Res] = await Promise.allSettled([
          fetch('https://api4.ipify.org?format=json', { signal: AbortSignal.timeout(7000) }).then(r => r.json()),
          fetch('https://api64.ipify.org?format=json', { signal: AbortSignal.timeout(7000) }).then(r => r.json())
        ]);
        const ipv4 = v4Res.status === 'fulfilled' ? v4Res.value.ip : 'Tidak terdeteksi';
        const ipv6 = v6Res.status === 'fulfilled' ? v6Res.value.ip : '-';
        return sendText(
          '🌐 *IP PUBLIK MESIN BOT SAAT INI*\n\n' +
          `• *IPv4:* \`${ipv4}\`\n` +
          `• *IPv6:* \`${ipv6}\``
        );
      } catch (err) {
        return sendText(`❌ Gagal mengecek IP publik: ${err.message}`);
      }
    }

    // Katalog paket 10rb-20rb
    if (['katalog', 'catalog', 'paket', '10k', '20k'].includes(sub)) {
      const entries = Object.entries(VPS_CATALOG).filter(([, item]) => {
        if (sub === '10k') return item.tier === '10k';
        if (sub === '20k') return item.tier === '20k';
        return true;
      });
      const listTxt = entries.map(([code, p]) =>
        `• *${p.provider}* (\`${code}\`)\n  Harga: ${p.price} | Spec: ${p.spec}\n  Jaringan: ${p.network} (${p.location})`
      ).join('\n\n');
      return sendText(`🖥️ *KATALOG VPS MURAH*\n\n${listTxt}`);
    }

    // Connect / Auto-parse IP asli dari pesan aktivasi atau input manual
    if (['connect', 'add', 'tambah', 'hubungkan', 'simpan'].includes(sub) || parseVpsInput(cleanQuery).host) {
      const payloadText = ['connect', 'add', 'tambah', 'hubungkan', 'simpan'].includes(sub)
        ? cleanQuery.slice(tokens[0].length).trim()
        : cleanQuery;

      const parsed = parseVpsInput(payloadText);

      if (!parsed.host || parsed.host === '103.150.10.25') {
        return sendText(
          '⚠️ *IPv4 asli belum terbaca.*\n\n' +
          'Buka email aktivasi atau halaman **Client Area / Services** di website penyedia VPS kamu, lalu salin dan kirim dengan format:\n' +
          '`.createvps connect IP_ASLI:PORT_SSH root PASSWORD_ASLI`\n\n' +
          'Atau tempel langsung seluruh isi email/detail VPS setelah `.createvps connect`, bot akan otomatis mengekstrak IP dan port-nya.'
        );
      }

      const probe = await checkPortOnline(parsed.host, parsed.port, 4000);
      const existingIdx = cfg.savedServers.findIndex(
        s => s.host === parsed.host && Number(s.port) === Number(parsed.port)
      );

      const record = {
        name: parsed.name || `vps-${parsed.host.split('.').pop()}`,
        host: parsed.host,
        port: parsed.port,
        user: parsed.user || 'root',
        password: parsed.password || '(tersimpan di billing)',
        addedAt: new Date().toISOString()
      };

      if (existingIdx >= 0) {
        cfg.savedServers[existingIdx] = record;
      } else {
        cfg.savedServers.push(record);
      }
      saveConfig(cfg);

      const sshCmd = record.port === 22
        ? `ssh ${record.user}@${record.host}`
        : `ssh -p ${record.port} ${record.user}@${record.host}`;

      const statusLine = probe.online
        ? `🟢 *ONLINE* (Port ${record.port} aktif • ${probe.ms} ms)`
        : `🟡 *TERSIMPAN* (Port ${record.port} belum merespons — cek firewall/port NAT)`;

      return sendText(
        '✅ *IP ASLI VPS BERHASIL TERHUBUNG!*\n\n' +
        `• *Nama:* \`${record.name}\`\n` +
        `• *IPv4 Asli:* \`${record.host}\`\n` +
        `• *Port SSH:* \`${record.port}\`\n` +
        `• *Username:* \`${record.user}\`\n` +
        `• *Password:* \`${record.password}\`\n` +
        `• *Status:* ${statusLine}\n\n` +
        `🔑 *Perintah Login Termux:*\n\`${sshCmd}\`\n\n` +
        'Ketik `.createvps setup` untuk mengambil perintah auto-install `xenius-bot`.'
      );
    }

    // Konfigurasi Payment Gateway QRIS (Pakasir / Duitku / Static QRIS)
    if (['setqris', 'set-qris', 'qrisset'].includes(sub)) {
      return require('./setqris.js').execute(...callArgs);
    }
    if (['pay', 'gateway', 'qris', 'setpay'].includes(sub)) {
      const gw = (tokens[1] || '').toLowerCase();
      if (gw === 'pakasir') {
        const project = (tokens[2] || '').trim();
        const apiKey = (tokens[3] || '').trim();
        if (!project || !apiKey || project.includes('<') || apiKey.includes('<')) {
          return sendText(
            '⚠️ Masukkan *Project Slug* dan *API Key* asli dari akun Pakasir (jangan pakai tanda `< >`).\n' +
            'Contoh: `.createvps pay pakasir xenius-store pk_live_123456789`'
          );
        }
        cfg.payment.activeGateway = 'pakasir';
        cfg.payment.pakasir = { project, apiKey };
        saveConfig(cfg);
        return sendText(
          '✅ *Payment Gateway PAKASIR Aktif!*\n' +
          `• *Project:* \`${project}\`\n` +
          '• Ketik `.createvps buy 1gb` untuk langsung memunculkan QRIS.'
        );
      }

      if (gw === 'duitku') {
        const merchantCode = (tokens[2] || '').trim();
        const apiKey = (tokens[3] || '').trim();
        const isSandbox = (tokens[4] || '').toLowerCase() === 'sandbox';
        if (!merchantCode || !apiKey || merchantCode.includes('<') || apiKey.includes('<')) {
          return sendText(
            '⚠️ Masukkan *Merchant Code* dan *API Key* asli dari Duitku.\n' +
            'Contoh: `.createvps pay duitku D12345 9f8e7d6c5b4a3210`'
          );
        }
        cfg.payment.activeGateway = 'duitku';
        cfg.payment.duitku = { merchantCode, apiKey, sandbox: isSandbox };
        saveConfig(cfg);
        return sendText(
          `✅ *Payment Gateway DUITKU (${isSandbox ? 'Sandbox' : 'Production'}) Aktif!*\n` +
          `• *Merchant Code:* \`${merchantCode}\`\n` +
          '• Ketik `.createvps buy 1gb` untuk langsung memunculkan QRIS.'
        );
      }

      if (gw === 'static' || gw === 'statis') {
        const rawQris = cleanQuery.slice(cleanQuery.toLowerCase().indexOf(gw) + gw.length).trim();
        if (!rawQris.startsWith('000201')) {
          return sendText('⚠️ Tempel string QRIS statis yang diawali `000201...` setelah `.createvps pay static`.');
        }
        cfg.payment.activeGateway = 'static';
        cfg.payment.staticQris = rawQris;
        saveConfig(cfg);
        return sendText(
          '✅ *Mode QRIS Statis-Dinamis Aktif!*\n' +
          'Bot akan otomatis menyisipkan nominal harga VPS ke QRIS kamu.\n' +
          '• Ketik `.createvps buy 1gb` untuk memunculkan QRIS.'
        );
      }

      const activeGw = cfg.payment.activeGateway || 'pakasir';
      const p = cfg.payment.prices || {};
      return sendText(
        '💳 *PENGATURAN PEMBAYARAN QRIS*\n\n' +
        `• *Gateway Aktif:* \`${activeGw.toUpperCase()}\`\n` +
        `• *Harga Paket:* 1GB = Rp ${(p['1gb'] || 55000).toLocaleString('id-ID')} | 2GB = Rp ${(p['2gb'] || 95000).toLocaleString('id-ID')} | 4GB = Rp ${(p['4gb'] || 175000).toLocaleString('id-ID')}\n\n` +
        '*Pilih Salah Satu Cara Aktivasi:*\n' +
        '1. `.createvps pay pakasir <slug_asli> <apikey_asli>`\n' +
        '2. `.createvps pay duitku <merchant_code> <apikey_asli>`\n' +
        '3. `.createvps pay static <string_qris_000201...>`\n' +
        '4. `.createvps harga <1gb|2gb|4gb> <NOMINAL>`'
      );
    }

    // Ubah nominal harga paket QRIS
    if (['harga', 'price', 'setprice'].includes(sub)) {
      const sizeKey = (tokens[1] || '').toLowerCase();
      const nominal = Number(String(tokens[2] || '').replace(/[^0-9]/g, ''));
      if (!['1gb', '2gb', '4gb'].includes(sizeKey) || nominal < 1000) {
        return sendText('⚠️ Format: `.createvps harga <1gb|2gb|4gb> <NOMINAL>`\nContoh: `.createvps harga 1gb 50000`');
      }
      cfg.payment.prices[sizeKey] = nominal;
      saveConfig(cfg);
      return sendText(`✅ Harga paket *${sizeKey.toUpperCase()}* diperbarui menjadi *Rp ${nominal.toLocaleString('id-ID')}*.`);
    }

    // Beli VPS -> Langsung Kirim QRIS (Auto-Deploy jika Cloud API diisi, Manual/Reseller jika kosong)
    if (['buy', 'beli', 'ordervps'].includes(sub)) {
      const prov = cfg.activeProvider || 'bitlaunch';
      const hasCloudToken = Boolean(cfg.tokens?.[prov]);
      const provLabel = hasCloudToken ? CLOUD_PROFILES[prov].label : 'Manual / Custom VPS';

      const rest = cleanQuery.slice(tokens[0].length).trim();
      const parts = rest.split('|').map(s => s.trim());
      const sizeKey = ['1gb', '2gb', '4gb'].includes((parts[0] || '').toLowerCase())
        ? parts[0].toLowerCase()
        : '1gb';
      const osKey = (parts[1] || 'ubuntu22').toLowerCase().replace(/\s+/g, '');
      const regionKey = (parts[2] || '').toLowerCase().replace(/\s+/g, '');
      const hostname = (parts[3] || `xenius-${sizeKey}-${Math.floor(100 + Math.random() * 900)}`)
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-');

      const amount = Number(cfg.payment?.prices?.[sizeKey] || 55000);
      const orderId = `XVPS-${Date.now().toString().slice(-6)}${Math.floor(10 + Math.random() * 89)}`;
      const gwName = (cfg.payment?.activeGateway || 'pakasir').toUpperCase();

      await sendText(`⏳ Membuat tagihan QRIS *${gwName}* untuk VPS *${sizeKey.toUpperCase()}*...`);

      try {
        const invoice = await createQrisInvoice(cfg.payment, {
          orderId,
          amount,
          productDetails: `VPS ${sizeKey.toUpperCase()} (${provLabel})`
        });

        const qrBuffer = await renderQrisBuffer(invoice.qrisString);
        const orderRecord = {
          orderId,
          gateway: invoice.gateway,
          amount: invoice.amount,
          totalPayment: invoice.totalPayment,
          provider: prov,
          sizeKey,
          osKey,
          regionKey,
          hostname,
          createdAt: new Date().toISOString()
        };

        cfg.pendingOrders.push(orderRecord);
        saveConfig(cfg);

        const statusNote = invoice.gateway === 'static'
          ? `💡 _Setelah transfer, konfirmasi lunas dengan_ \`.createvps acc ${orderId}\``
          : (hasCloudToken
              ? '⚡ _Auto-cek aktif tiap 5 detik. Begitu lunas, VPS langsung dibuat otomatis!_'
              : '⚡ _Auto-cek aktif tiap 5 detik. Begitu lunas, bot mengirim notifikasi aktivasi!_');

        const caption =
          '🧾 *TAGIHAN QRIS PEMBELIAN VPS*\n\n' +
          `• *Order ID:* \`${orderId}\`\n` +
          `• *Gateway:* ${gwName}\n` +
          `• *Paket VPS:* ${sizeKey.toUpperCase()} (${provLabel})\n` +
          `• *Hostname:* \`${hostname}\`\n` +
          `• *Total Bayar:* *Rp ${Number(invoice.totalPayment).toLocaleString('id-ID')}*\n` +
          `• *Batas Waktu:* ${invoice.expiredAt}\n\n` +
          '📲 *Scan QRIS di atas via DANA / GoPay / OVO / ShopeePay / Mobile Banking.*\n' +
          statusNote +
          (invoice.paymentUrl ? `\n\n🔗 *Link Alternatif:* ${invoice.paymentUrl}` : '');

        await sendImage(qrBuffer, caption);
        startOrderPoller(orderRecord, sendText);
        return;
      } catch (err) {
        return sendText(`❌ Gagal membuat tagihan QRIS:\n${err.message}`);
      }
    }

    // Konfirmasi manual pembayaran lunas (.createvps acc <ORDER_ID>)
    if (['acc', 'confirm', 'lunas', 'paid'].includes(sub)) {
      const targetId = (tokens[1] || '').trim().toUpperCase();
      const order = targetId
        ? cfg.pendingOrders.find(o => o.orderId.toUpperCase() === targetId)
        : cfg.pendingOrders[cfg.pendingOrders.length - 1];
      if (!order) {
        return sendText('⚠️ Order ID tidak ditemukan di daftar tagihan tertunda. Cek dengan `.createvps order`.');
      }
      if (activePollers.has(order.orderId)) {
        clearInterval(activePollers.get(order.orderId));
        activePollers.delete(order.orderId);
      }
      await fulfillPaidVpsOrder(order, sendText);
      return;
    }

    // Cek status pesanan tertunda & aktifkan ulang poller
    if (['order', 'orders', 'invoice', 'cekorder'].includes(sub)) {
      if (!cfg.pendingOrders.length) {
        return sendText('📭 Tidak ada tagihan QRIS VPS yang sedang menunggu pembayaran.');
      }
      for (const ord of cfg.pendingOrders) {
        if (!activePollers.has(ord.orderId)) {
          startOrderPoller(ord, sendText);
        }
      }
      const list = cfg.pendingOrders.map(o =>
        `• \`${o.orderId}\` — *${o.sizeKey.toUpperCase()}* (Rp ${Number(o.totalPayment || o.amount).toLocaleString('id-ID')}) via ${String(o.gateway).toUpperCase()}`
      ).join('\n');
      return sendText(
        `🕒 *PESANAN QRIS AKTIF (${cfg.pendingOrders.length}):*\n\n${list}\n\n` +
        '• Konfirmasi manual: `.createvps acc <ORDER_ID>`\n' +
        '• Batalkan semua: `.createvps cancel`'
      );
    }

    if (['cancel', 'batal'].includes(sub)) {
      for (const ord of cfg.pendingOrders) {
        if (activePollers.has(ord.orderId)) {
          clearInterval(activePollers.get(ord.orderId));
          activePollers.delete(ord.orderId);
        }
      }
      cfg.pendingOrders = [];
      saveConfig(cfg);
      return sendText('🗑️ Semua tagihan QRIS tertunda telah dibatalkan.');
    }

    // Set Token Cloud API & langsung tarik semua IP asli dari akun
    if (sub === 'token' || sub === 'settoken') {
      const rawProv = (tokens[1] || '').toLowerCase();
      const provMap = {
        do: 'do',
        digitalocean: 'do',
        bitlaunch: 'bitlaunch',
        bl: 'bitlaunch',
        vultr: 'vultr',
        linode: 'linode'
      };
      const prov = provMap[rawProv];
      const apiKey = tokens.slice(2).join('').trim();

      if (!prov || !apiKey) {
        return sendText(
          '⚠️ Format salah.\nGunakan: `.createvps token <bitlaunch|do|vultr|linode> <API_TOKEN>`'
        );
      }

      cfg.activeProvider = prov;
      cfg.tokens[prov] = apiKey;

      try {
        const fetched = await fetchCloudServers(prov, apiKey);
        for (const srv of fetched) {
          const idx = cfg.savedServers.findIndex(s => s.host === srv.host);
          if (idx >= 0) cfg.savedServers[idx] = { ...cfg.savedServers[idx], ...srv };
          else cfg.savedServers.push(srv);
        }
        saveConfig(cfg);

        if (fetched.length) {
          const ipLines = fetched.map(s => `• *${s.name}*: \`${s.host}\` (${s.status})`).join('\n');
          return sendText(
            `✅ Token *${CLOUD_PROFILES[prov].label}* tersimpan & menemukan *${fetched.length} VPS aktif*:\n\n${ipLines}\n\n` +
            'Ketik `.createvps setup` untuk perintah login SSH & instalasi bot.'
          );
        }
        saveConfig(cfg);
        return sendText(
          `✅ Token *${CLOUD_PROFILES[prov].label}* tersimpan (belum ada server aktif di akun ini).\n` +
          'Buat VPS baru dengan: `.createvps cloud 1gb | ubuntu22`'
        );
      } catch (err) {
        saveConfig(cfg);
        return sendText(`⚠️ Token tersimpan, namun gagal menarik daftar server: ${err.message}`);
      }
    }

    // Cloud API Provisioning langsung
    if (sub === 'cloud' || sub === 'api' || sub === 'create') {
      const prov = cfg.activeProvider || 'bitlaunch';
      const token = cfg.tokens?.[prov] || '';
      if (!token) {
        return sendText(
          '⚠️ Token Cloud API belum diset.\n' +
          'Set token dulu dengan `.createvps token <bitlaunch|do|vultr|linode> <API_TOKEN>`, atau sambungkan VPS yang sudah dibeli lewat `.createvps connect <IP:PORT>`.'
        );
      }

      const rest = cleanQuery.slice(tokens[0].length).trim();
      const parts = rest.split('|').map(s => s.trim());
      const sizeKey = (parts[0] || '1gb').toLowerCase().replace(/\s+/g, '');
      const osKey = (parts[1] || 'ubuntu22').toLowerCase().replace(/\s+/g, '');
      const regionKey = (parts[2] || '').toLowerCase().replace(/\s+/g, '');
      const hostname = (parts[3] || `xenius-${sizeKey}-${Math.floor(100 + Math.random() * 900)}`)
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-');

      const rootPass = generatePassword(14);
      await sendText(`⏳ Sedang membuat VPS di *${CLOUD_PROFILES[prov].label}* (\`${hostname}\`)...`);

      try {
        const res = await provisionCloudVps({
          provider: prov,
          token,
          hostname,
          sizeKey,
          osKey,
          regionKey,
          rootPass
        });

        const finalPass = res.password || rootPass;
        if (res.ipv4) {
          cfg.savedServers.push({
            name: hostname,
            host: res.ipv4,
            port: 22,
            user: 'root',
            password: finalPass,
            provider: CLOUD_PROFILES[prov].label,
            addedAt: new Date().toISOString()
          });
          saveConfig(cfg);
        }

        return sendText(
          '✅ *VPS CLOUD AKTIF!*\n\n' +
          `• *Provider:* ${CLOUD_PROFILES[prov].label}\n` +
          `• *ID:* \`${res.id}\`\n` +
          `• *IPv4 Asli:* \`${res.ipv4 || 'Masih provisioning, cek .createvps list'}\`\n` +
          `• *User:* \`root\`\n` +
          `• *Password:* \`${finalPass}\`\n\n` +
          `🔑 *Login Termux:*\n\`ssh root@${res.ipv4 || '<cek-.createvps-list>'}\``
        );
      } catch (err) {
        return sendText(`❌ Gagal membuat VPS: ${err.message}`);
      }
    }

    // List semua VPS + refresh otomatis dari Cloud API jika ada
    if (['list', 'ls', 'status', 'cek'].includes(sub)) {
      for (const [prov, tok] of Object.entries(cfg.tokens || {})) {
        if (!tok) continue;
        try {
          const synced = await fetchCloudServers(prov, tok);
          for (const srv of synced) {
            const idx = cfg.savedServers.findIndex(s => s.host === srv.host);
            if (idx >= 0) cfg.savedServers[idx] = { ...cfg.savedServers[idx], ...srv };
            else cfg.savedServers.push(srv);
          }
        } catch (_) {}
      }
      saveConfig(cfg);

      if (!cfg.savedServers.length) {
        return sendText(
          '📭 Belum ada IP VPS yang tersimpan.\n\n' +
          '• Jika sudah beli VPS (Dahono Router / Helipod / AwanVPS), kirim:\n' +
          '  `.createvps connect IP_ASLI:PORT root PASSWORD_ASLI`\n' +
          '• Jika pakai BitLaunch / DigitalOcean / Vultr / Linode, kirim:\n' +
          '  `.createvps token <provider> <API_TOKEN>`'
        );
      }

      const checks = await Promise.all(
        cfg.savedServers.map(async (srv) => {
          const probe = await checkPortOnline(srv.host, srv.port, 3500);
          const st = probe.online ? `🟢 Online (${probe.ms}ms)` : '🔴 Port Tertutup/Timeout';
          const sshCmd = Number(srv.port) === 22
            ? `ssh ${srv.user}@${srv.host}`
            : `ssh -p ${srv.port} ${srv.user}@${srv.host}`;
          return (
            `• *${srv.name}* — ${st}\n` +
            `  IPv4: \`${srv.host}\` | Port: \`${srv.port}\`\n` +
            `  User: \`${srv.user}\` | Pass: \`${srv.password}\`\n` +
            `  SSH: \`${sshCmd}\``
          );
        })
      );

      return sendText(`🖥️ *DAFTAR IP ASLI VPS (${cfg.savedServers.length})*\n\n${checks.join('\n\n')}`);
    }

    // Setup script memakai IP asli pertama yang tersimpan
    if (['setup', 'deploy', 'install'].includes(sub)) {
      const targetName = (tokens[1] || '').toLowerCase();
      const srv = cfg.savedServers.find(s => s.name === targetName) || cfg.savedServers[0];

      if (!srv || !srv.host) {
        return sendText(
          '⚠️ *Belum ada IP VPS asli yang disambungkan.*\n\n' +
          'Sambungkan dulu IP VPS asli kamu agar perintah SSH dan auto-install memakai alamat servermu:\n' +
          '`.createvps connect IP_ASLI:PORT root PASSWORD_ASLI`'
        );
      }

      const sshCmd = Number(srv.port) === 22
        ? `ssh ${srv.user}@${srv.host}`
        : `ssh -p ${srv.port} ${srv.user}@${srv.host}`;

      const oneLiner = buildInstallOneLiner();
      return sendText(
        `🚀 *SETUP XENIUS BOT — ${srv.name} (${srv.host}:${srv.port})*\n\n` +
        `1️⃣ *Login ke VPS dari Termux:*\n\`${sshCmd}\`\n` +
        `_(Password: \`${srv.password}\`)_\n\n` +
        '2️⃣ *Setelah masuk ke VPS, tempel 1 baris perintah ini:*\n' +
        `\`${oneLiner}\`\n\n` +
        '3️⃣ *Jalankan Bot 24 Jam:*\n' +
        '`cd ~/xenius-bot && pm2 start index.js --name xenius && pm2 save && pm2 startup`'
      );
    }

    // Hapus server
    if (['del', 'delete', 'hapus', 'rm'].includes(sub)) {
      const target = (tokens[1] || '').toLowerCase();
      if (!target) return sendText('⚠️ Contoh: `.createvps del vps-25`');
      const before = cfg.savedServers.length;
      cfg.savedServers = cfg.savedServers.filter(s => s.name !== target && s.host !== target);
      saveConfig(cfg);
      if (cfg.savedServers.length < before) {
        return sendText(`🗑️ Server \`${target}\` berhasil dihapus.`);
      }
      return sendText(`⚠️ Server \`${target}\` tidak ditemukan.`);
    }

    return sendText(
      '⚠️ Perintah tidak dikenali. Ketik `.createvps` untuk panduan lengkap.'
    );
  }
};
