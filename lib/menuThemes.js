
async function sendAnimatedFloatingDock(chatJid, userName, uptimeStr, bodyAfterHeader, fallbackReply) {
  const cleanName = String(userName || "User").slice(0, 18);
  const cleanUp = String(uptimeStr || "-").slice(0, 18);
  const buildFrame = (icon, bar, pct, tag, line2) => [
    `${icon} *XENIUS FLOATING DOCK [V19]*`,
    `╭────────────────────────╮`,
    `│ ${bar} ${pct} [${tag}] │`,
    `│ ${line2.padEnd(22, " ")} │`,
    `╰────────────────────────╯`
  ].join("\n");

  const frames = [
    buildFrame("◐", "▱▱▱▱▱▱▱▱▱▱", " 25%", "BOOT", "▸ Memuat modul dock..."),
    buildFrame("◓", "▰▰▰▰▰▱▱▱▱▱", " 60%", "SYNC", "▸ Menyinkronkan sesi.."),
    buildFrame("◑", "▰▰▰▰▰▰▰▰▰▰", "100%", "LIVE", `⚡ ${cleanName}`.slice(0, 22))
  ];

  const finalHeader = [
    `◉ *XENIUS FLOATING DOCK [V19]*`,
    `╭────────────────────────╮`,
    `│ 👤 ${cleanName.padEnd(19, " ")} │`,
    `│ ⚡ ${cleanUp.padEnd(19, " ")} │`,
    `│ 💠 Status : ONLINE 🟢  │`,
    `╰────────────────────────╯`
  ].join("\n");

  const finalFullText = bodyAfterHeader
    ? `${finalHeader}\n${bodyAfterHeader}`
    : finalHeader;

  try {
    const r0 = await fetch("http://127.0.0.1:8766/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "sendText", jid: chatJid, text: frames[0] })
    });
    const j0 = await r0.json().catch(() => ({}));
    if (!r0.ok || !j0.ok || !j0.id) {
      return await fallbackReply(finalFullText);
    }

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let i = 1; i < frames.length; i++) {
      await sleep(420);
      await fetch("http://127.0.0.1:8766/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "editText", jid: chatJid, id: j0.id, text: frames[i] })
      }).catch(() => {});
    }

    await sleep(420);
    await fetch("http://127.0.0.1:8766/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "editText", jid: chatJid, id: j0.id, text: finalFullText })
    });
  } catch {
    return await fallbackReply(finalFullText);
  }
}

const os = require('os');
const moment = require('moment-timezone');
const config = require('../config');
const { getXeniusBanner, getXeniusThumb, buildXeniusAdReply } = require('./assetLoader');

