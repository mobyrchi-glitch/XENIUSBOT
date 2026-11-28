const fs = require('fs');
const path = require('path');
const config = require('./config');
const { db, settings, saveDB, getUser, getGroup } = require('./lib/database');
const { ms2time, jidNum } = require('./lib/utils');

const plugins = new Map();
const aliasMap = new Map();
const hooks = [];
const cooldowns = new Map();
const errors = [];
const botSentIds = new Set();

function wrapSockSend(sock) {
  if (!sock || sock._xeniusSendWrapped) return;
  const origSend = sock.sendMessage.bind(sock);
  sock.sendMessage = async (...args) => {
    const res = await origSend(...args);
    const id = res?.key?.id;
    if (id) {
      botSentIds.add(id);
      setTimeout(() => botSentIds.delete(id), 60000);
    }
    return res;
  };
  sock._xeniusSendWrapped = true;
}

function registerOne(mod, cat) {
  if (!mod) return;
  if (typeof mod.before === 'function') hooks.push({ fn: mod.before, name: mod.name || cat });
  if (!mod.name || typeof mod.execute !== 'function') return;
  const name = mod.name.toLowerCase();
  mod.category = (mod.category || cat).toLowerCase();
  if (plugins.has(name)) console.warn(`[XENIUS] Perintah ganda diabaikan: ${name}`);
  else plugins.set(name, mod);
  for (const a of mod.aliases || []) {
    const al = a.toLowerCase();
    if (!aliasMap.has(al) && !plugins.has(al)) aliasMap.set(al, name);
  }
}

function loadPlugins(dir = path.join(__dirname, 'plugins')) {
  plugins.clear(); aliasMap.clear(); hooks.length = 0;
  if (!fs.existsSync(dir)) return plugins;
  for (const cat of fs.readdirSync(dir)) {
    const catPath = path.join(dir, cat);
    if (!fs.statSync(catPath).isDirectory()) continue;
    for (const file of fs.readdirSync(catPath).filter(f => f.endsWith('.js'))) {
      const fullPath = path.join(catPath, file);
      try {
        delete require.cache[require.resolve(fullPath)];
        const mod = require(fullPath);
        if (Array.isArray(mod)) { mod.forEach(x => registerOne(x, cat)); if (typeof mod.before === 'function') registerOne({ before: mod.before, name: `${cat}/${file}` }, cat); }
        else if (mod && Array.isArray(mod.commands)) { mod.commands.forEach(x => registerOne(x, cat)); if (mod.before) registerOne({ before: mod.before, name: `${cat}/${file}` }, cat); }
        else registerOne(mod, cat);
      } catch (err) {
        console.error(`[XENIUS] Gagal memuat ${cat}/${file}:`, err.message);
      }
    }
  }
  return plugins;
}
loadPlugins();

function extractText(message) {
  if (!message) return "";
  const inner =
    message.ephemeralMessage?.message ||
    message.viewOnceMessage?.message ||
    message.viewOnceMessageV2?.message ||
    message.viewOnceMessageV2Extension?.message ||
    message.documentWithCaptionMessage?.message ||
    message.deviceSentMessage?.message ||
    message.editedMessage?.message?.protocolMessage?.editedMessage;
  if (inner) return extractText(inner);
  return (
    message.conversation ||
    message.extendedTextMessage?.text ||
    message.imageMessage?.caption ||
    message.videoMessage?.caption ||
    message.documentMessage?.caption ||
    message.buttonsResponseMessage?.selectedButtonId ||
    message.listResponseMessage?.singleSelectReply?.selectedRowId ||
    message.templateButtonReplyMessage?.selectedId ||
    ""
  );
}

function findPlugin(command) {
  return plugins.get(command) || plugins.get(aliasMap.get(command));
}

async function groupInfo(sock, chat, sender) {
  const meta = await sock.groupMetadata(chat);
  const me = jidNum(sock.user?.id);
  const isAdminJid = jid => { const p = meta.participants.find(x => jidNum(x.id) === jidNum(jid)); return Boolean(p && (p.admin === 'admin' || p.admin === 'superadmin')); };
  return { meta, isAdmin: isAdminJid(sender), isBotAdmin: isAdminJid(me + '@s.whatsapp.net') };
}

