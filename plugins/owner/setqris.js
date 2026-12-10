const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const path = require('path');

const execFileAsync = promisify(execFile);
const CONFIG_PATH = path.join(__dirname, 'vps_config.json');
const QRIS_IMG_BACKUP = path.join(__dirname, 'qris_merchant.png');

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    }
  } catch (_) {}
  return {
    activeProvider: 'bitlaunch',
    tokens: {},
    ownerNumbers: [],
    savedServers: [],
    pendingOrders: [],
    payment: {}
  };
}

function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), { mode: 0o600 });
}

function checkOwner(m, ctx = {}) {
  if (ctx.isOwner === true || ctx.isCreator === true || ctx.isSudo === true) return true;
  if (m?.key?.fromMe === true) return true;

  const sender = String(ctx.sender || m?.key?.participant || m?.participant || m?.key?.remoteJid || '');
  const senderNum = sender.replace(/[^0-9]/g, '');
  const cfg = loadConfig();

  if (senderNum && Array.isArray(cfg.ownerNumbers) && cfg.ownerNumbers.includes(senderNum)) {
    return true;
  }

  const globalOwners = []
    .concat(global.owner || [])
    .concat(global.owners || [])
    .map(v => String(Array.isArray(v) ? v[0] : v).replace(/[^0-9]/g, ''))
    .filter(Boolean);

  return Boolean(senderNum && globalOwners.includes(senderNum));
}

function parseEmvTags(payload) {
  let idx = 0;
  const tags = {};
  while (idx + 4 <= payload.length) {
    const tag = payload.slice(idx, idx + 2);
    const lenStr = payload.slice(idx + 2, idx + 4);
    if (!/^\d{2}$/.test(lenStr)) break;
    const len = parseInt(lenStr, 10);
    tags[tag] = payload.slice(idx + 4, idx + 4 + len);
    idx += 4 + len;
  }
  return tags;
}