const MENU_VARIANTS = {
  v1:  { id: 'v1',  name: 'Xenius Quantum Banner',     mode: 'image',    desc: 'Banner HD Xenius AI dengan bingkai geometris neon & daftar kategori bersih' },
  v2:  { id: 'v2',  name: 'Xenius Verified Pulse',     mode: 'adreply',  desc: 'Kartu terverifikasi dengan telemetri sistem langsung & thumbnail Xenius' },
  v3:  { id: 'v3',  name: 'Xenius Hexagon Matrix',     mode: 'image',    desc: 'Grid modul berbentuk heksagon (⬡) dengan kode warna kategori' },
  v4:  { id: 'v4',  name: 'Xenius Interactive List',   mode: 'list',     desc: 'Menu interaktif dropdown kategori + tombol cepat Xenius AI' },
  v5:  { id: 'v5',  name: 'Xenius Executive Document', mode: 'document', desc: 'Tampilan dokumen lebar ber-thumbnail Xenius dengan lembar status' },
  v6:  { id: 'v6',  name: 'Xenius Cyber Rail',         mode: 'adreply',  desc: 'Garis rel vertikal neon (┃ ⚡) yang rapi dan mudah dibaca di layar HP' },
  v7:  { id: 'v7',  name: 'Xenius Void Minimalist',    mode: 'text',     desc: 'Tampilan ultra-ringkas dark mode tanpa hiasan berlebihan' },
  v8:  { id: 'v8',  name: 'Xenius Neural Telemetry',   mode: 'image',    desc: 'Dasbor diagnostik AI dengan indikator RAM, CPU, Latensi & Uptime' },
  v9:  { id: 'v9',  name: 'Xenius Neon Pill Cards',    mode: 'adreply',  desc: 'Kartu modul terpisah tiap kategori dengan panduan singkat' },
  v10: { id: 'v10', name: 'Xenius Directory Tree',     mode: 'adreply',  desc: 'Struktur pohon direktori sistem (├── / └──) untuk seluruh plugin' },
  v11: { id: 'v11', name: 'Xenius Sovereign Crest',    mode: 'image',    desc: 'Bingkai mahkota Cyber-Violet dengan sorotan status Owner & Pengguna' },
  v12: { id: 'v12', name: 'Xenius Glass Stream',       mode: 'adreply',  desc: 'Tata letak lapang bergaya glassmorphism dengan ikon berlian (❖)' },
  v13: { id: 'v13', name: 'Xenius Tactical HUD',       mode: 'image',    desc: 'Antarmuka kokpit HUD dengan bracket status [SYS] [NET] [CORE]' },
  v14: { id: 'v14', name: 'Xenius Module Showcase',    mode: 'buttons',  desc: 'Etalase fitur unggulan Xenius AI dengan tombol navigasi cepat' },
  v15: { id: 'v15', name: 'Xenius Hyperlink Index',    mode: 'adreply',  desc: 'Indeks perintah terurut dengan legenda prefix & filter kategori' },
  v16: { id: 'v16', name: 'Xenius Prism Spectrum',     mode: 'image',    desc: 'Pemisah spektrum gradien (▰▱) dengan sorotan modul aktif' },
  v17: { id: 'v17', name: 'Xenius Citadel Vault',      mode: 'adreply',  desc: 'Bingkai keamanan berlapis untuk manajemen grup & utilitas penuh' },
  v18: { id: 'v18', name: 'Xenius Omni Terminal',      mode: 'image',    desc: 'Konsol CLI Linux/Termux (root@xenius-ai:~#) dengan spesifikasi sistem' },
  v19: { id: 'v19', name: 'Xenius Floating Dock',      mode: 'buttons',  desc: 'Navigasi dock melayang modern dengan bilah pintasan bawah interaktif' }
};

function formatUptime(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const parts = [];
  if (d) parts.push(`${d}h`);
  if (h) parts.push(`${h}j`);
  if (m) parts.push(`${m}m`);
  parts.push(`${s}d`);
  return parts.join(' ');
}

function getTelemetry() {
  const now = moment().tz('Asia/Makassar');
  const usedMem = ((os.totalmem() - os.freemem()) / 1024 / 1024).toFixed(0);
  const totalMem = (os.totalmem() / 1024 / 1024).toFixed(0);
  return {
    date: now.format('DD MMM YYYY'),
    time: now.format('HH:mm:ss') + ' WITA',
    uptime: formatUptime(process.uptime()),
    ram: `${usedMem}/${totalMem} MB`,
    platform: `${os.platform()}-${os.arch()}`
  };
}

function renderCategories(grouped, style, prefix) {
  const entries = Object.entries(grouped);
  return entries.map(([cat, cmds]) => {
    const title = cat.toUpperCase();
    const list = cmds.map(c => `${prefix}${c}`);
    switch (style) {
      case 'hex':
        return `╭─⬡ *${title}* (${cmds.length})\n` +
               list.map(c => `│ ◈ \`${c}\``).join('\n') +
               `\n╰───────────────⬡`;
      case 'rail':
        return `┃ ⚡ *${title}*\n` +
               list.map(c => `┃   › ${c}`).join('\n');
      case 'minimal':
        return `*${title}*\n` + list.map(c => `• ${c}`).join('  ');
      case 'pill':
        return `┌──〔 *${title}* 〕──┐\n` +
               list.map(c => `  ✦ ${c}`).join('\n') +
               `\n└──────────────────┘`;
      case 'tree':
        return `📂 *${title}*\n` +
               list.map((c, idx) => `${idx === list.length - 1 ? '└──' : '├──'} ${c}`).join('\n');
      case 'hud':
        return `[MODULE :: ${title}]\n` +
               list.map(c => `  ▸ ${c}`).join('\n');
      case 'terminal':
        return `$ ls ./xenius/${cat.toLowerCase()}/\n` +
               `  ${list.join('   ')}`;
      case 'vault':
        return `╔══❖ *${title}* ❖══╗\n` +
               list.map(c => `║ ⟐ ${c}`).join('\n') +
               `\n╚═══════════════════╝`;
      default:
        return `◈ *${title}*\n` +
               list.map(c => `  • ${c}`).join('\n');
    }
  }).join('\n\n');
}

