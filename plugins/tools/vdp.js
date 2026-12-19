'use strict';

const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const http = require('http');
const https = require('https');
const tls = require('tls');

const UA = 'XeniusBot-VDP-Helper/3.0 (RFC9116 passive auditor)';
const MAX_SEC_BYTES = 64 * 1024;
const MAX_REDIRECTS = 3;

const KNOWN_SEC_FIELDS = [
  'Contact',
  'Policy',
  'Acknowledgments',
  'Expires',
  'Preferred-Languages',
  'Canonical',
  'Encryption',
  'Hiring',
  'CSAF',
];

const CVSS_WEIGHTS = {
  AV: { N: 0.85, A: 0.62, L: 0.55, P: 0.2 },
  AC: { L: 0.77, H: 0.44 },
  PR_U: { N: 0.85, L: 0.62, H: 0.27 },
  PR_C: { N: 0.85, L: 0.68, H: 0.5 },
  UI: { N: 0.85, R: 0.62 },
  CIA: { H: 0.56, L: 0.22, N: 0 },
};

const CVSS_LABELS = {
  AV: { N: 'Network', A: 'Adjacent', L: 'Local', P: 'Physical' },
  AC: { L: 'Low', H: 'High' },
  PR: { N: 'None', L: 'Low', H: 'High' },
  UI: { N: 'None', R: 'Required' },
  S: { U: 'Unchanged', C: 'Changed' },
  C: { H: 'High', L: 'Low', N: 'None' },
  I: { H: 'High', L: 'Low', N: 'None' },
  A: { H: 'High', L: 'Low', N: 'None' },
};

const CVSS_PRESETS = {
  rce: { label: 'Remote Code Execution (tanpa auth)', vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H' },
  sqli: { label: 'SQL Injection (tanpa auth, baca/ubah DB)', vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' },
  authbypass: { label: 'Authentication Bypass (akses akun admin)', vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N' },
  ssrf: { label: 'SSRF (akses resource internal sensitif)', vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:L/A:N' },
  idor: { label: 'IDOR / BOLA (baca data user lain)', vector: 'CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N' },
  'xss-stored': { label: 'Stored XSS (konteks user lain)', vector: 'CVSS:3.1/AV:N/AC:L/PR:L/UI:R/S:C/C:L/I:L/A:N' },
  'xss-reflected': { label: 'Reflected XSS', vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N' },
  csrf: { label: 'CSRF (ubah state akun korban)', vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:H/A:N' },
  redirect: { label: 'Open Redirect', vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:N/A:N' },
  clickjacking: { label: 'Clickjacking (UI Redressing)', vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N' },
};

const CWE_DB = [
  { id: 'CWE-89', name: 'SQL Injection', owasp: 'A03:2021 Injection', keywords: ['sql', 'sqli', 'database injection', 'query injection'], fix: 'Gunakan parameterized query / prepared statement di seluruh akses DB dan hindari konkatenasi string input user.' },
  { id: 'CWE-79', name: 'Cross-site Scripting (XSS)', owasp: 'A03:2021 Injection', keywords: ['xss', 'script injection', 'cross-site scripting'], fix: 'Lakukan output encoding kontekstual, sanitasi HTML dengan allowlist, dan terapkan Content-Security-Policy (CSP) ketat.' },
  { id: 'CWE-639', name: 'Broken Object Level Authorization (IDOR)', owasp: 'A01:2021 Broken Access Control', keywords: ['idor', 'bola', 'akses objek', 'object level', 'akun lain', 'ownership'], fix: 'Validasi kepemilikan resource dan role pada sisi server di setiap endpoint menggunakan ID sesi terautentikasi.' },
  { id: 'CWE-352', name: 'Cross-Site Request Forgery (CSRF)', owasp: 'A01:2021 Broken Access Control', keywords: ['csrf', 'xsrf', 'request forgery'], fix: 'Gunakan anti-CSRF token per sesi/request, set cookie SameSite=Lax/Strict, dan validasi header Origin/Referer.' },
  { id: 'CWE-918', name: 'Server-Side Request Forgery (SSRF)', owasp: 'A10:2021 SSRF', keywords: ['ssrf', 'server-side request'], fix: 'Terapkan allowlist domain tujuan, blokir rentang IP privat/link-local/metadata cloud setelah resolusi DNS, dan matikan redirect bebas.' },
  { id: 'CWE-287', name: 'Improper Authentication', owasp: 'A07:2021 Identification & Auth Failures', keywords: ['auth', 'login', 'bypass', 'jwt', 'token', 'session', 'autentikasi'], fix: 'Verifikasi token/sesi di server pada setiap rute privat, rotasi session ID saat login, dan terapkan rate limiting.' },
  { id: 'CWE-22', name: 'Path Traversal', owasp: 'A01:2021 Broken Access Control', keywords: ['traversal', 'lfi', 'directory', '../', 'path'], fix: 'Normalisasi path, gunakan allowlist nama file/ID abstrak, dan pastikan path akhir berada di dalam direktori root yang diizinkan.' },
  { id: 'CWE-434', name: 'Unrestricted File Upload', owasp: 'A04:2021 Insecure Design', keywords: ['upload', 'file upload', 'unggah'], fix: 'Validasi ekstensi, magic bytes, batas ukuran, simpan di luar webroot dengan nama acak, dan nonaktifkan eksekusi skrip di folder upload.' },
  { id: 'CWE-601', name: 'Open Redirect', owasp: 'A01:2021 Broken Access Control', keywords: ['redirect', 'open redirect', 'pengalihan'], fix: 'Izinkan hanya path relatif internal atau daftar domain allowlist yang sudah diverifikasi sebelum mengalihkan pengguna.' },
  { id: 'CWE-942', name: 'Permissive CORS Policy', owasp: 'A05:2021 Security Misconfiguration', keywords: ['cors', 'cross-origin', 'access-control-allow-origin'], fix: 'Hindari memantulkan Origin sembarang dengan Access-Control-Allow-Credentials: true; gunakan allowlist origin eksplisit.' },
  { id: 'CWE-1021', name: 'Clickjacking / Improper Restriction of Rendered UI', owasp: 'A05:2021 Security Misconfiguration', keywords: ['clickjacking', 'iframe', 'frame', 'x-frame'], fix: 'Tambahkan Content-Security-Policy: frame-ancestors \'none\' (atau \'self\') dan header X-Frame-Options: DENY/SAMEORIGIN.' },
  { id: 'CWE-200', name: 'Exposure of Sensitive Information', owasp: 'A01:2021 / A05:2021', keywords: ['leak', 'exposure', 'bocor', 'info', 'sensitif', 'stack trace', 'debug', 'secret'], fix: 'Matikan debug/stack trace di produksi, pindahkan rahasia ke environment variable, dan batasi field API hanya yang diperlukan.' },
];

const SEVERITY_ORDER = { HIGH: 0, MEDIUM: 1, LOW: 2, INFO: 3 };

function buildHardeningSnippet(domain, stack = 'nginx') {
  const s = String(stack || 'nginx').toLowerCase();
  const baseCsp = "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; upgrade-insecure-requests;";
  const pp = 'camera=(), microphone=(), geolocation=(), payment=(), usb=()';

  if (s === 'apache') {
    return {
      stack: 'apache',
      fileName: `security-headers-${domain}.conf`,
      code: [
        `# Apache Hardening (${domain}) — uji CSP pakai Report-Only dulu`,
        'ServerTokens Prod',
        'ServerSignature Off',
        '<IfModule mod_headers.c>',
        '  Header always set Strict-Transport-Security "max-age=31536000; includeSubDomains"',
        `  Header always set Content-Security-Policy-Report-Only "${baseCsp}"`,
        '  Header always set X-Content-Type-Options "nosniff"',
        '  Header always set X-Frame-Options "SAMEORIGIN"',
        '  Header always set Referrer-Policy "strict-origin-when-cross-origin"',
        `  Header always set Permissions-Policy "${pp}"`,
        '  Header always set Cross-Origin-Opener-Policy "same-origin"',
        '  Header always set Cross-Origin-Resource-Policy "same-origin"',
        '  Header always set X-Permitted-Cross-Domain-Policies "none"',
        '  Header always unset X-Powered-By',
        '  Header edit Set-Cookie ^(.*)$ "$1; Secure; HttpOnly; SameSite=Lax"',
        '</IfModule>',
      ].join('\n'),
    };
  }

  if (s === 'caddy') {
    return {
      stack: 'caddy',
      fileName: `Caddyfile-security-${domain}.caddy`,
      code: [
        `# Caddy Hardening (${domain}) — uji CSP pakai Report-Only dulu`,
        `${domain} {`,
        '  header {',
        '    Strict-Transport-Security "max-age=31536000; includeSubDomains"',
        `    Content-Security-Policy-Report-Only "${baseCsp}"`,
        '    X-Content-Type-Options "nosniff"',
        '    X-Frame-Options "SAMEORIGIN"',
        '    Referrer-Policy "strict-origin-when-cross-origin"',
        `    Permissions-Policy "${pp}"`,
        '    Cross-Origin-Opener-Policy "same-origin"',
        '    Cross-Origin-Resource-Policy "same-origin"',
        '    X-Permitted-Cross-Domain-Policies "none"',
        '    -Server',
        '    -X-Powered-By',
        '  }',
        '}',
      ].join('\n'),
    };
  }

  if (s === 'express') {
    return {
      stack: 'express',
      fileName: `helmet-security-${domain}.js`,
      code: [
        `// Express + Helmet Hardening (${domain}) — npm install helmet`,
        "const helmet = require('helmet');",
        '',
        "app.disable('x-powered-by');",
        'app.use(helmet({',
        '  hsts: { maxAge: 31536000, includeSubDomains: true },',
        '  contentSecurityPolicy: {',
        '    reportOnly: true, // ubah false setelah teruji',
        '    directives: {',
        "      defaultSrc: [\"'self'\"],",
        "      baseUri: [\"'self'\"],",
        "      objectSrc: [\"'none'\"],",
        "      frameAncestors: [\"'self'\"],",
        '      upgradeInsecureRequests: [],',
        '    },',
        '  },',
        "  frameguard: { action: 'sameorigin' },",
        "  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },",
        "  crossOriginOpenerPolicy: { policy: 'same-origin' },",
        "  crossOriginResourcePolicy: { policy: 'same-origin' },",
        "  permittedCrossDomainPolicies: { permittedPolicies: 'none' },",
        '}));',
        'app.use((_req, res, next) => {',
        `  res.setHeader('Permissions-Policy', '${pp}');`,
        '  next();',
        '});',
        "// Session cookie: { httpOnly: true, secure: true, sameSite: 'lax' }",
      ].join('\n'),
    };
  }

  return {
    stack: 'nginx',
    fileName: `security-headers-${domain}.conf`,
    code: [
      `# Nginx Hardening (${domain}) — taruh di blok server { }`,
      'server_tokens off;',
      'add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;',
      `add_header Content-Security-Policy-Report-Only "${baseCsp}" always; # ubah ke Content-Security-Policy setelah lolos uji`,
      'add_header X-Content-Type-Options "nosniff" always;',
      'add_header X-Frame-Options "SAMEORIGIN" always;',
      'add_header Referrer-Policy "strict-origin-when-cross-origin" always;',
      `add_header Permissions-Policy "${pp}" always;`,
      'add_header Cross-Origin-Opener-Policy "same-origin" always;',
      'add_header Cross-Origin-Resource-Policy "same-origin" always;',
      'add_header X-Permitted-Cross-Domain-Policies "none" always;',
      'proxy_hide_header X-Powered-By;',
      'proxy_cookie_flags ~ secure httponly samesite=lax;',
    ].join('\n'),
  };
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
    async file(buf, fileName, mimetype, caption) {
      if (sock && chat) {
        return sock.sendMessage(chat, { document: buf, fileName, mimetype, caption }, quoted);
      }
      return null;
    },
  };
}

function withTimeout(promise, ms, label = 'timeout') {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label)), ms);
    }),
  ]);
}

function isPublicIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 192 && b === 168) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

function isPublicIpv6(ip) {
  const clean = ip.toLowerCase().split('%')[0];
  if (clean.startsWith('::ffff:')) {
    const tail = clean.slice(7);
    return net.isIPv4(tail) ? isPublicIpv4(tail) : false;
  }
  const parts = clean.split(':');
  const h1 = parseInt(parts[0] || '0', 16);
  const h2 = parseInt(parts[1] || '0', 16);
  if (Number.isNaN(h1) || h1 < 0x2000 || h1 > 0x3fff) return false;
  if (h1 === 0x2001 && h2 === 0x0db8) return false;
  return true;
}

function isPublicIp(ip) {
  const v = net.isIP(ip);
  if (v === 4) return isPublicIpv4(ip);
  if (v === 6) return isPublicIpv6(ip);
  return false;
}

function normalizeDomain(input) {
  let raw = String(input || '').trim().toLowerCase();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) {
    try {
      raw = new URL(raw).hostname;
    } catch {
      return '';
    }
  } else {
    raw = raw.split(/[/?#]/)[0].split(':')[0];
  }
  raw = raw.replace(/\.+$/, '');
  if (!raw || net.isIP(raw) !== 0) return '';
  if (raw === 'localhost' || /\.(local|internal|lan|home)$/i.test(raw)) return '';
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(raw)) return '';
  return raw;
}

async function resolvePublicHost(host) {
  const addrs = await withTimeout(dns.lookup(host, { all: true }), 5000, `Timeout DNS (${host})`);
  if (!addrs.length) throw new Error(`DNS kosong untuk ${host}`);
  for (const a of addrs) {
    if (!isPublicIp(a.address)) {
      throw new Error(`Ditolak: ${host} mengarah ke IP non-publik`);
    }
  }
  const v4 = addrs.find((a) => a.family === 4);
  return (v4 || addrs[0]).address;
}

function explainNetError(err) {
  const code = err?.code || '';
  if (code === 'ENOTFOUND') return 'Domain tidak ditemukan (DNS ENOTFOUND)';
  if (code === 'ECONNREFUSED') return 'Koneksi HTTPS port 443 ditolak';
  if (code === 'CERT_HAS_EXPIRED') return 'Sertifikat TLS sudah kedaluwarsa';
  if (code === 'ERR_TLS_CERT_ALTNAME_INVALID') return 'Hostname tidak cocok dengan sertifikat TLS';
  if (code === 'DEPTH_ZERO_SELF_SIGNED_CERT' || code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE') {
    return 'Sertifikat TLS tidak tepercaya / self-signed';
  }
  return err?.message || 'Error jaringan tidak diketahui';
}

function extractTlsInfo(socket) {
  if (!socket) return null;
  try {
    const protocol = typeof socket.getProtocol === 'function' ? socket.getProtocol() : '';
    const cipherObj = typeof socket.getCipher === 'function' ? socket.getCipher() : null;
    const cert = typeof socket.getPeerCertificate === 'function' ? socket.getPeerCertificate(false) : null;
    if (!cert || !Object.keys(cert).length) return { protocol, cipher: cipherObj?.name || '' };
    const validToTs = Date.parse(cert.valid_to || '');
    const daysLeft = Number.isNaN(validToTs) ? null : Math.floor((validToTs - Date.now()) / 86400000);
    return {
      protocol: protocol || '-',
      cipher: cipherObj?.name || '',
      issuer: cert.issuer?.O || cert.issuer?.CN || '-',
      subject: cert.subject?.CN || '-',
      validTo: cert.valid_to ? new Date(validToTs).toISOString().slice(0, 10) : '-',
      daysLeft,
    };
  } catch {
    return null;
  }
}

function httpsGetPinned(urlObj, ip, opts = {}) {
  const host = urlObj.hostname;
  const timeoutMs = opts.timeoutMs || 8000;
  const headerOnly = Boolean(opts.headerOnly);
  const maxBytes = opts.maxBytes || MAX_SEC_BYTES;

  return new Promise((resolve, reject) => {
    let done = false;
    const req = https.request(
      {
        host: ip,
        family: net.isIPv6(ip) ? 6 : 4,
        port: 443,
        path: urlObj.pathname + urlObj.search,
        method: 'GET',
        agent: false,
        servername: host,
        checkServerIdentity: (_h, cert) => tls.checkServerIdentity(host, cert),
        headers: {
          Host: host,
          'User-Agent': UA,
          Accept: opts.accept || 'text/plain,*/*;q=0.5',
          'Accept-Encoding': 'identity',
        },
      },
      (res) => {
        const tlsInfo = extractTlsInfo(res.socket);
        if (headerOnly) {
          done = true;
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body: '',
            url: urlObj.toString(),
            tls: tlsInfo,
          });
          res.destroy();
          return;
        }
        const chunks = [];
        let total = 0;
        res.on('data', (c) => {
          if (total + c.length > maxBytes) {
            chunks.push(c.subarray(0, Math.max(0, maxBytes - total)));
            done = true;
            resolve({
              status: res.statusCode || 0,
              headers: res.headers,
              body: Buffer.concat(chunks).toString('utf8'),
              url: urlObj.toString(),
              tls: tlsInfo,
              truncated: true,
            });
            res.destroy();
            return;
          }
          total += c.length;
          chunks.push(c);
        });
        res.on('end', () => {
          if (done) return;
          done = true;
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
            url: urlObj.toString(),
            tls: tlsInfo,
          });
        });
        res.on('error', (err) => {
          if (!done) { done = true; reject(err); }
        });
      }
    );
    req.setTimeout(timeoutMs, () => {
      if (!done) req.destroy(new Error(`Timeout ${timeoutMs}ms (${host})`));
    });
    req.on('error', (err) => {
      if (!done) { done = true; reject(err); }
    });
    req.end();
  });
}