function crc16Ccitt(str) {
  let crc = 0xFFFF;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
      crc &= 0xFFFF;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function convertStaticToDynamicQris(staticPayload, amount) {
  const cleanAmt = String(Math.round(Number(amount) || 0));
  if (!cleanAmt || cleanAmt === '0') return staticPayload;

  let body = staticPayload;
  const crcIdx = body.lastIndexOf('6304');
  if (crcIdx > 0) body = body.slice(0, crcIdx);

  body = body.replace(/^000201010211/, '000201010212');
  const tag54 = `54${String(cleanAmt.length).padStart(2, '0')}${cleanAmt}`;
  if (/54\d{2}\d+/.test(body)) {
    body = body.replace(/54\d{2}\d+/, tag54);
  } else if (body.includes('5802ID')) {
    body = body.replace('5802ID', `${tag54}5802ID`);
  } else {
    body += tag54;
  }

  const withCrcPrefix = `${body}6304`;
  return `${withCrcPrefix}${crc16Ccitt(withCrcPrefix)}`;
}

function toBufferFromMediaObj(mediaObj) {
  if (!mediaObj) return null;
  if (Buffer.isBuffer(mediaObj) && mediaObj.length > 200) return mediaObj;
  if (mediaObj instanceof Uint8Array && mediaObj.length > 200) return Buffer.from(mediaObj);

  if (typeof mediaObj === 'string') {
    if (mediaObj.startsWith('data:image/') && mediaObj.includes('base64,')) {
      return Buffer.from(mediaObj.split('base64,')[1], 'base64');
    }
    if (mediaObj.length < 300 && fs.existsSync(mediaObj)) {
      try {
        if (fs.statSync(mediaObj).isFile()) return fs.readFileSync(mediaObj);
      } catch (_) {}
    }
    if (mediaObj.length > 500) {
      try {
        const b = Buffer.from(mediaObj, 'base64');
        if (b.length > 200) return b;
      } catch (_) {}
    }
    return null;
  }

  if (typeof mediaObj === 'object') {
    const fields = ['buffer', 'data', 'imageBuffer', 'base64', 'file', 'path', 'filePath', 'media'];
    for (const k of fields) {
      if (mediaObj[k]) {
        const res = toBufferFromMediaObj(mediaObj[k]);
        if (res && res.length > 200) return res;
      }
    }
  }
  return null;
}

async function extractXeniusMedia(sock, m, ctx, jid) {
  // 1. Langsung dari properti media Rust/Bridge (m.media, sock._media, m.quoted.media)
  const directList = [
    m?.media,
    ctx?.media,
    sock?._media,
    m?.quoted?.media,
    ctx?.quoted?.media
  ];
  for (const item of directList) {
    const buf = toBufferFromMediaObj(item);
    if (buf) return buf;
  }

  // 2. Dari global.__xeniusMedia (penyimpanan media lintas-pesan Xenius Bridge)
  const store = global.__xeniusMedia;
  if (store && typeof store.get === 'function') {
    const chat = jid || m?.key?.remoteJid || '';
    const sender = m?.key?.participant || ctx?.sender || chat;
    const keysToTry = [
      `${chat}:${sender}`,
      chat,
      m?.quoted?.id,
      m?.quoted?.key?.id,
      m?.message?.extendedTextMessage?.contextInfo?.stanzaId
    ].filter(Boolean);

    for (const k of keysToTry) {
      const entry = store.get(k);
      if (entry) {
        const buf = toBufferFromMediaObj(entry.media || entry);
        if (buf) return buf;
      }
    }

    // Cek entry terbaru di store dalam 5 menit terakhir (untuk kasus reply foto sebelumnya)
    if (typeof store.entries === 'function') {
      let newestBuf = null;
      let newestTs = 0;
      for (const [k, entry] of store.entries()) {
        if (chat && !String(k).includes(chat)) continue;
        const ts = Number(entry?.ts || 0);
        if (Date.now() - ts < 300000 && ts >= newestTs) {
          const buf = toBufferFromMediaObj(entry?.media || entry);
          if (buf) {
            newestBuf = buf;
            newestTs = ts;
          }
        }
      }
      if (newestBuf) return newestBuf;
    }
  }

  // 3. Fallback method download bawaan m / quoted / Baileys
  for (const target of [m, ctx, m?.quoted, ctx?.quoted].filter(Boolean)) {
    if (typeof target.download === 'function') {
      try {
        const buf = await target.download();
        if (Buffer.isBuffer(buf) && buf.length > 200) return buf;
      } catch (_) {}
    }
  }

  const rawMsg = m?.message || ctx?.message || {};
  const ctxInfo = rawMsg.extendedTextMessage?.contextInfo || rawMsg.imageMessage?.contextInfo;
  const imgMsg = rawMsg.imageMessage || ctxInfo?.quotedMessage?.imageMessage;
  if (imgMsg) {
    for (const pkg of ['@whiskeysockets/baileys', 'baileys', '@adiwajshing/baileys']) {
      try {
        const baileys = require(pkg);
        if (typeof baileys.downloadContentFromMessage === 'function') {
          const stream = await baileys.downloadContentFromMessage(imgMsg, 'image');
          const chunks = [];
          for await (const chunk of stream) chunks.push(chunk);
          const buf = Buffer.concat(chunks);
          if (buf.length > 200) return buf;
        }
      } catch (_) {}
    }
  }

  return null;
}

async function decodeQrisFromBuffer(imgBuf) {
  const stamp = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const tmpImg = path.join(__dirname, `qris_in_${stamp}.jpg`);
  const decodeScript = path.join(__dirname, 'qris_decode.py');

  try {
    fs.writeFileSync(tmpImg, imgBuf);

    // 1. Decoder lokal Python (zbarimg / pyzbar / cv2)
    if (fs.existsSync(decodeScript)) {
      try {
        const { stdout } = await execFileAsync('python3', [decodeScript, tmpImg], { timeout: 12000 });
        const parsed = JSON.parse(stdout.trim() || '{}');
        if (parsed.ok && parsed.payload && parsed.payload.startsWith('000201')) {
          return parsed.payload;
        }
      } catch (_) {}
    }

    // 2. Fallback QR Reader API
    const fd = new FormData();
    fd.append('file', new Blob([imgBuf], { type: 'image/jpeg' }), 'qris.jpg');
    const res = await fetch('https://api.qrserver.com/v1/read-qr-code/', {
      method: 'POST',
      body: fd,
      signal: AbortSignal.timeout(15000)
    });
    if (res.ok) {
      const json = await res.json();
      const dataStr = json?.[0]?.symbol?.[0]?.data || '';
      if (dataStr.startsWith('000201')) {
        return dataStr.trim();
      }
    }
  } finally {
    if (fs.existsSync(tmpImg)) {
      try { fs.unlinkSync(tmpImg); } catch (_) {}
    }
  }

  return '';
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

  const stripCmd = (s) =>
    String(s)
      .replace(/^[.!/#]?(?:createvps|cvps|vps|buatvps)?\s*(?:setqris|set-qris|qrisset|qris)\b/i, '')
      .trim();

  let cleanQuery = '';
  if (rawArgs && rawArgs.length) {
    cleanQuery = stripCmd(rawArgs.join(' '));
  } else if (rawText) {
    cleanQuery = stripCmd(rawText);
  } else if (msgBody) {
    cleanQuery = stripCmd(msgBody);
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

module.exports = {
  name: 'setqris',
  aliases: ['set-qris', 'qrisset', 'qris'],
  alias: ['set-qris', 'qrisset', 'qris'],
  category: 'owner',
  description: 'Atur QRIS pembayaran bot cukup dengan mengirim/reply gambar QRIS atau string QRIS',
  desc: 'Atur QRIS pembayaran bot cukup dengan mengirim/reply gambar QRIS atau string QRIS',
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
      return sendText('⛔ Perintah *.setqris* hanya untuk Owner (ARYA FIRMANSYAH).');
    }

    const cfg = loadConfig();
    const senderNum = String(ctx.sender || m?.key?.participant || m?.key?.remoteJid || '').replace(/[^0-9]/g, '');
    if (senderNum && (!Array.isArray(cfg.ownerNumbers) || !cfg.ownerNumbers.includes(senderNum))) {
      cfg.ownerNumbers = [...(cfg.ownerNumbers || []), senderNum];
    }

    const sub = cleanQuery.split(/\s+/)[0]?.toLowerCase() || '';

    // Subcommand: cek / status
    if (['cek', 'status', 'info', 'lihat'].includes(sub)) {
      const payload = String(cfg.payment?.staticQris || cfg.payment?.static?.qris || '').trim();
      if (!payload) {
        return sendText(
          '📭 *Belum ada QRIS yang tersimpan.*\n\n' +
          'Kirim foto QRIS kamu dengan caption `.setqris`, atau reply foto QRIS dengan `.setqris`.'
        );
      }
      const tags = parseEmvTags(payload);
      const infoText =
        '✅ *QRIS AKTIF SAAT INI*\n\n' +
        `• *Gateway:* ${(cfg.payment?.activeGateway || 'static').toUpperCase()}\n` +
        `• *Merchant:* ${tags['59'] || cfg.payment?.static?.merchantName || '-'}\n` +
        `• *Kota:* ${tags['60'] || cfg.payment?.static?.merchantCity || '-'}\n` +
        `• *Payload:* \`${payload.slice(0, 28)}...${payload.slice(-10)}\``;

      if (fs.existsSync(QRIS_IMG_BACKUP)) {
        return sendImage(fs.readFileSync(QRIS_IMG_BACKUP), infoText);
      }
      return sendText(infoText);
    }

    // Subcommand: test <nominal>
    if (sub === 'test' || sub === 'tes') {
      const basePayload = String(cfg.payment?.staticQris || cfg.payment?.static?.qris || '').trim();
      if (!basePayload) {
        return sendText('⚠️ Set dulu QRIS kamu dengan mengirim/reply gambar QRIS memakai `.setqris`.');
      }
      const amount = Number(cleanQuery.split(/\s+/)[1]?.replace(/[^0-9]/g, '')) || 15000;
      const dynPayload = convertStaticToDynamicQris(basePayload, amount);
      const qrApiUrl = `https://api.qrserver.com/v1/create-qr-code/?size=600x600&margin=20&data=${encodeURIComponent(dynPayload)}`;
      try {
        const res = await fetch(qrApiUrl, { signal: AbortSignal.timeout(12000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const imgBuf = Buffer.from(await res.arrayBuffer());
        return sendImage(
          imgBuf,
          `🧪 *TES QRIS DINAMIS*\n• *Nominal:* Rp ${amount.toLocaleString('id-ID')}\n• *Merchant:* ${parseEmvTags(basePayload)['59'] || 'Merchant'}`
        );
      } catch (err) {
        return sendText(`❌ Gagal generate preview QRIS: ${err.message}`);
      }
    }

    // 1. Ekstrak gambar QRIS dari m.media / sock._media / global.__xeniusMedia
    const imgBuf = await extractXeniusMedia(sock, m, ctx, jid);
    if (imgBuf) {
      try {
        const payload = await decodeQrisFromBuffer(imgBuf);
        if (!payload) {
          return sendText(
            '❌ Gambar berhasil dibaca bot, tetapi kode QRIS di dalamnya tidak terdeteksi.\n' +
            'Pastikan foto QRIS tidak terpotong dan kotak QR terlihat jelas.'
          );
        }

        const tags = parseEmvTags(payload);
        fs.writeFileSync(QRIS_IMG_BACKUP, imgBuf);

        cfg.payment = cfg.payment || {};
        cfg.payment.activeGateway = 'static';
        cfg.payment.staticQris = payload;
        cfg.payment.static = {
          qris: payload,
          merchantName: tags['59'] || 'Merchant QRIS',
          merchantCity: tags['60'] || '',
          updatedAt: new Date().toISOString()
        };
        saveConfig(cfg);

        return sendText(
          '✅ *QRIS BERHASIL DIPASANG!*\n\n' +
          `• *Merchant:* ${tags['59'] || '-'}\n` +
          `• *Kota:* ${tags['60'] || '-'}\n` +
          `• *Tipe Asal:* QRIS ${tags['01'] === '12' ? 'Dinamis' : 'Statis'} (Auto-Nominal Aktif)\n` +
          '• *Gateway Aktif:* `STATIC QRIS`\n\n' +
          'Ketik `.setqris test 15000` atau `.createvps buy 1gb` untuk menguji pembayaran QRIS.'
        );
      } catch (err) {
        return sendText(`❌ Gagal memproses gambar QRIS: ${err.message}`);
      }
    }

    // 2. Cek string QRIS langsung (000201...)
    const qrisMatch = cleanQuery.match(/(000201[0-9A-Za-z._-]{30,})/);
    if (qrisMatch) {
      const payload = qrisMatch[1].trim();
      const tags = parseEmvTags(payload);

      cfg.payment = cfg.payment || {};
      cfg.payment.activeGateway = 'static';
      cfg.payment.staticQris = payload;
      cfg.payment.static = {
        qris: payload,
        merchantName: tags['59'] || 'Merchant QRIS',
        merchantCity: tags['60'] || '',
        updatedAt: new Date().toISOString()
      };
      saveConfig(cfg);

      return sendText(
        '✅ *STRING QRIS BERHASIL DISIMPAN!*\n\n' +
        `• *Merchant:* ${tags['59'] || '-'}\n` +
        `• *Kota:* ${tags['60'] || '-'}\n` +
        '• *Gateway Aktif:* `STATIC QRIS`'
      );
    }

    return sendText(
      '💳 *SET QRIS PEMBAYARAN BOT*\n\n' +
      'Pilih salah satu cara berikut:\n' +
      '1️⃣ *Kirim Foto QRIS Baru:*\n' +
      '   Kirim gambar QRIS dari galeri dengan caption `.setqris` (jangan di-forward tanpa caption).\n\n' +
      '2️⃣ *Tempel String QRIS:*\n' +
      '   `.setqris 000201010211...`\n\n' +
      '3️⃣ *Cek & Tes QRIS Aktif:*\n' +
      '   • `.setqris cek` — Lihat QRIS yang terpasang\n' +
      '   • `.setqris test 15000` — Tes QRIS dengan nominal otomatis'
    );
  }
};
