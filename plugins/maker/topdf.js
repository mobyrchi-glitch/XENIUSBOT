const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const path = require('path');

const execFileAsync = promisify(execFile);
const QUEUE_BASE_DIR = path.join(__dirname, '.topdf_queue');
const PY_SCRIPT = path.join(__dirname, 'img_to_pdf.py');
const QUEUE_TTL_MS = 30 * 60 * 1000; // 30 menit

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function getUserQueueDir(userId) {
  const safeId = String(userId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  const dir = path.join(QUEUE_BASE_DIR, safeId);
  ensureDir(dir);

  // Bersihkan file lama > 30 menit
  try {
    const now = Date.now();
    for (const f of fs.readdirSync(dir)) {
      const fp = path.join(dir, f);
      const st = fs.statSync(fp);
      if (now - st.mtimeMs > QUEUE_TTL_MS) fs.unlinkSync(fp);
    }
  } catch (_) {}

  return dir;
}

function listQueuedImages(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f))
    .sort()
    .map(f => path.join(dir, f));
}

function clearQueueDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir)) {
    try { fs.unlinkSync(path.join(dir, f)); } catch (_) {}
  }
}

function sanitizeFileName(rawName) {
  const cleaned = String(rawName || '')
    .replace(/\.pdf$/i, '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (cleaned) return cleaned.slice(0, 50);
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  return `Xenius_PDF_${stamp}`;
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
        if (buf) {
          store.delete(k);
          return buf;
        }
      }
    }
  }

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
      .replace(/^[.!/#]?(?:topdf|img2pdf|jpg2pdf|gabungpdf|fotopdf|pdf)\b/i, '')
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

  const sender =
    ctx.sender ||
    m?.key?.participant ||
    m?.participant ||
    jid ||
    'default';

  const replyFn =
    (typeof ctx.reply === 'function' && ctx.reply.bind(ctx)) ||
    (m && typeof m.reply === 'function' && m.reply.bind(m)) ||
    null;

  return { sock, m, ctx, jid, sender, replyFn, cleanQuery };
}

module.exports = {
  name: 'topdf',
  aliases: ['img2pdf', 'jpg2pdf', 'gabungpdf', 'fotopdf', 'pdf'],
  alias: ['img2pdf', 'jpg2pdf', 'gabungpdf', 'fotopdf', 'pdf'],
  category: 'maker',
  description: 'Gabungkan 2 atau lebih foto (JPG/PNG) menjadi 1 file PDF',
  desc: 'Gabungkan 2 atau lebih foto (JPG/PNG) menjadi 1 file PDF',
  async execute(...callArgs) {
    const { sock, m, ctx, jid, sender, replyFn, cleanQuery } = resolveInvocation(callArgs);

    const sendText = async (text) => {
      if (replyFn) return replyFn(text);
      if (sock && typeof sock.sendMessage === 'function' && jid) {
        return sock.sendMessage(jid, { text }, m?.key ? { quoted: m } : {});
      }
    };

    const sendPdf = async (pdfPath, fileName, caption) => {
      const pdfBuf = fs.readFileSync(pdfPath);
      if (sock && typeof sock.sendMessage === 'function' && jid) {
        try {
          return await sock.sendMessage(
            jid,
            {
              document: pdfBuf,
              mimetype: 'application/pdf',
              fileName,
              caption
            },
            m?.key ? { quoted: m } : {}
          );
        } catch (_) {}
      }

      try {
        const res = await fetch('http://127.0.0.1:8766/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sendDocument',
            jid,
            documentBase64: pdfBuf.toString('base64'),
            base64: pdfBuf.toString('base64'),
            filePath: pdfPath,
            fileName,
            mimetype: 'application/pdf',
            caption
          })
        });
        if (res.ok) return;
      } catch (_) {}

      return sendText('❌ Gagal mengirim file PDF ke WhatsApp.');
    };

    const queueDir = getUserQueueDir(`${jid}_${sender}`);
    const tokens = cleanQuery.split(/\s+/).filter(Boolean);
    const sub = (tokens[0] || '').toLowerCase();

    // 1. Reset / hapus antrean foto
    if (['reset', 'hapus', 'clear', 'batal'].includes(sub)) {
      clearQueueDir(queueDir);
      return sendText('🗑️ Antrean foto PDF berhasil dikosongkan.');
    }

    // 2. Cek status antrean foto
    if (['cek', 'list', 'status', 'info'].includes(sub)) {
      const queued = listQueuedImages(queueDir);
      if (!queued.length) {
        return sendText(
          '📭 *Antrean foto PDF masih kosong.*\n\n' +
          'Kirim foto ke-1 dengan caption `.topdf`, lalu kirim foto ke-2 dengan caption `.topdf jadi`.'
        );
      }
      return sendText(
        `📑 *ANTREAN FOTO PDF SAAT INI*\n` +
        `• *Jumlah Foto:* ${queued.length} halaman siap digabung\n\n` +
        'Ketik `.topdf jadi [nama_file]` untuk menggabungkan sekarang, atau kirim foto lagi dengan caption `.topdf`.'
      );
    }

    const imgBuf = await extractXeniusMedia(sock, m, ctx, jid);

    // 3. Mode 1 foto langsung jadi PDF (.topdf single [nama_file] atau .topdf 1 [nama_file])
    if (['single', '1', 'satu'].includes(sub)) {
      if (!imgBuf) {
        return sendText('⚠️ Kirim atau reply 1 foto dengan caption `.topdf single nama_file`.');
      }
      const customName = sanitizeFileName(tokens.slice(1).join(' '));
      const tmpImg = path.join(queueDir, `single_${Date.now()}.jpg`);
      const outPdf = path.join(queueDir, `${customName}.pdf`);
      try {
        fs.writeFileSync(tmpImg, imgBuf);
        const { stdout } = await execFileAsync('python3', [PY_SCRIPT, outPdf, tmpImg], { timeout: 20000 });
        const res = JSON.parse(stdout.trim() || '{}');
        if (!res.ok) throw new Error(res.error || 'Gagal membuat PDF');

        const sizeKb = (res.size_bytes / 1024).toFixed(1);
        await sendPdf(
          outPdf,
          `${customName}.pdf`,
          `📄 *PDF BERHASIL DIBUAT*\n• *Nama File:* \`${customName}.pdf\`\n• *Halaman:* 1 halaman\n• *Ukuran:* ${sizeKb} KB`
        );
      } catch (err) {
        await sendText(`❌ Gagal mengubah foto ke PDF: ${err.message}`);
      } finally {
        try { fs.unlinkSync(tmpImg); } catch (_) {}
        try { fs.unlinkSync(outPdf); } catch (_) {}
      }
      return;
    }

    // 4. Gabungkan antrean menjadi PDF (.topdf jadi [nama_file] / .topdf done / .topdf selesai)
    if (['jadi', 'done', 'buat', 'selesai', 'gabung', 'gas'].includes(sub)) {
      if (imgBuf) {
        const nextIdx = String(listQueuedImages(queueDir).length + 1).padStart(3, '0');
        fs.writeFileSync(path.join(queueDir, `${nextIdx}_${Date.now()}.jpg`), imgBuf);
      }

      const queued = listQueuedImages(queueDir);
      if (!queued.length) {
        return sendText(
          '⚠️ Belum ada foto yang dikumpulkan.\n' +
          'Kirim foto ke-1 dengan caption `.topdf`, lalu kirim foto ke-2 dengan caption `.topdf jadi`.'
        );
      }

      const customName = sanitizeFileName(tokens.slice(1).join(' '));
      const outPdf = path.join(queueDir, `${customName}.pdf`);

      try {
        const { stdout } = await execFileAsync('python3', [PY_SCRIPT, outPdf, ...queued], { timeout: 30000 });
        const res = JSON.parse(stdout.trim() || '{}');
        if (!res.ok) throw new Error(res.error || 'Gagal menggabungkan PDF');

        const sizeKb = (res.size_bytes / 1024).toFixed(1);
        await sendPdf(
          outPdf,
          `${customName}.pdf`,
          `📄 *PDF GABUNGAN SELESAI*\n` +
          `• *Nama File:* \`${customName}.pdf\`\n` +
          `• *Total Halaman:* ${res.pages} foto\n` +
          `• *Ukuran:* ${sizeKb} KB`
        );
        clearQueueDir(queueDir);
      } catch (err) {
        await sendText(`❌ Gagal membuat PDF: ${err.message}`);
      } finally {
        try { fs.unlinkSync(outPdf); } catch (_) {}
      }
      return;
    }

    // 5. Tambahkan foto ke antrean (.topdf saat kirim/reply gambar)
    if (imgBuf) {
      const nextNum = listQueuedImages(queueDir).length + 1;
      const nextIdx = String(nextNum).padStart(3, '0');
      fs.writeFileSync(path.join(queueDir, `${nextIdx}_${Date.now()}.jpg`), imgBuf);

      return sendText(
        `✅ *Foto #${nextNum} tersimpan di antrean PDF!*\n\n` +
        '• Kirim foto berikutnya dengan caption `.topdf` _(atau langsung `.topdf jadi nama_file` pada foto terakhir)_.\n' +
        '• Jika semua foto sudah masuk, ketik `.topdf jadi`.'
      );
    }

    // 6. Panduan penggunaan
    const currentCount = listQueuedImages(queueDir).length;
    return sendText(
      '📄 *GABUNG FOTO KE PDF (JPG/PNG → PDF)*\n\n' +
      `• *Antrean Aktif:* ${currentCount} foto\n\n` +
      '*Cara Menggabungkan 2 Foto (atau Lebih):*\n' +
      '1️⃣ Kirim **Foto ke-1** dengan caption `.topdf` _(atau reply foto dengan `.topdf`)_\n' +
      '2️⃣ Kirim **Foto ke-2** dengan caption `.topdf jadi nama_file`\n' +
      '   _(Atau kirim `.topdf` dulu untuk menambah foto ke-3, ke-4, lalu ketik `.topdf jadi`)_\n\n' +
      '*Perintah Lainnya:*\n' +
      '• `.topdf single nama_file` — Ubah 1 foto langsung jadi PDF\n' +
      '• `.topdf cek` — Lihat jumlah foto di antrean\n' +
      '• `.topdf reset` — Hapus antrean foto'
    );
  }
};