async function fetchSafe(urlStr, opts = {}, redirects = 0) {
  const u = new URL(urlStr);
  if (u.protocol !== 'https:') throw new Error('Redirect non-HTTPS ditolak');
  if (u.port && u.port !== '443') throw new Error('Port non-443 ditolak');
  const host = normalizeDomain(u.hostname);
  if (!host) throw new Error('Domain redirect tidak valid');

  const ip = await resolvePublicHost(host);
  const res = await httpsGetPinned(u, ip, opts);
  if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location && redirects < MAX_REDIRECTS) {
    const nextUrl = new URL(res.headers.location, u.toString()).toString();
    return fetchSafe(nextUrl, opts, redirects + 1);
  }
  return { ...res, ip, redirects };
}

async function checkHttpRedirect(domain, ip) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (val) => { if (!done) { done = true; resolve(val); } };
    const req = http.request(
      {
        host: ip,
        family: net.isIPv6(ip) ? 6 : 4,
        port: 80,
        path: '/',
        method: 'GET',
        agent: false,
        headers: { Host: domain, 'User-Agent': UA, Connection: 'close' },
      },
      (res) => {
        const status = res.statusCode || 0;
        const loc = String(res.headers.location || '');
        const redirectsToHttps = [301, 302, 307, 308].includes(status) && /^https:\/\//i.test(loc);
        finish({ reachable: true, status, location: loc, redirectsToHttps });
        res.destroy();
      }
    );
    req.setTimeout(4000, () => {
      req.destroy();
      finish({ reachable: false, error: 'timeout port 80' });
    });
    req.on('error', (err) => finish({ reachable: false, error: err?.code || err?.message || 'gagal' }));
    req.end();
  });
}

const MULTI_PART_TLDS = new Set([
  'go.id', 'co.id', 'ac.id', 'or.id', 'net.id', 'web.id', 'sch.id', 'mil.id', 'my.id', 'biz.id', 'desa.id', 'ponpes.id',
  'co.uk', 'org.uk', 'gov.uk', 'ac.uk', 'com.au', 'net.au', 'org.au', 'gov.au',
  'co.jp', 'go.jp', 'ac.jp', 'com.sg', 'gov.sg', 'com.my', 'gov.my',
]);

function getApexDomain(domain) {
  const parts = String(domain || '').toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const last2 = parts.slice(-2).join('.');
  if (MULTI_PART_TLDS.has(last2)) return parts.slice(-3).join('.');
  return last2;
}

function isNoDnsRecord(err) {
  return ['ENODATA', 'ENOTFOUND', 'NXDOMAIN'].includes(err?.code);
}

async function inspectDnsHygiene(domain) {
  const apex = getApexDomain(domain);
  const hostsToTry = domain === apex ? [domain] : [domain, apex];
  const result = { apex, caa: [], spf: null, dmarc: null, dmarcPolicy: '', errors: {} };

  let errCaa = null;
  for (const h of hostsToTry) {
    if (result.caa.length) break;
    try {
      const rows = await withTimeout(dns.resolveCaa(h), 4000, 'caa timeout');
      if (Array.isArray(rows) && rows.length) {
        result.caa = rows.map((r) => r.issue || r.issuewild || r.iodef || '').filter(Boolean).slice(0, 4);
      }
    } catch (err) {
      if (!isNoDnsRecord(err)) errCaa = err;
    }
  }
  if (!result.caa.length && errCaa) result.errors.caa = errCaa.code || errCaa.message;

  let errSpf = null;
  for (const h of hostsToTry) {
    if (result.spf) break;
    try {
      const txts = await withTimeout(dns.resolveTxt(h), 4000, 'spf timeout');
      const spf = txts.map((t) => t.join('')).find((txt) => /^v=spf1\b/i.test(txt.trim()));
      if (spf) result.spf = spf.slice(0, 140);
    } catch (err) {
      if (!isNoDnsRecord(err)) errSpf = err;
    }
  }
  if (!result.spf && errSpf) result.errors.spf = errSpf.code || errSpf.message;

  let errDmarc = null;
  for (const h of hostsToTry) {
    if (result.dmarc) break;
    try {
      const txts = await withTimeout(dns.resolveTxt(`_dmarc.${h}`), 4000, 'dmarc timeout');
      const dm = txts.map((t) => t.join('')).find((txt) => /^v=dmarc1\b/i.test(txt.trim()));
      if (dm) {
        result.dmarc = dm.slice(0, 140);
        const pm = dm.match(/\bp\s*=\s*(none|quarantine|reject)/i);
        if (pm) result.dmarcPolicy = pm[1].toLowerCase();
      }
    } catch (err) {
      if (!isNoDnsRecord(err)) errDmarc = err;
    }
  }
  if (!result.dmarc && errDmarc) result.errors.dmarc = errDmarc.code || errDmarc.message;

  return result;
}

function parseCsp(cspHeader) {
  const map = {};
  if (!cspHeader) return map;
  for (const raw of String(cspHeader).split(';')) {
    const t = raw.trim();
    if (!t) continue;
    const parts = t.split(/\s+/);
    const dir = parts[0].toLowerCase();
    if (!map[dir]) map[dir] = parts.slice(1).map((v) => v.toLowerCase());
  }
  return map;
}

function detectCdn(headers) {
  const h = headers || {};
  if (h['cf-ray']) return 'Cloudflare';
  if (h['x-vercel-id']) return 'Vercel';
  if (h['x-amz-cf-id']) return 'AWS CloudFront';
  if (h['x-github-request-id']) return 'GitHub Pages';
  if (h['x-netlify-request-id'] || (h.server && /netlify/i.test(h.server))) return 'Netlify';
  if (h['x-served-by'] && /cache-/i.test(h['x-served-by'])) return 'Fastly';
  return '';
}