function buildMenuPayload(variantId, ctx) {
  const id = MENU_VARIANTS[variantId] ? variantId : 'v1';
  const meta = MENU_VARIANTS[id];
  const tel = getTelemetry();
  const { pushName, user, grouped, prefix, totalCmds } = ctx;
  const headerInfo = {
    bot: config.botName,
    owner: config.ownerName,
    user: pushName || 'Explorer',
    level: user.level,
    coins: user.coins
  };

  let bodyText = '';

  switch (id) {
    case 'v1':
      bodyText = [
        `⬡ *${headerInfo.bot}* — _Quantum Dashboard [V1]_`,
        `▰▱▰▱▰▱▰▱▰▱▰▱▰▱▰▱▰▱`,
        `👤 *Pengguna:* ${headerInfo.user} (Lv.${headerInfo.level})`,
        `👑 *Owner:* ${headerInfo.owner}`,
        `⚡ *Aktif:* ${tel.uptime} • *Fitur:* ${totalCmds}`,
        `🎨 *Tema:* ${id.toUpperCase()} (${meta.name})`,
        `▰▱▰▱▰▱▰▱▰▱▰▱▰▱▰▱▰▱`,
        '',
        renderCategories(grouped, 'default', prefix),
        '',
        `_Ganti tampilan: ${prefix}setmenu v1 - v19_`
      ].join('\n');
      break;

    case 'v2':
      bodyText = [
        `☑️ *${headerInfo.bot} OFFICIAL SYSTEM [V2]*`,
        `━━━━━━━━━━━━━━━━━━━━━━`,
        `• *Klien*   : ${headerInfo.user}`,
        `• *Koin*    : ${headerInfo.coins} X-Coin`,
        `• *Memori*  : ${tel.ram}`,
        `• *Waktu*   : ${tel.time}`,
        `━━━━━━━━━━━━━━━━━━━━━━`,
        '',
        renderCategories(grouped, 'rail', prefix)
      ].join('\n');
      break;

    case 'v3':
      bodyText = [
        `╭═══⬡ *XENIUS HEXAGON MATRIX [V3]* ⬡═══╮`,
        `│ Operator : ${headerInfo.user}`,
        `│ Arsitek  : ${headerInfo.owner}`,
        `│ Uptime   : ${tel.uptime}`,
        `╰═══════════════════════════════════╯`,
        '',
        renderCategories(grouped, 'hex', prefix)
      ].join('\n');
      break;

    case 'v4':
      bodyText = [
        `💠 *XENIUS INTERACTIVE CONSOLE [V4]*`,
        `Halo *${headerInfo.user}*, pilih modul Xenius AI melalui daftar kategori atau jelajahi seluruh perintah di bawah:`,
        '',
        renderCategories(grouped, 'default', prefix)
      ].join('\n');
      break;

    case 'v5':
      bodyText = [
        `📄 *DOKUMEN SISTEM XENIUS AI [V5]*`,
        `Tanggal : ${tel.date} | ${tel.time}`,
        `Owner   : ${headerInfo.owner}`,
        `Status  : ONLINE (${tel.platform})`,
        `────────────────────────────────────`,
        '',
        renderCategories(grouped, 'pill', prefix)
      ].join('\n');
      break;

    case 'v6':
      bodyText = [
        `┃ ⚡ *XENIUS CYBER RAIL [V6]*`,
        `┃ User: ${headerInfo.user} | Lv.${headerInfo.level}`,
        `┃ Host: ${tel.platform} | RAM: ${tel.ram}`,
        ``,
        renderCategories(grouped, 'rail', prefix)
      ].join('\n');
      break;

    case 'v7':
      bodyText = [
        `*${headerInfo.bot}* • _Void Minimalist [V7]_`,
        `User: ${headerInfo.user} | Uptime: ${tel.uptime}`,
        ``,
        renderCategories(grouped, 'minimal', prefix)
      ].join('\n');
      break;

    case 'v8':
      bodyText = [
        `🧠 *XENIUS NEURAL TELEMETRY [V8]*`,
        `┌─────────────────────────────┐`,
        `│ CORE   : Xenius AI v5.0     │`,
        `│ UPTIME : ${tel.uptime.padEnd(18)} │`,
        `│ MEMORY : ${tel.ram.padEnd(18)} │`,
        `│ ARCH   : ${tel.platform.padEnd(18)} │`,
        `└─────────────────────────────┘`,
        '',
        renderCategories(grouped, 'hud', prefix)
      ].join('\n');
      break;

    case 'v9':
      bodyText = [
        `✦ *XENIUS NEON PILL CARDS [V9]* ✦`,
        `Selamat datang, *${headerInfo.user}*!`,
        '',
        renderCategories(grouped, 'pill', prefix)
      ].join('\n');
      break;

    case 'v10':
      bodyText = [
        `🗂️ *XENIUS DIRECTORY TREE [V10]*`,
        `root@xenius:~/plugins (${totalCmds} modules)`,
        '',
        renderCategories(grouped, 'tree', prefix)
      ].join('\n');
      break;

    case 'v11':
      bodyText = [
        `👑 *XENIUS SOVEREIGN CREST [V11]*`,
        `◈ Sovereign Owner : *${headerInfo.owner}*`,
        `◈ Active Member   : *${headerInfo.user}*`,
        `◈ Cyber Theme     : *Neon Violet v5*`,
        '',
        renderCategories(grouped, 'vault', prefix)
      ].join('\n');
      break;

    case 'v12':
      bodyText = [
        `❖ *XENIUS GLASS STREAM [V12]*`,
        `◇ _${config.botTagline}_`,
        `◇ _Sesi: ${headerInfo.user} • ${tel.time}_`,
        '',
        renderCategories(grouped, 'default', prefix)
      ].join('\n');
      break;

    case 'v13':
      bodyText = [
        `[SYS: ONLINE] [NET: OPTIMAL] [UI: V13-HUD]`,
        `OPERATOR >> ${headerInfo.user.toUpperCase()}`,
        `ARCHITECT >> ${headerInfo.owner}`,
        '',
        renderCategories(grouped, 'hud', prefix)
      ].join('\n');
      break;

    case 'v14':
      bodyText = [
        `🚀 *XENIUS MODULE SHOWCASE [V14]*`,
        `Jelajahi kapabilitas unggulan *Xenius AI* untuk automasi, AI chat, RPG, dan manajemen grup:`,
        '',
        renderCategories(grouped, 'hex', prefix)
      ].join('\n');
      break;

    case 'v15':
      bodyText = [
        `📑 *XENIUS HYPERLINK INDEX [V15]*`,
        `Prefix Aktif: [ ${config.prefixes.join(' ')} ]`,
        `Tips: Ketik *${prefix}menu <kategori>* untuk filter cepat.`,
        '',
        renderCategories(grouped, 'tree', prefix)
      ].join('\n');
      break;

    case 'v16':
      bodyText = [
        `▰▱▰▱ *XENIUS PRISM SPECTRUM [V16]* ▱▰▱▰`,
        `✦ Pengguna : ${headerInfo.user}`,
        `✦ Runtime  : ${tel.uptime}`,
        `▰▱▰▱▰▱▰▱▰▱▰▱▰▱▰▱▰▱▰▱▰`,
        '',
        renderCategories(grouped, 'pill', prefix)
      ].join('\n');
      break;

    case 'v17':
      bodyText = [
        `🛡️ *XENIUS CITADEL VAULT [V17]*`,
        `Sistem Perlindungan & Utilitas oleh *${headerInfo.owner}*`,
        '',
        renderCategories(grouped, 'vault', prefix)
      ].join('\n');
      break;

    case 'v18':
      bodyText = [
        `\`\`\`bash`,
        `root@xenius-ai:~# neofetch --menu v18`,
        `OS      : Xenius AI v5.0 (${tel.platform})`,
        `Owner   : ${headerInfo.owner}`,
        `User    : ${headerInfo.user}`,
        `Uptime  : ${tel.uptime}`,
        `Memory  : ${tel.ram}`,
        `\`\`\``,
        '',
        renderCategories(grouped, 'terminal', prefix)
      ].join('\n');
      break;

    case 'v19':
    default:
      bodyText = [
        `⬡ *XENIUS FLOATING DOCK [V19]*`,
        `┌─────────────────────────────────┐`,
        `│ 👤 ${headerInfo.user}  •  ⚡ ${tel.uptime} │`,
        `└─────────────────────────────────┘`,
        '',
        renderCategories(grouped, 'hex', prefix),
        '',
        `╭──〔 🚀 *XENIUS QUICK DOCK* 〕──╮`,
        `│ 🏠 ${prefix}menu  | 🤖 ${prefix}ai  | ⚔️ ${prefix}rpg │`,
        `│ 📊 ${prefix}ping  | 🎨 ${prefix}setmenu | 👑 ${prefix}owner │`,
        `╰───────────────────────────────╯`
      ].join('\n');
      break;
  }

  const bannerBuf = getXeniusBanner();
  const thumbBuf = getXeniusThumb();

  // Kembalikan struktur pesan siap kirim sesuai mode varian
  if (meta.mode === 'image' && bannerBuf) {
    return {
      image: bannerBuf,
      caption: bodyText,
      contextInfo: {
        externalAdReply: buildXeniusAdReply(
          `${config.botName} • ${meta.name}`,
          `Tema ${id.toUpperCase()} • Owner: ${config.ownerName}`,
          false
        )
      }
    };
  }

  if (meta.mode === 'document' && bannerBuf) {
    return {
      document: bannerBuf,
      mimetype: 'image/png',
      fileName: `XENIUS-AI-${id.toUpperCase()}-DASHBOARD.png`,
      caption: bodyText,
      jpegThumbnail: thumbBuf || undefined,
      contextInfo: {
        externalAdReply: buildXeniusAdReply(
          `${config.botName} • Executive Sheet`,
          `Varian ${id.toUpperCase()} • ${config.ownerName}`,
          true
        )
      }
    };
  }

  if (meta.mode === 'list' || meta.mode === 'buttons') {
    const sections = Object.entries(grouped).map(([cat, cmds]) => ({
      title: `⬡ Modul ${cat.toUpperCase()}`,
      rows: cmds.slice(0, 10).map(c => ({
        title: `${prefix}${c}`,
        description: `Jalankan perintah ${prefix}${c} di Xenius AI`,
        id: `${prefix}${c}`
      }))
    }));

    return {
      text: bodyText,
      footer: config.theme.footer,
      contextInfo: {
        externalAdReply: buildXeniusAdReply(
          `${config.botName} • ${meta.name}`,
          `Varian Aktif: ${id.toUpperCase()}`,
          true
        )
      },
      _xeniusInteractiveSections: sections
    };
  }

  if (meta.mode === 'text') {
    return {
      text: bodyText
    };
  }

  // Default: 'adreply' dengan gambar banner Xenius AI besar
  return {
    text: bodyText,
    contextInfo: {
      externalAdReply: buildXeniusAdReply(
        `${config.botName} • ${meta.name}`,
        `Tema ${id.toUpperCase()} • ${config.botTagline}`,
        true
      )
    }
  };
}

module.exports = {
  MENU_VARIANTS,
  buildMenuPayload
};
