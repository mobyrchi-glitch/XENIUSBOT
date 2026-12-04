const http = require('http');
const config = require('./config');
const { handleMessage, plugins } = require('./handler');

const PORT = 8765;

function serializeContent(content) {
  if (!content || typeof content !== 'object') return null;
  const out = {};
  if (content.text) out.text = String(content.text);
  if (content.caption) out.caption = String(content.caption);
  if (content.mimetype) out.mimetype = content.mimetype;
  if (content.fileName) out.fileName = content.fileName;

  for (const mediaKey of ['image', 'video', 'audio', 'document', 'sticker']) {
    if (Buffer.isBuffer(content[mediaKey])) {
      out.mediaType = mediaKey;
      out.mediaBase64 = content[mediaKey].toString('base64');
    } else if (content[mediaKey]?.url) {
      out.mediaType = mediaKey;
      out.mediaUrl = content[mediaKey].url;
    }
  }
  return Object.keys(out).length ? out : null;
}

const server = http.createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/msg') {
    res.writeHead(404);
    return res.end('Not Found');
  }

  let raw = '';
  req.on('data', chunk => { raw += chunk; });
  req.on('end', async () => {
    try {
      const data = JSON.parse(raw || '{}');
      const replies = [];
      const botNumber = (config.pairingNumber || config.ownerNumber?.[0] || '').replace(/\D/g, '');

      const buildParticipants = () => {
        const list = Array.isArray(data.participants)
          ? data.participants.map((p) => ({
              id: p.id || p.lid || p.jid,
              jid: p.jid || "",
              lid: p.lid || "",
              admin: p.admin || (p.isAdmin ? "admin" : null),
            }))
          : [];
        if (data.sender && !list.some((p) => p.id === data.sender || p.jid === data.sender || p.lid === data.sender)) {
          list.push({
            id: data.sender,
            jid: data.sender.endsWith("@s.whatsapp.net") ? data.sender : "",
            lid: data.sender.endsWith("@lid") ? data.sender : "",
            admin: data.isAdmin ? "admin" : null,
          });
        }
        for (const p of list) {
          if (p.id === data.sender || p.jid === data.sender || p.lid === data.sender) {
            if (data.sender) p.id = data.sender;
            if (data.isAdmin) p.admin = p.admin || "admin";
          }
          if (
            (data.botJid && (p.id === data.botJid || p.jid === data.botJid)) ||
            (data.botLid && (p.id === data.botLid || p.lid === data.botLid))
          ) {
            if (data.isBotAdmin) p.admin = p.admin || "admin";
          }
        }
        if (data.isBotAdmin) {
          for (const bId of [data.botJid, data.botLid].filter(Boolean)) {
            if (!list.some((p) => p.id === bId)) {
              list.push({ id: bId, jid: bId.endsWith("@s.whatsapp.net") ? bId : "", lid: bId.endsWith("@lid") ? bId : "", admin: "admin" });
            }
          }
        }
        return list;
      };

      const fakeSock = {
        user: {
          id: data.botJid || `${botNumber}@s.whatsapp.net`,
          lid: data.botLid || ""
        },
        sendMessage: async (jid, content) => {
          const item = serializeContent(content);
          if (item) replies.push({ jid: jid || data.chat, ...item });
          return { key: { id: `py_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` } };
        },
        sendPresenceUpdate: async () => {},
        readMessages: async () => {},
        groupMetadata: async (jid) => ({
          id: jid || data.chat,
          subject: "Group",
          participants: buildParticipants()
        }),
        groupFetchAllParticipating: async () => ({
          [data.chat]: {
            id: data.chat,
            subject: "Group",
            participants: buildParticipants()
          }
        })
      };

      const fakeMsg = {
        key: {
          remoteJid: data.chat,
          fromMe: Boolean(data.fromMe),
          id: data.id || `in_${Date.now()}`,
          participant: data.sender
        },
        pushName: data.pushName || 'User',
        message: { conversation: data.text || '' }
      };

      await handleMessage(fakeSock, fakeMsg);

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, replies }));
    } catch (err) {
      console.error('[BRIDGE ERROR]', err.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message, replies: [] }));
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[XENIUS BRIDGE] Siap di http://127.0.0.1:${PORT} (${plugins.size} fitur aktif)`);
});