function auditHeadersPro(headers) {
  const h = headers || {};
  const findings = [];
  const checks = [];
  let score = 0;

  const addFinding = (sev, text) => findings.push({ sev, text });

  // 1. HSTS (20 pts)
  const hsts = String(h['strict-transport-security'] || '');
  const hstsAge = Number((hsts.match(/max-age\s*=\s*(\d+)/i) || [])[1] || 0);
  const hstsSub = /includesubdomains/i.test(hsts);
  const hstsPreload = /preload/i.test(hsts);
  if (!hsts || hstsAge <= 0) {
    checks.push({ label: 'HSTS', pts: 0, max: 20, status: 'FAIL', note: 'tidak aktif' });
    addFinding('HIGH', 'Strict-Transport-Security tidak ada (risiko downgrade HTTP/SSL stripping).');
  } else if (hstsAge < 15768000) {
    score += 8;
    checks.push({ label: 'HSTS', pts: 8, max: 20, status: 'WARN', note: `max-age pendek (${hstsAge}s)` });
    addFinding('LOW', 'HSTS max-age kurang dari 180 hari (disarankan >= 31536000).');
  } else if (!hstsSub) {
    score += 15;
    checks.push({ label: 'HSTS', pts: 15, max: 20, status: 'WARN', note: 'aktif tanpa includeSubDomains' });
    addFinding('INFO', 'HSTS aktif, pertimbangkan tambah includeSubDomains.');
  } else {
    score += 20;
    checks.push({ label: 'HSTS', pts: 20, max: 20, status: 'PASS', note: hstsPreload ? 'kuat + preload' : 'kuat + includeSubDomains' });
  }

  // 2. Content-Security-Policy (25 pts)
  const cspRaw = String(h['content-security-policy'] || '').trim();
  const cspRo = String(h['content-security-policy-report-only'] || '').trim();
  const cspMap = parseCsp(cspRaw);
  const hasFrameAnc = Boolean(cspMap['frame-ancestors']);
  if (!cspRaw) {
    checks.push({ label: 'CSP', pts: 0, max: 25, status: 'FAIL', note: cspRo ? 'hanya Report-Only' : 'tidak aktif' });
    addFinding('MEDIUM', cspRo ? 'CSP masih mode Report-Only (belum enforcement).' : 'Content-Security-Policy tidak ada (pertahanan utama terhadap XSS lemah).');
  } else {
    let cspPts = 25;
    const issues = [];
    const scriptSrc = cspMap['script-src'] || cspMap['default-src'] || [];
    if (!cspMap['script-src'] && !cspMap['default-src']) {
      cspPts -= 10;
      issues.push('tanpa default-src/script-src');
    } else {
      const hasHashOrNonce = scriptSrc.some((v) => /^'(?:nonce-|sha(?:256|384|512)-)|^'strict-dynamic'$/i.test(v));
      if (scriptSrc.includes("'unsafe-eval'")) {
        cspPts -= 7;
        issues.push("'unsafe-eval'");
      }
      if (scriptSrc.includes("'unsafe-inline'") && !hasHashOrNonce) {
        cspPts -= 7;
        issues.push("'unsafe-inline'");
      }
      if (scriptSrc.includes('*') || scriptSrc.includes('https:') || scriptSrc.includes('http:')) {
        cspPts -= 5;
        issues.push('wildcard/skema luas');
      }
    }
    if (!cspMap['object-src'] || !cspMap['object-src'].includes("'none'")) {
      cspPts -= 3;
      issues.push("tanpa object-src 'none'");
    }
    if (!cspMap['base-uri']) {
      cspPts -= 2;
      issues.push('tanpa base-uri');
    }
    cspPts = Math.max(5, cspPts);
    score += cspPts;
    checks.push({
      label: 'CSP',
      pts: cspPts,
      max: 25,
      status: cspPts >= 20 ? 'PASS' : 'WARN',
      note: issues.length ? issues.join(', ') : 'ketat',
    });
    if (issues.length) {
      addFinding(cspPts < 15 ? 'MEDIUM' : 'LOW', `Direktif CSP perlu diperketat: ${issues.join(', ')}.`);
    }
  }

  // 3. X-Content-Type-Options (10 pts)
  const xcto = String(h['x-content-type-options'] || '').trim().toLowerCase();
  if (xcto === 'nosniff') {
    score += 10;
    checks.push({ label: 'X-Content-Type-Options', pts: 10, max: 10, status: 'PASS', note: 'nosniff' });
  } else {
    checks.push({ label: 'X-Content-Type-Options', pts: 0, max: 10, status: 'FAIL', note: xcto || 'tidak ada' });
    addFinding('LOW', 'X-Content-Type-Options: nosniff belum aktif.');
  }

  // 4. Anti-Clickjacking (10 pts)
  const xfo = String(h['x-frame-options'] || '').trim();
  const xfoOk = /^(deny|sameorigin)$/i.test(xfo);
  if (hasFrameAnc || xfoOk) {
    score += 10;
    checks.push({
      label: 'Anti-Clickjacking',
      pts: 10,
      max: 10,
      status: 'PASS',
      note: hasFrameAnc ? 'CSP frame-ancestors' : `XFO ${xfo.toUpperCase()}`,
    });
  } else {
    checks.push({ label: 'Anti-Clickjacking', pts: 0, max: 10, status: 'FAIL', note: 'tidak ada' });
    addFinding('MEDIUM', 'Tidak ada X-Frame-Options maupun CSP frame-ancestors.');
  }

  // 5. Referrer-Policy (10 pts)
  const rp = String(h['referrer-policy'] || '').trim().toLowerCase();
  const rpStrong = ['no-referrer', 'same-origin', 'strict-origin', 'strict-origin-when-cross-origin'];
  const rpMid = ['no-referrer-when-downgrade', 'origin', 'origin-when-cross-origin'];
  if (rpStrong.includes(rp)) {
    score += 10;
    checks.push({ label: 'Referrer-Policy', pts: 10, max: 10, status: 'PASS', note: rp });
  } else if (rpMid.includes(rp)) {
    score += 7;
    checks.push({ label: 'Referrer-Policy', pts: 7, max: 10, status: 'WARN', note: rp });
    addFinding('INFO', `Referrer-Policy "${rp}" cukup; lebih ketat pakai strict-origin-when-cross-origin.`);
  } else {
    checks.push({ label: 'Referrer-Policy', pts: 0, max: 10, status: 'FAIL', note: rp || 'tidak ada' });
    addFinding('LOW', rp === 'unsafe-url' ? 'Referrer-Policy unsafe-url membocorkan URL penuh.' : 'Referrer-Policy tidak diatur.');
  }

  // 6. Permissions-Policy (5 pts)
  const pp = String(h['permissions-policy'] || '').trim();
  if (pp) {
    score += 5;
    checks.push({ label: 'Permissions-Policy', pts: 5, max: 5, status: 'PASS', note: 'aktif' });
  } else {
    checks.push({ label: 'Permissions-Policy', pts: 0, max: 5, status: 'FAIL', note: 'tidak ada' });
    addFinding('INFO', 'Permissions-Policy belum membatasi API browser (kamera/mikrofon/lokasi).');
  }

  // 7. Cross-Origin Isolation (10 pts)
  const coop = String(h['cross-origin-opener-policy'] || '').trim().toLowerCase();
  const corp = String(h['cross-origin-resource-policy'] || '').trim().toLowerCase();
  const coep = String(h['cross-origin-embedder-policy'] || '').trim().toLowerCase();
  let coiPts = 0;
  const coiTags = [];
  if (['same-origin', 'same-origin-allow-popups'].includes(coop)) { coiPts += 5; coiTags.push('COOP'); }
  if (['same-origin', 'same-site', 'cross-origin'].includes(corp)) { coiPts += 3; coiTags.push('CORP'); }
  if (['require-corp', 'credentialless'].includes(coep)) { coiPts += 2; coiTags.push('COEP'); }
  score += coiPts;
  checks.push({
    label: 'Cross-Origin (COOP/CORP/COEP)',
    pts: coiPts,
    max: 10,
    status: coiPts >= 8 ? 'PASS' : (coiPts > 0 ? 'WARN' : 'FAIL'),
    note: coiTags.length ? coiTags.join('+') : 'tidak ada',
  });
  if (coiPts === 0) {
    addFinding('INFO', 'Header isolasi cross-origin (COOP/CORP/COEP) belum dipasang.');
  }

  // 8. Cookie Flags — hanya baca atribut, TIDAK PERNAH simpan nama/nilai (5 pts)
  const rawCookies = h['set-cookie'];
  const cookieList = Array.isArray(rawCookies) ? rawCookies : (rawCookies ? [rawCookies] : []);
  let cookieSummary = null;
  if (!cookieList.length) {
    score += 5;
    checks.push({ label: 'Cookie Flags', pts: 5, max: 5, status: 'PASS', note: 'tanpa Set-Cookie di /' });
  } else {
    const total = cookieList.length;
    const secure = cookieList.filter((c) => /;\s*secure\b/i.test(c)).length;
    const httpOnly = cookieList.filter((c) => /;\s*httponly\b/i.test(c)).length;
    const sameSite = cookieList.filter((c) => /;\s*samesite\s*=/i.test(c)).length;
    const noneNoSec = cookieList.filter((c) => /;\s*samesite\s*=\s*none\b/i.test(c) && !/;\s*secure\b/i.test(c)).length;
    cookieSummary = { total, secure, httpOnly, sameSite, noneNoSec };

    let cPts = 5;
    if (secure < total) cPts -= 2;
    if (httpOnly < total) cPts -= 2;
    if (sameSite < total) cPts -= 1;
    cPts = Math.max(0, cPts);
    score += cPts;

    checks.push({
      label: `Cookie Flags (${total})`,
      pts: cPts,
      max: 5,
      status: cPts === 5 ? 'PASS' : (cPts >= 3 ? 'WARN' : 'FAIL'),
      note: `Secure ${secure}/${total} | HttpOnly ${httpOnly}/${total} | SameSite ${sameSite}/${total}`,
    });
    if (secure < total || httpOnly < total || sameSite < total) {
      addFinding(secure < total ? 'MEDIUM' : 'LOW', `Cookie belum lengkap atributnya (Secure ${secure}/${total}, HttpOnly ${httpOnly}/${total}, SameSite ${sameSite}/${total}).`);
    }
    if (noneNoSec > 0) {
      addFinding('MEDIUM', `${noneNoSec} cookie pakai SameSite=None tanpa Secure.`);
    }
  }

  // 9. Banner Exposure & CORS Sanity (5 pts)
  let hyPts = 5;
  const banners = [];
  const server = String(h.server || '').trim();
  const powered = String(h['x-powered-by'] || '').trim();
  const aspnet = String(h['x-aspnet-version'] || h['x-aspnetmvc-version'] || '').trim();
  if (server) {
    banners.push(`Server: ${server.slice(0, 40)}`);
    if (/\d+\.\d+/.test(server)) {
      hyPts -= 2;
      addFinding('LOW', `Header Server membocorkan versi software (${server.slice(0, 40)}).`);
    }
  }
  if (powered) {
    banners.push(`X-Powered-By: ${powered.slice(0, 40)}`);
    hyPts -= 2;
    addFinding('LOW', `X-Powered-By mengekspos stack backend (${powered.slice(0, 40)}).`);
  }
  if (aspnet) {
    banners.push(`X-AspNet-Version: ${aspnet.slice(0, 30)}`);
    hyPts -= 2;
    addFinding('LOW', `Versi ASP.NET diekspos lewat header (${aspnet.slice(0, 30)}).`);
  }

  const acao = String(h['access-control-allow-origin'] || '').trim();
  const acac = String(h['access-control-allow-credentials'] || '').trim().toLowerCase() === 'true';
  if (acao === '*' && acac) {
    hyPts -= 5;
    addFinding('HIGH', 'CORS misconfiguration: Access-Control-Allow-Origin: * bersama Credentials: true.');
  } else if (acao === '*') {
    addFinding('INFO', 'CORS membuka Access-Control-Allow-Origin: * pada halaman utama.');
  }

  hyPts = Math.max(0, hyPts);
  score += hyPts;
  checks.push({
    label: 'Exposure & CORS',
    pts: hyPts,
    max: 5,
    status: hyPts === 5 ? 'PASS' : (hyPts >= 3 ? 'WARN' : 'FAIL'),
    note: banners.length ? banners.join(' | ') : 'bersih',
  });

  score = Math.max(0, Math.min(100, score));
  let grade = 'F';
  if (score >= 90) grade = 'A+';
  else if (score >= 80) grade = 'A';
  else if (score >= 70) grade = 'B';
  else if (score >= 55) grade = 'C';
  else if (score >= 40) grade = 'D';
  else if (score >= 25) grade = 'E';

  findings.sort((a, b) => (SEVERITY_ORDER[a.sev] ?? 9) - (SEVERITY_ORDER[b.sev] ?? 9));

  return {
    score,
    grade,
    checks,
    findings,
    cookieSummary,
    banners,
    cdn: detectCdn(h),
    cacheControl: String(h['cache-control'] || '').slice(0, 60),
    xpcdp: String(h['x-permitted-cross-domain-policies'] || ''),
  };
}

function classifyNonSecBody(body, contentType) {
  const ct = String(contentType || '').toLowerCase();
  const sample = String(body || '').trimStart().slice(0, 300);
  if (!sample) return 'kosong';
  if (ct.includes('text/html') || /^(<!doctype\s+html|<html|<head|<script|<meta)/i.test(sample)) {
    return 'HTML (soft-404 / SPA fallback)';
  }
  if (ct.includes('application/json') || /^[\[{]/.test(sample)) {
    return 'JSON (bukan RFC 9116)';
  }
  return 'teks non-RFC 9116';
}

function parseSecurityTxt(text) {
  const fields = {};
  const unknown = [];
  const rawText = String(text || '');
  const pgpSigned = rawText.includes('-----BEGIN PGP SIGNED MESSAGE-----');

  for (const raw of rawText.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('-----')) continue;
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (!key || !val) continue;
    const canonical = KNOWN_SEC_FIELDS.find((f) => f.toLowerCase() === key.toLowerCase());
    if (canonical) {
      if (!fields[canonical]) fields[canonical] = [];
      if (fields[canonical].length < 5) fields[canonical].push(val);
    } else if (/^[A-Za-z][A-Za-z0-9-]{1,31}$/.test(key) && unknown.length < 5 && !unknown.includes(key)) {
      unknown.push(key);
    }
  }

  return { fields, unknown, pgpSigned };
}

function validateSecurityTxt(info) {
  const warnings = [];
  const f = info.fields;
  let expired = false;
  let expiresNote = '';

  if (!f.Contact || !f.Contact.length) warnings.push('Field wajib `Contact` tidak ada');
  if (!f.Expires || !f.Expires.length) {
    warnings.push('Field wajib `Expires` tidak ada');
  } else {
    const ts = Date.parse(f.Expires[0]);
    if (Number.isNaN(ts)) {
      warnings.push('Format tanggal `Expires` tidak valid');
    } else {
      const days = Math.floor((ts - Date.now()) / 86400000);
      if (days < 0) {
        expired = true;
        expiresNote = `kedaluwarsa ${Math.abs(days)} hari lalu`;
        warnings.push(`\`Expires\` sudah ${expiresNote}`);
      } else if (days <= 30) {
        expiresNote = `sisa ${days} hari (segera perbarui)`;
        warnings.push(expiresNote);
      } else {
        expiresNote = `aktif, sisa ${days} hari`;
        if (days > 366) warnings.push('RFC 9116 menyarankan masa berlaku < 1 tahun');
      }
    }
  }

  if (info.contentType && !String(info.contentType).toLowerCase().includes('text/plain')) {
    warnings.push(`Content-Type bukan text/plain (${info.contentType.split(';')[0]})`);
  }
  if (f.Canonical && f.Canonical.length && !f.Canonical.some((u) => u.replace(/\/+$/, '') === info.url.replace(/\/+$/, ''))) {
    warnings.push('`Canonical` tidak sama dengan URL sumber');
  }

  let status = 'VALID RFC 9116';
  if (expired) status = 'KEDALUWARSA';
  else if (!f.Contact || !f.Expires) status = 'TIDAK LENGKAP';
  else if (warnings.length) status = 'VALID + PERINGATAN';

  return { status, warnings, expiresNote, expired };
}

async function lookupSecurityTxt(domain) {
  const attempts = [];
  const targets = [
    `https://${domain}/.well-known/security.txt`,
    `https://${domain}/security.txt`,
  ];

  for (const targetUrl of targets) {
    try {
      const res = await fetchSafe(targetUrl, { maxBytes: MAX_SEC_BYTES, accept: 'text/plain,*/*;q=0.5' });
      const ct = String(res.headers['content-type'] || '').split(';')[0].trim();
      if (res.status === 200) {
        const parsed = parseSecurityTxt(res.body);
        if (Object.keys(parsed.fields).length > 0) {
          const info = {
            found: true,
            url: res.url,
            contentType: ct,
            fields: parsed.fields,
            unknown: parsed.unknown,
            pgpSigned: parsed.pgpSigned,
            redirects: res.redirects,
            tls: res.tls,
          };
          info.validation = validateSecurityTxt(info);
          return info;
        }
        attempts.push({ path: new URL(targetUrl).pathname, status: res.status, kind: classifyNonSecBody(res.body, ct), ct: ct || '-', finalUrl: res.url !== targetUrl ? res.url : '' });
      } else {
        attempts.push({ path: new URL(targetUrl).pathname, status: res.status, kind: res.status === 404 ? 'tidak ada' : ([401, 403, 429].includes(res.status) ? 'diblokir WAF/server' : `HTTP ${res.status}`), ct: ct || '-', finalUrl: res.url !== targetUrl ? res.url : '' });
      }
    } catch (err) {
      attempts.push({ path: new URL(targetUrl).pathname, status: 0, kind: explainNetError(err), ct: '-', finalUrl: '' });
    }
  }

  const altHost = /^www\./i.test(domain)
    ? domain.replace(/^www\./i, '')
    : (domain === getApexDomain(domain) ? `www.${domain}` : '');
  const alreadyTriedAlt = !altHost || attempts.some((a) => a.finalUrl.includes(`//${altHost}`));
  if (!alreadyTriedAlt) {
    try {
      const res = await fetchSafe(`https://${altHost}/.well-known/security.txt`, { maxBytes: MAX_SEC_BYTES, accept: 'text/plain,*/*;q=0.5' });
      const ct = String(res.headers['content-type'] || '').split(';')[0].trim();
      if (res.status === 200) {
        const parsed = parseSecurityTxt(res.body);
        if (Object.keys(parsed.fields).length > 0) {
          const info = { found: true, url: res.url, contentType: ct, fields: parsed.fields, unknown: parsed.unknown, pgpSigned: parsed.pgpSigned, redirects: res.redirects, tls: res.tls };
          info.validation = validateSecurityTxt(info);
          return info;
        }
        attempts.push({ path: `${altHost}/.well-known/security.txt`, status: res.status, kind: classifyNonSecBody(res.body, ct), ct: ct || '-', finalUrl: '' });
      } else {
        attempts.push({ path: `${altHost}/.well-known/security.txt`, status: res.status, kind: res.status === 404 ? 'tidak ada' : ([401, 403, 429].includes(res.status) ? 'diblokir WAF/server' : `HTTP ${res.status}`), ct: ct || '-', finalUrl: '' });
      }
    } catch {}
  }

  return { found: false, attempts };
}

async function inspectSiteHeaders(domain) {
  const res = await fetchSafe(`https://${domain}/`, {
    headerOnly: true,
    accept: 'text/html,application/xhtml+xml,*/*;q=0.5',
    timeoutMs: 8000,
  });
  const httpRedirect = await checkHttpRedirect(domain, res.ip);
  return {
    url: res.url,
    ip: res.ip,
    status: res.status,
    tls: res.tls,
    httpRedirect,
    audit: auditHeadersPro(res.headers),
  };
}

function generateSecurityTxt(domain, contactRaw, policyUrl) {
  const contact = contactRaw.includes('@') && !/^mailto:/i.test(contactRaw) && !/^https?:\/\//i.test(contactRaw)
    ? `mailto:${contactRaw}`
    : contactRaw;
  const expires = new Date(Date.now() + 365 * 86400000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const lines = [
    `# security.txt (RFC 9116) untuk ${domain}`,
    `Contact: ${contact}`,
    `Expires: ${expires}`,
    'Preferred-Languages: id, en',
    `Canonical: https://${domain}/.well-known/security.txt`,
  ];
  if (policyUrl && /^https:\/\//i.test(policyUrl)) {
    lines.push(`Policy: ${policyUrl}`);
  }
  return `${lines.join('\n')}\n`;
}

function cvssRoundup(val) {
  const intInput = Math.round(val * 100000);
  if (intInput % 10000 === 0) return intInput / 100000;
  return (Math.floor(intInput / 10000) + 1) / 10;
}

function severityMeta(score) {
  if (score === 0) return { label: 'None', icon: '⚪' };
  if (score < 4.0) return { label: 'Low', icon: '🟢' };
  if (score < 7.0) return { label: 'Medium', icon: '🟡' };
  if (score < 9.0) return { label: 'High', icon: '🟠' };
  return { label: 'Critical', icon: '🔴' };
}

function scoreBar(scoreNum, max = 10) {
  const filled = Math.max(0, Math.min(10, Math.round((scoreNum / max) * 10)));
  return `${'█'.repeat(filled)}${'░'.repeat(10 - filled)}`;
}

function calculateCvss31(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const preset = CVSS_PRESETS[raw.toLowerCase()];
  let clean = (preset ? preset.vector : raw).toUpperCase();

  if (clean.startsWith('CVSS:3.1/')) clean = clean.slice('CVSS:3.1/'.length);
  else if (clean.startsWith('CVSS:3.0/')) clean = clean.slice('CVSS:3.0/'.length);

  const m = {};
  for (const token of clean.split('/')) {
    const [k, v] = token.split(':');
    if (k && v) m[k] = v;
  }

  for (const k of ['AV', 'AC', 'PR', 'UI', 'S', 'C', 'I', 'A']) {
    if (!m[k] || !CVSS_LABELS[k][m[k]]) {
      throw new Error(`Metrik CVSS tidak valid pada "${k}". Cek \`.vdp preset\`.`);
    }
  }

  const av = CVSS_WEIGHTS.AV[m.AV];
  const ac = CVSS_WEIGHTS.AC[m.AC];
  const pr = (m.S === 'C' ? CVSS_WEIGHTS.PR_C : CVSS_WEIGHTS.PR_U)[m.PR];
  const ui = CVSS_WEIGHTS.UI[m.UI];
  const c = CVSS_WEIGHTS.CIA[m.C];
  const i = CVSS_WEIGHTS.CIA[m.I];
  const a = CVSS_WEIGHTS.CIA[m.A];

  const iss = 1 - (1 - c) * (1 - i) * (1 - a);
  const impact = m.S === 'U' ? 6.42 * iss : 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15);
  const exploitability = 8.22 * av * ac * pr * ui;

  let baseScore = 0;
  if (impact > 0) {
    baseScore = m.S === 'U'
      ? cvssRoundup(Math.min(impact + exploitability, 10))
      : cvssRoundup(Math.min(1.08 * (impact + exploitability), 10));
  }

  const meta = severityMeta(baseScore);
  return {
    vector: `CVSS:3.1/AV:${m.AV}/AC:${m.AC}/PR:${m.PR}/UI:${m.UI}/S:${m.S}/C:${m.C}/I:${m.I}/A:${m.A}`,
    scoreNum: baseScore,
    score: baseScore.toFixed(1),
    severity: meta.label,
    icon: meta.icon,
    impact: Math.max(0, impact).toFixed(2),
    exploitability: exploitability.toFixed(2),
    metrics: m,
    presetLabel: preset ? preset.label : '',
  };
}

function findCweMatches(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  return CWE_DB.filter(
    (item) =>
      item.id.toLowerCase().includes(q) ||
      item.name.toLowerCase().includes(q) ||
      item.keywords.some((kw) => q.includes(kw) || kw.includes(q))
  );
}

function statusIcon(status) {
  if (status === 'PASS') return '✅';
  if (status === 'WARN') return '⚠️';
  return '❌';
}

function sevIcon(sev) {
  if (sev === 'HIGH') return '🟠';
  if (sev === 'MEDIUM') return '🟡';
  if (sev === 'LOW') return '🟢';
  return '⚪';
}

function formatTlsLines(tlsInfo, httpRedirect) {
  const lines = [];
  if (tlsInfo) {
    const days = tlsInfo.daysLeft === null ? '' : (tlsInfo.daysLeft >= 0 ? `sisa ${tlsInfo.daysLeft} hari` : 'KEDALUWARSA');
    lines.push(`• TLS: ${tlsInfo.protocol || '-'}${tlsInfo.cipher ? ` (${tlsInfo.cipher})` : ''}`);
    lines.push(`• Cert: ${tlsInfo.issuer || '-'} | Exp ${tlsInfo.validTo || '-'}${days ? ` (${days})` : ''}`);
  } else {
    lines.push('• TLS: tidak tersedia');
  }
  if (httpRedirect) {
    if (!httpRedirect.reachable) {
      lines.push(`• HTTP→HTTPS: port 80 tidak merespon (${httpRedirect.error})`);
    } else if (httpRedirect.redirectsToHttps) {
      lines.push(`• HTTP→HTTPS: ✅ HTTP ${httpRedirect.status} → HTTPS`);
    } else if ([401, 403, 429, 503].includes(httpRedirect.status)) {
      lines.push(`• HTTP→HTTPS: tidak dapat dipastikan (HTTP ${httpRedirect.status} — diblokir WAF/server)`);
    } else {
      lines.push(`• HTTP→HTTPS: ⚠️ HTTP ${httpRedirect.status} tidak redirect ke HTTPS`);
    }
  }
  return lines;
}

function formatDnsLines(dnsInfo) {
  if (!dnsInfo) return [];
  const errs = dnsInfo.errors || {};
  const caa = dnsInfo.caa.length
    ? `✅ ${dnsInfo.caa.join(', ')}`
    : (errs.caa ? `⚠️ gagal cek (${errs.caa})` : '⚪ belum ada CAA');
  const spf = dnsInfo.spf
    ? '✅ aktif'
    : (errs.spf ? `⚠️ gagal cek (${errs.spf})` : '⚪ belum ada SPF');
  const dmarc = dnsInfo.dmarc
    ? (['quarantine', 'reject'].includes(dnsInfo.dmarcPolicy) ? `✅ p=${dnsInfo.dmarcPolicy}` : `⚠️ p=${dnsInfo.dmarcPolicy || '?'}`)
    : (errs.dmarc ? `⚠️ gagal cek (${errs.dmarc})` : '⚪ belum ada DMARC');
  return [
    `• Apex dicek: ${dnsInfo.apex || '-'}`,
    `• CAA: ${caa}`,
    `• SPF: ${spf} | DMARC: ${dmarc}`,
  ];
}

function formatSecurityFull(domain, secInfo, headerInfo, dnsInfo) {
  const lines = [`🛡️ *AUDIT PASIF & VDP — ${domain}*`, ''];

  if (secInfo.found) {
    lines.push(`✅ *security.txt:* ${secInfo.validation.status}`);
    lines.push(`• Sumber: ${secInfo.url} | PGP: ${secInfo.pgpSigned ? 'Ya' : 'Tidak'}`);
    for (const field of KNOWN_SEC_FIELDS) {
      const vals = secInfo.fields[field];
      if (!vals || !vals.length) continue;
      if (field === 'Expires' && secInfo.validation.expiresNote) {
        lines.push(`• ${field}: ${vals[0]} (${secInfo.validation.expiresNote})`);
      } else {
        lines.push(`• ${field}: ${vals.join(' | ')}`);
      }
    }
    if (secInfo.validation.warnings.length) {
      lines.push(`• Peringatan: ${secInfo.validation.warnings.join('; ')}`);
    }
  } else {
    const blockedSec = secInfo.attempts.some((a) => [401, 403, 429, 503].includes(a.status));
    lines.push(blockedSec ? '🔎 *security.txt:* Tidak dapat dipastikan (diblokir WAF/server)' : '🔎 *security.txt:* Tidak ditemukan');
    for (const a of secInfo.attempts) {
      const redir = a.finalUrl ? ` → ${a.finalUrl}` : '';
      lines.push(`• \`${a.path}\`: HTTP ${a.status || '-'} (${a.kind})${redir}`);
    }
  }

  lines.push('');
  if (headerInfo && !headerInfo.error) {
    const a = headerInfo.audit;
    const blocked = [401, 403, 429, 503].includes(headerInfo.status);
    if (blocked) {
      lines.push(`🔐 *POSTUR KEAMANAN HEADER & TLS* — *Tidak dapat dinilai (HTTP ${headerInfo.status})*`);
      lines.push(`HTTP ${headerInfo.status} (${headerInfo.ip})${a.cdn ? ` | ${a.cdn}` : ''}`);
      lines.push(...formatTlsLines(headerInfo.tls, headerInfo.httpRedirect));
      lines.push('• Catatan: respon kemungkinan berasal dari WAF/firewall, jadi header halaman asli tidak bisa dinilai (bukan Grade F).');
    } else {
      lines.push(`🔐 *POSTUR KEAMANAN HEADER & TLS* — Grade *${a.grade}* (${a.score}/100)`);
      lines.push(`\`[${scoreBar(a.score, 100)}]\` ${a.score}/100 | HTTP ${headerInfo.status} (${headerInfo.ip})${a.cdn ? ` | ${a.cdn}` : ''}`);
      lines.push(...formatTlsLines(headerInfo.tls, headerInfo.httpRedirect));
      lines.push('');
      lines.push('*Penilaian:*');
      for (const c of a.checks) {
        lines.push(`${statusIcon(c.status)} ${c.label} (${c.pts}/${c.max}) — ${c.note}`);
      }
      if (a.findings.length) {
        lines.push('');
        lines.push('*Prioritas Hardening:*');
        for (const f of a.findings.slice(0, 6)) {
          lines.push(`${sevIcon(f.sev)} *[${f.sev}]* ${f.text}`);
        }
      }
    }
  } else if (headerInfo?.error) {
    lines.push(`⚠️ *TLS/Header:* ${headerInfo.error}`);
  }

  if (dnsInfo) {
    lines.push('');
    lines.push('*DNS Hygiene (Pasif):*');
    lines.push(...formatDnsLines(dnsInfo));
  }

  lines.push('');
  lines.push(`💡 Hardening: \`.vdp fix ${domain} nginx\` (atau \`apache\` / \`caddy\` / \`express\`)`);
  lines.push('_Audit pasif RFC 9116, TLS, header OWASP & DNS — tanpa probing celah aktif._');
  return lines.join('\n');
}

function formatHeaderOnly(domain, info, stack) {
  const a = info.audit;
  const snippet = buildHardeningSnippet(domain, stack);
  if ([401, 403, 429, 503].includes(info.status)) {
    return {
      text: [
        `🔐 *SCORECARD HEADER — ${domain}*`,
        `Status: *Tidak dapat dinilai (HTTP ${info.status})*`,
        `IP: ${info.ip}${a.cdn ? ` | CDN: ${a.cdn}` : ''}`,
        ...formatTlsLines(info.tls, info.httpRedirect),
        '• Respon kemungkinan halaman blokir WAF/firewall, sehingga skor header halaman asli tidak dihitung.',
      ].join('\n'),
      snippet,
    };
  }
  const lines = [
    `🔐 *SCORECARD HEADER PROFESIONAL — ${domain}*`,
    `Grade: *${a.grade}* (${a.score}/100) \`[${scoreBar(a.score, 100)}]\``,
    `HTTP ${info.status} (${info.ip})${a.cdn ? ` | CDN: ${a.cdn}` : ''}`,
    ...formatTlsLines(info.tls, info.httpRedirect),
    '',
    '*Breakdown:*',
    ...a.checks.map((c) => `${statusIcon(c.status)} ${c.label} (${c.pts}/${c.max}): ${c.note}`),
  ];

  if (a.cacheControl || a.xpcdp) {
    const extra = [];
    if (a.cacheControl) extra.push(`Cache-Control: ${a.cacheControl}`);
    if (a.xpcdp) extra.push(`XPCDP: ${a.xpcdp}`);
    lines.push(`• Info lain: ${extra.join(' | ')}`);
  }

  if (a.findings.length) {
    lines.push('', '*Temuan Konfigurasi:*');
    for (const f of a.findings) {
      lines.push(`${sevIcon(f.sev)} *[${f.sev}]* ${f.text}`);
    }
  }

  lines.push('', `*Config Hardening (${snippet.stack}):*`, '```', snippet.code, '```');
  return { text: lines.join('\n'), snippet };
}

function formatCvssResult(res) {
  const m = res.metrics;
  const lines = [
    `${res.icon} *CVSS v3.1 — ${res.score} (${res.severity.toUpperCase()})*`,
    `\`[${scoreBar(res.scoreNum, 10)}]\` ${res.score}/10`,
    `• Vector: \`${res.vector}\``,
    `• Impact: ${res.impact} | Exploitability: ${res.exploitability}`,
    `• AV: ${CVSS_LABELS.AV[m.AV]} | AC: ${CVSS_LABELS.AC[m.AC]} | PR: ${CVSS_LABELS.PR[m.PR]} | UI: ${CVSS_LABELS.UI[m.UI]}`,
    `• Scope: ${CVSS_LABELS.S[m.S]} | C: ${CVSS_LABELS.C[m.C]} | I: ${CVSS_LABELS.I[m.I]} | A: ${CVSS_LABELS.A[m.A]}`,
  ];
  if (res.presetLabel) lines.push(`• Preset: ${res.presetLabel} _(sesuaikan dampak nyata)_`);
  return lines.join('\n');
}

function buildReport(rest) {
  const parts = String(rest || '').split('|').map((s) => s.trim());
  let lang = 'id';
  if (parts.length >= 3 && /^(id|en)$/i.test(parts[parts.length - 1])) {
    lang = parts.pop().toLowerCase();
  }

  const [target, title, sevInput, summary, steps, fix] = parts;
  if (!target || !title) {
    return {
      text: 'Format:\n`.vdp report domain.com | Judul | CVSS/preset/severity | Ringkasan | Langkah | Rekomendasi [| en]`',
      markdown: null,
    };
  }

  let severityLine = sevInput || (lang === 'en' ? 'Unassessed' : 'Belum dinilai');
  let vectorLine = '';
  if (sevInput && (CVSS_PRESETS[sevInput.toLowerCase()] || /(?:^CVSS:3\.[01]\/|^AV:[NALP]\/)/i.test(sevInput))) {
    const calc = calculateCvss31(sevInput);
    severityLine = `${calc.icon} ${calc.severity} (CVSS v3.1: ${calc.score})`;
    vectorLine = calc.vector;
  }

  const matchedCwe = findCweMatches(title)[0] || null;
  const dateStr = new Date().toISOString().slice(0, 10);
  const reportId = `VDP-${dateStr.replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const safeSlug = target.replace(/[^a-z0-9.-]/gi, '_').slice(0, 32);
  const cweText = matchedCwe ? `${matchedCwe.id} — ${matchedCwe.name} (${matchedCwe.owasp})` : '-';
  const recFix = fix || (matchedCwe ? matchedCwe.fix : (lang === 'en' ? 'Add remediation advice.' : 'Tambahkan saran mitigasi.'));
  const isEn = lang === 'en';

  const markdown = [
    `# ${isEn ? 'Vulnerability Disclosure Report' : 'Laporan Responsible Disclosure (VDP)'}`,
    '',
    `- **Report ID:** \`${reportId}\``,
    `- **${isEn ? 'Date' : 'Tanggal'}:** ${dateStr}`,
    `- **${isEn ? 'Target / Asset' : 'Target / Aset'}:** ${target}`,
    `- **${isEn ? 'Title' : 'Judul'}:** ${title}`,
    `- **Severity:** ${severityLine.replace(/^[^\w]+/, '').trim()}`,
    ...(vectorLine ? [`- **CVSS Vector:** \`${vectorLine}\``] : []),
    ...(matchedCwe ? [`- **CWE / OWASP:** ${cweText}`] : []),
    '',
    `## 1. ${isEn ? 'Summary' : 'Ringkasan'}`,
    summary || (isEn ? 'Pending details.' : 'Belum diisi.'),
    '',
    `## 2. ${isEn ? 'Steps to Reproduce (Minimal PoC)' : 'Langkah Reproduksi (PoC Minimal)'}`,
    steps || (isEn ? 'Provide minimal non-destructive steps.' : 'Tuliskan langkah minimal non-destruktif.'),
    '',
    `## 3. ${isEn ? 'Impact' : 'Dampak'}`,
    isEn
      ? `Assessed as **${severityLine.replace(/^[^\w]+/, '').trim()}**. Testing was strictly limited to confirming the behavior without accessing, modifying, or storing other users' data.`
      : `Dinilai pada tingkat **${severityLine.replace(/^[^\w]+/, '').trim()}**. Pengujian dibatasi seminimal mungkin tanpa mengakses, mengubah, atau menyimpan data pengguna lain.`,
    '',
    `## 4. ${isEn ? 'Recommended Remediation' : 'Rekomendasi Perbaikan'}`,
    recFix,
    '',
    `## 5. ${isEn ? 'Good-Faith Disclosure Statement' : 'Pernyataan Itikad Baik'}`,
    isEn
      ? 'Submitted in good faith under responsible disclosure practices with no DoS, social engineering, or data exfiltration.'
      : 'Disampaikan dengan itikad baik mengikuti praktik responsible disclosure tanpa DoS, social engineering, maupun pengambilan data.',
    '',
  ].join('\n');

  const text = [
    `*${isEn ? 'RESPONSIBLE DISCLOSURE REPORT' : 'LAPORAN RESPONSIBLE DISCLOSURE'}*`,
    `ID: \`${reportId}\` | ${dateStr}`,
    `Target: *${target}* | Judul: *${title}*`,
    `Severity: ${severityLine}`,
    ...(vectorLine ? [`Vector: \`${vectorLine}\``] : []),
    ...(matchedCwe ? [`CWE: ${cweText}`] : []),
    '',
    `*1. ${isEn ? 'Summary' : 'Ringkasan'}:* ${summary || '-'}`,
    `*2. ${isEn ? 'Steps' : 'Langkah'}:* ${steps || '-'}`,
    `*3. ${isEn ? 'Remediation' : 'Mitigasi'}:* ${recFix}`,
  ].join('\n');

  return { text, markdown, fileName: `${reportId}_${safeSlug}.md` };
}

async function execute(ctx) {
  const out = createSender(ctx);
  const cmd = String(ctx.command || '').toLowerCase();
  const argSource = Array.isArray(ctx.args) && ctx.args.length
    ? ctx.args.join(' ')
    : (typeof ctx.text === 'string' ? ctx.text : '');
  const rawArgs = String(argSource)
    .replace(/^[./!#](?:vdp|bugbounty|cvss|sec)(?:\s+|$)/i, '')
    .trim();

  if (cmd === 'cvss') {
    if (!rawArgs) return out.text('Contoh: `.cvss CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H` atau `.cvss idor`');
    try {
      return out.text(formatCvssResult(calculateCvss31(rawArgs)));
    } catch (err) {
      return out.text(`⚠️ ${err.message}`);
    }
  }

  if (!rawArgs) {
    return out.text([
      '🛡️ *VDP & PASSIVE SECURITY AUDITOR v3*',
      '• `.vdp cek <domain>` — RFC 9116, TLS, redirect HTTP→HTTPS, scorecard header 0–100 & DNS hygiene',
      '• `.vdp header <domain> [stack]` — rincian header/CSP + config hardening',
      '• `.vdp fix <domain> [nginx|apache|caddy|express]` — kirim file config hardening siap pasang',
      '• `.vdp dns <domain>` — cek pasif `CAA`, `SPF`, `DMARC`',
      '• `.vdp cvss <vector|preset>` / `.vdp preset` — kalkulator CVSS v3.1',
      '• `.vdp cwe <kata>` — database CWE/OWASP & mitigasi offline',
      '• `.vdp gen <domain> <email> [policy_url]` — buat `security.txt`',
      '• `.vdp report <target> | <judul> | <cvss/preset> | <ringkasan> | <langkah> | <fix> [| en]`',
      '• `.vdp checklist` — checklist etis sebelum submit VDP',
    ].join('\n'));
  }

  const firstSpace = rawArgs.search(/\s/);
  const sub = (firstSpace === -1 ? rawArgs : rawArgs.slice(0, firstSpace)).toLowerCase();
  const rest = firstSpace === -1 ? '' : rawArgs.slice(firstSpace + 1).trim();

  try {
    if (['cek', 'sec', 'security', 'policy', 'audit'].includes(sub)) {
      const domain = normalizeDomain(rest);
      if (!domain) return out.text('Format: `.vdp cek example.com` (domain publik HTTPS valid).');
      const [secInfo, headerInfo, dnsInfo] = await Promise.all([
        lookupSecurityTxt(domain),
        inspectSiteHeaders(domain).catch((err) => ({ error: explainNetError(err) })),
        inspectDnsHygiene(domain).catch(() => null),
      ]);
      return out.text(formatSecurityFull(domain, secInfo, headerInfo, dnsInfo));
    }

    if (['header', 'headers', 'tls'].includes(sub)) {
      const parts = rest.split(/\s+/).filter(Boolean);
      const domain = normalizeDomain(parts[0]);
      const stack = parts[1] || 'nginx';
      if (!domain) return out.text('Format: `.vdp header example.com [nginx|apache|caddy|express]`');
      const info = await inspectSiteHeaders(domain);
      const built = formatHeaderOnly(domain, info, stack);
      return out.text(built.text);
    }

    if (['fix', 'hardening', 'harden'].includes(sub)) {
      const parts = rest.split(/\s+/).filter(Boolean);
      const domain = normalizeDomain(parts[0]);
      const stack = parts[1] || 'nginx';
      if (!domain) return out.text('Format: `.vdp fix example.com [nginx|apache|caddy|express]`');
      const snippet = buildHardeningSnippet(domain, stack);
      await out.text(`🔧 *Template Hardening (${snippet.stack}) — ${domain}*\n\`\`\`\n${snippet.code}\n\`\`\``);
      await out.file(Buffer.from(`${snippet.code}\n`, 'utf8'), snippet.fileName, 'text/plain', `Template hardening ${snippet.stack} untuk ${domain}`).catch(() => {});
      return;
    }

    if (['dns'].includes(sub)) {
      const domain = normalizeDomain(rest);
      if (!domain) return out.text('Format: `.vdp dns example.com`');
      const dnsInfo = await inspectDnsHygiene(domain);
      return out.text([`🌐 *DNS HYGIENE (PASIF) — ${domain}*`, ...formatDnsLines(dnsInfo)].join('\n'));
    }

    if (['cvss', 'skor', 'score'].includes(sub)) {
      if (!rest) return out.text('Contoh: `.vdp cvss sqli` atau `.vdp cvss CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H`');
      return out.text(formatCvssResult(calculateCvss31(rest)));
    }

    if (['preset', 'presets'].includes(sub)) {
      const list = Object.entries(CVSS_PRESETS).map(([key, v]) => {
        const calc = calculateCvss31(v.vector);
        return `• \`${key}\` — ${calc.icon} ${calc.score} (${calc.severity}) — ${v.label}`;
      });
      return out.text(['*📊 REFERENSI PRESET CVSS v3.1*', ...list, '', 'Pakai: `.vdp cvss idor`'].join('\n'));
    }

    if (['cwe', 'owasp', 'mitigasi'].includes(sub)) {
      if (!rest) {
        return out.text(`*📚 Daftar CWE Offline*\n${CWE_DB.map((c) => `• \`${c.id}\` — ${c.name}`).join('\n')}\n\nContoh: \`.vdp cwe idor\``);
      }
      const matches = findCweMatches(rest);
      if (!matches.length) return out.text(`❌ Tidak ada entri CWE untuk \`${rest}\`.`);
      return out.text(matches.slice(0, 3).map((c) => `*${c.id} — ${c.name}*\n• OWASP: ${c.owasp}\n• Mitigasi: ${c.fix}`).join('\n\n'));
    }

    if (['gen', 'buat', 'generate'].includes(sub)) {
      const parts = rest.split(/\s+/).filter(Boolean);
      const domain = normalizeDomain(parts[0]);
      const contact = parts[1];
      const policy = parts[2] || '';
      if (!domain || !contact) return out.text('Format: `.vdp gen namasitus.com security@namasitus.com [https://namasitus.com/policy]`');
      const content = generateSecurityTxt(domain, contact, policy);
      await out.text(`✅ *security.txt siap upload ke* \`https://${domain}/.well-known/security.txt\`:\n\`\`\`\n${content.trim()}\n\`\`\``);
      await out.file(Buffer.from(content, 'utf8'), 'security.txt', 'text/plain', `Upload ke /.well-known/security.txt (${domain})`).catch(() => {});
      return;
    }

    if (['report', 'laporan', 'draft'].includes(sub)) {
      const built = buildReport(rest);
      await out.text(built.text);
      if (built.markdown) {
        await out.file(Buffer.from(built.markdown, 'utf8'), built.fileName, 'text/markdown', `📄 Draf laporan Markdown (${built.fileName})`).catch(() => {});
      }
      return;
    }

    if (['checklist', 'etika', 'rules'].includes(sub)) {
      return out.text([
        '*✅ CHECKLIST SEBELUM SUBMIT VDP / BUG BOUNTY*',
        '1. Pastikan domain/aset masuk *in-scope* tertulis dan baca aturan *Safe Harbor*.',
        '2. Pengujian non-destruktif (tanpa DoS, spam, atau ubah data).',
        '3. Gunakan akun uji milik sendiri saat memvalidasi akses lintas pengguna.',
        '4. Ambil bukti seminimal mungkin — jangan simpan/sebar data pribadi.',
        '5. Tulis langkah reproduksi jelas, dampak nyata, dan skor CVSS jujur.',
        '6. Kirim lewat kanal resmi (`security.txt` / platform VDP).',
      ].join('\n'));
    }

    return out.text('Subperintah tidak dikenal. Ketik `.vdp` untuk daftar lengkap.');
  } catch (err) {
    return out.text(`⚠️ Gagal: ${explainNetError(err)}`);
  }
}

module.exports = {
  name: 'vdp',
  command: ['vdp', 'bugbounty', 'cvss', 'sec'],
  category: 'tools',
  execute,
  handler: execute,
  run: execute,
};
