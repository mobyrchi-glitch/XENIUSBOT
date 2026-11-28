require('./autoheal');
const fs = require('fs-extra');
const pino = require('pino');
const chalk = require('chalk');
const readline = require('readline');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  Browsers
} = require('@whiskeysockets/baileys');

const config = require('./config');
const { handleMessage, handleGroupUpdate } = require('./handler');
const { getMenuVariant } = require('./lib/database');

const logger = pino({ level: 'silent' });

const retryMap = new Map();
const msgRetryCounterCache = {
  get: (key) => retryMap.get(key),
  set: (key, val) => { retryMap.set(key, val); },
  del: (key) => { retryMap.delete(key); },
  flushAll: () => { retryMap.clear(); }
};

function askQuestion(query) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(query, ans => {
    rl.close();
    resolve(ans);
  }));
}

function printBanner() {
  console.clear();
  console.log(chalk.magentaBright('========================================================'));
  console.log(chalk.bold.white('   ⬡ XENIUS AI — CYBER NEON VIOLET SYSTEM v5.0'));
  console.log(chalk.cyanBright(`   Owner        : ${config.ownerName}`));
  console.log(chalk.cyanBright(`   Active Menu  : ${getMenuVariant().toUpperCase()} (v1 - v19 Ready)`));
  console.log(chalk.magentaBright('========================================================\n'));
}

async function startXenius() {
  printBanner();
  await fs.ensureDir(config.sessionDir);

  const { state, saveCreds } = await useMultiFileAuthState(config.sessionDir);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    logger,
    printQRInTerminal: !config.usePairingCode,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger)
    },
    browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: true,
    msgRetryCounterCache,
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => false,
    keepAliveIntervalMs: 30000,
    getMessage: async () => ({ conversation: '' })
  });

  if (config.usePairingCode && !sock.authState.creds.registered) {
    let phoneNumber = (config.pairingNumber || '').replace(/[^0-9]/g, '');
    if (!phoneNumber) {
      phoneNumber = (await askQuestion(chalk.yellow('Masukkan nomor WhatsApp bot (contoh 62851xxxx): '))).replace(/[^0-9]/g, '');
    }
    setTimeout(async () => {
      try {
        const rawCode = await sock.requestPairingCode(phoneNumber);
        const formatted = rawCode?.match(/.{1,4}/g)?.join('-') || rawCode;
        console.log(chalk.bgMagenta.white.bold(`\n [PAIRING CODE XENIUS AI] : ${formatted} \n`));
      } catch (err) {
        console.error(chalk.red('[!] Gagal meminta pairing code:'), err.message);
      }
    }, 3000);
  }

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
    if (connection === 'open') {
      console.log(chalk.greenBright(`\n[ONLINE] ${config.botName} terhubung! Tema aktif: ${getMenuVariant().toUpperCase()}\n`));
    } else if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      console.log(chalk.yellow(`[DISCONNECTED] Kode: ${statusCode}. Reconnect: ${shouldReconnect}`));
      if (shouldReconnect) {
        setTimeout(() => startXenius(), 3000);
      } else {
        console.log(chalk.red('[LOGGED OUT] Hapus isi folder session/ lalu jalankan ulang npm start.'));
      }
    }
  });

  sock.ev.on('group-participants.update', ev => handleGroupUpdate(sock, ev));

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    console.log('[MSG IN]', { type, count: messages?.length, jid: messages?.[0]?.key?.remoteJid, fromMe: messages?.[0]?.key?.fromMe });
    if (type !== 'notify' && type !== 'append') return;
    for (const m of messages) {
      const ts = typeof m.messageTimestamp?.toNumber === 'function' ? m.messageTimestamp.toNumber() : Number(m.messageTimestamp || 0);
      if (ts && Date.now() - ts * 1000 > 60000) continue;
      await handleMessage(sock, m);
    }
  });
}

startXenius().catch(err => {
  console.error(chalk.red('[FATAL XENIUS ERROR]'), err);
});
