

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

      global.__xeniusMedia = global.__xeniusMedia || new Map();
      const mediaKey = `${data.chat}:${data.sender || data.chat}`;
      if (data.media) {
        global.__xeniusMedia.set(mediaKey, { media: data.media, ts: Date.now() });
        global.__xeniusMedia.set(data.chat, { media: data.media, ts: Date.now() });
      } else {
        global.__xeniusMedia.delete(mediaKey);
      }

      const callPyAction = async (payload) => {
        const res = await fetch("http://127.0.0.1:8766/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json.ok === false) {
          throw new Error(json.error || "Gagal menjalankan aksi grup di WhatsApp.");
        }
        return json;
      };

      const buildParticipants = () => {
        const map = new Map();
        const upsert = (id, isAdm) => {
          if (!id) return;
          const prev = map.get(id);
          map.set(id, {
            id,
            jid: id.endsWith("@s.whatsapp.net") ? id : (prev?.jid || ""),
            lid: id.endsWith("@lid") ? id : (prev?.lid || ""),
            admin: (isAdm || prev?.admin) ? "admin" : null,
          });
        };
        if (Array.isArray(data.participants)) {
          for (const p of data.participants) {
            const isAdm = Boolean(p.admin || p.isAdmin);
            for (const id of [p.id, p.jid, p.lid, ...(p.allIds || [])]) upsert(id, isAdm);
          }
        }
        if (Array.isArray(data.adminIds)) {
          for (const id of data.adminIds) upsert(id, true);
        }
        if (data.sender) upsert(data.sender, Boolean(data.isAdmin));
        if (data.isBotAdmin) {
          upsert(`${botNumber}@s.whatsapp.net`, true);
          upsert(data.botJid, true);
          upsert(data.botLid, true);
        }
        return [...map.values()];
      };

      const fakeSock = {
        _media: data.media || null,
        user: {
          id: data.botJid || `${botNumber}@s.whatsapp.net`,
          lid: data.botLid || ""
        },
        sendMessage: async (jid, content) => {
          if (content && typeof content === "object" && content.delete) {
            await callPyAction({ action: "deleteMessage", jid: jid || data.chat, key: content.delete });
            return { key: content.delete };
          }
          if (content && typeof content === "object" && Buffer.isBuffer(content.sticker)) {
            replies.push({
              jid: jid || data.chat,
              mediaType: "sticker",
              mediaBase64: content.sticker.toString("base64"),
              audioBase64: Buffer.isBuffer(content.audio) ? content.audio.toString("base64") : "",
              audioSeconds: Number(content.seconds || 1),
              audioMimetype: content.mimetype || "audio/ogg; codecs=opus",
              packname: content.packname || "",
              author: content.author || ""
            });
            return { key: { id: `py_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` } };
          }
          if (content && typeof content === "object" && Buffer.isBuffer(content.image)) {
            replies.push({
              jid: jid || data.chat,
              mediaType: "image",
              mediaBase64: content.image.toString("base64"),
              caption: content.caption || ""
            });
            return { key: { id: `py_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` } };
          }
          if (content && typeof content === "object" && Buffer.isBuffer(content.document)) {
            replies.push({
              jid: jid || data.chat,
              mediaType: "document",
              mediaBase64: content.document.toString("base64"),
              fileName: content.fileName || "removebg.png",
              caption: content.caption || ""
            });
            return { key: { id: `py_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` } };
          }
          if (content && typeof content === "object" && Buffer.isBuffer(content.audio)) {
            replies.push({
              jid: jid || data.chat,
              mediaType: "audio",
              mediaBase64: content.audio.toString("base64"),
              ptt: Boolean(content.ptt)
            });
            return { key: { id: `py_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` } };
          }
          const item = serializeContent(content);
          if (item) replies.push({ jid: jid || data.chat, ...item });
          return { key: { id: `py_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` } };
        },
        sendPresenceUpdate: async () => {},
        readMessages: async () => {},
        groupSettingUpdate: async (jid, setting) => callPyAction({ action: "groupSettingUpdate", jid, setting }),
        groupParticipantsUpdate: async (jid, participants, operation) => callPyAction({ action: "groupParticipantsUpdate", jid, participants, operation }),
        groupUpdateSubject: async (jid, subject) => callPyAction({ action: "groupUpdateSubject", jid, subject }),
        groupUpdateDescription: async (jid, description) => callPyAction({ action: "groupUpdateDescription", jid, description }),
        groupInviteCode: async (jid) => {
          const r = await callPyAction({ action: "groupInviteCode", jid });
          return r.code || "";
        },
        groupRevokeInvite: async (jid) => {
          const r = await callPyAction({ action: "groupRevokeInvite", jid });
          return r.code || "";
        },
        groupLeave: async (jid) => callPyAction({ action: "groupLeave", jid }),
        groupToggleEphemeral: async () => {},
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