async function handleMessage(sock, m) {
  try {
    wrapSockSend(sock);
    if (!m.message) return;
    if (m.key?.id && botSentIds.has(m.key.id)) return;
    const chat = m.key.remoteJid;
    if (!chat || chat === 'status@broadcast') return;
    const isGroup = chat.endsWith('@g.us');
    const isSelf = Boolean(m.key.fromMe);
    const sender = isSelf
      ? (jidNum(sock.user?.id) ? `${jidNum(sock.user.id)}@s.whatsapp.net` : (isGroup ? (m.key.participant || chat) : chat))
      : (isGroup ? (m.key.participant || chat) : chat);
    const senderNumber = jidNum(sender).replace(/[^0-9]/g, '');
    const isOwner = isSelf || config.ownerNumber.includes(senderNumber) || (settings.extraOwners || []).includes(senderNumber);
    m.chat = chat; m.sender = sender; m.isGroup = isGroup;

    if (settings.banned[sender] && !isOwner) return;
    if (!settings.publicMode && !isOwner) return;
    if (isGroup && settings.bannedGroups[chat] && !isOwner) return;
    if (settings.autoRead) sock.readMessages([m.key]).catch(() => {});

    const body = extractText(m.message).trim();

    for (const h of hooks) {
      try {
        const consumed = await h.fn({ sock, m, body, isGroup, isOwner, sender, chat });
        if (consumed) return;
      } catch (e) { console.error('[HOOK ERROR]', h.name, e.message); }
    }

    if (!body) return;
    const usedPrefix = config.prefixes.find(p => body.startsWith(p));
    if (!usedPrefix) return;
    const parts = body.slice(usedPrefix.length).trim().split(/\s+/);
    const command = (parts.shift() || '').toLowerCase();
    const args = parts;
    const text = args.join(' ');
    const rawText = body.slice(usedPrefix.length).trim().replace(/^\S+[ \t]*/, '');
    if (!command) return;

    const plugin = findPlugin(command);
    if (!plugin) return;

    const send = (t, extra = {}) => sock.sendMessage(chat, { text: t, ...extra }, { quoted: m });
    const reply = send;

    if ((settings.disabled || []).includes(plugin.name) && !isOwner) return send(`⛔ Perintah *${plugin.name}* sedang dinonaktifkan oleh Owner.`);
    if (plugin.ownerOnly && !isOwner) return send(`⛔ Perintah *${usedPrefix}${command}* hanya untuk Owner (${config.ownerName}).`);
    if (plugin.groupOnly && !isGroup) return send(`⚠️ Perintah *${usedPrefix}${command}* hanya berlaku di grup.`);
    if (plugin.privateOnly && isGroup) return send(`⚠️ Perintah *${usedPrefix}${command}* hanya bisa dipakai di chat pribadi.`);

    let groupMetadata = null, isAdmin = false, isBotAdmin = false;
    if (isGroup && (plugin.adminOnly || plugin.botAdmin || plugin.needsMeta)) {
      const gi = await groupInfo(sock, chat, sender);
      groupMetadata = gi.meta; isAdmin = gi.isAdmin; isBotAdmin = gi.isBotAdmin;
      if (plugin.adminOnly && !isAdmin && !isOwner) return send(`⛔ Perintah *${usedPrefix}${command}* hanya untuk Admin Grup.`);
      if (plugin.botAdmin && !isBotAdmin) return send('⚠️ Jadikan bot sebagai *admin grup* dulu agar perintah ini bisa dipakai.');
    }

    if (plugin.cooldown) {
      const key = `${sender}:${plugin.name}`;
      const left = (cooldowns.get(key) || 0) - Date.now();
      if (left > 0) return send(`⏳ Tunggu *${ms2time(left)}* lagi untuk memakai *${usedPrefix}${plugin.name}*.`);
      cooldowns.set(key, Date.now() + plugin.cooldown * 1000);
    }

    const user = getUser(sender);
    if (m.pushName) user.name = m.pushName;
    user.xp += 10;
    while (user.xp >= user.level * 500) { user.xp -= user.level * 500; user.level += 1; }
    db.stats.totalCommands = (db.stats.totalCommands || 0) + 1;
    db.stats.cmd = db.stats.cmd || {}; db.stats.cmd[plugin.name] = (db.stats.cmd[plugin.name] || 0) + 1;
    if (settings.autoTyping) sock.sendPresenceUpdate('composing', chat).catch(() => {});
    saveDB();

    await plugin.execute({ sock, m, args, text, rawText, command, prefix: usedPrefix, isOwner, isGroup, isAdmin, isBotAdmin, groupMetadata, plugins, user, reply, send, settings, db });
  } catch (err) {
    console.error('[XENIUS HANDLER ERROR]', err);
    errors.push({ at: Date.now(), msg: String(err.stack || err).slice(0, 600) }); if (errors.length > 20) errors.shift();
    try { await sock.sendMessage(m.key.remoteJid, { text: '⚠️ Terjadi kesalahan saat menjalankan perintah. Owner sudah dapat melihat lognya (.lasterror).' }, { quoted: m }); } catch (_) {}
  }
}

async function handleGroupUpdate(sock, ev) {
  try {
    const g = getGroup(ev.id);
    const meta = await sock.groupMetadata(ev.id).catch(() => null);
    for (const p of ev.participants) {
      const jid = typeof p === 'string' ? p : p.id;
      const tagText = `@${jidNum(jid)}`;
      const gname = meta?.subject || 'grup ini';
      if (ev.action === 'add' && g.welcome) {
        const t = (g.welcomeText || 'Selamat datang @user di *@group*! 🎉\nBaca aturan dengan mengetik .rules').replace(/@user/g, tagText).replace(/@group/g, gname);
        await sock.sendMessage(ev.id, { text: t, mentions: [jid] });
      } else if (ev.action === 'remove' && g.goodbye) {
        const t = (g.goodbyeText || 'Sampai jumpa @user 👋').replace(/@user/g, tagText).replace(/@group/g, gname);
        await sock.sendMessage(ev.id, { text: t, mentions: [jid] });
      }
    }
  } catch (e) { console.error('[GROUP UPDATE]', e.message); }
}

module.exports = { errors, plugins, aliasMap, loadPlugins, handleMessage, handleGroupUpdate, findPlugin };
