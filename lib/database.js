const fs = require('fs-extra');
const path = require('path');
const config = require('../config');

const DB_DIR = path.join(__dirname, '..', 'database');
const SETTINGS_PATH = path.join(DB_DIR, 'settings.json');
const DATA_PATH = path.join(DB_DIR, 'db.json');

fs.ensureDirSync(DB_DIR);

const defaultSettings = {
  menuVariant: config.defaultMenuVariant || 'v1',
  botName: config.botName,
  ownerName: config.ownerName,
  publicMode: true,
  antiLinkGroups: {},
  redeemCodes: {},
  banned: {},
  bannedGroups: {},
  extraOwners: [],
  disabled: [],
  apiKeys: {},
  autoRead: false,
  autoTyping: false,
  downloaderApi: '',
  requests: []
};

const defaultData = {
  users: {},
  groups: {},
  guilds: {},
  market: {},
  stats: {
    totalCommands: 0,
    bootTime: Date.now()
  }
};

function loadJSON(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) {
      fs.writeJsonSync(filePath, fallback, { spaces: 2 });
      return JSON.parse(JSON.stringify(fallback));
    }
    return fs.readJsonSync(filePath);
  } catch (err) {
    fs.writeJsonSync(filePath, fallback, { spaces: 2 });
    return JSON.parse(JSON.stringify(fallback));
  }
}

const settings = Object.assign({}, defaultSettings, loadJSON(SETTINGS_PATH, defaultSettings));
const db = Object.assign({}, defaultData, loadJSON(DATA_PATH, defaultData));

function saveSettings() {
  fs.writeJsonSync(SETTINGS_PATH, settings, { spaces: 2 });
}

// Simpan ditunda (debounce) supaya tidak menulis file besar di setiap pesan
let saveTimer = null;
function saveDBNow() { try { fs.writeJsonSync(DATA_PATH, db); } catch (e) { console.error('[DB] gagal simpan:', e.message); } }
function saveDB() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; saveDBNow(); }, 1500);
}
process.on('exit', saveDBNow);
process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));

const userDefaults = () => ({
  name: 'Xenius Explorer',
  level: 1, xp: 0, coins: 500, bank: 0, energy: 100,
  health: 100, maxHealth: 100, attack: 10, defense: 5,
  lastDaily: 0, lastWeekly: 0, lastMonthly: 0,
  inventory: {}, equipment: { weapon: null, armor: null },
  cd: {}, pet: null, guild: null, loan: 0, loanAt: 0,
  invest: { gold: 0, stocks: {}, crypto: {} },
  notes: [], tasbih: 0, wins: 0, losses: 0, gameScore: 0,
  registeredAt: Date.now()
});

function getUser(jid) {
  if (!db.users[jid]) db.users[jid] = Object.assign({ jid }, userDefaults());
  const u = db.users[jid];
  const d = userDefaults();
  for (const k of Object.keys(d)) if (u[k] === undefined) u[k] = d[k];
  return u;
}

function getGroup(jid) {
  if (!db.groups[jid]) db.groups[jid] = { welcome: false, goodbye: false, rules: '', welcomeText: '', goodbyeText: '', mute: false, warns: {} };
  return db.groups[jid];
}

function getMenuVariant() {
  const v = (settings.menuVariant || 'v1').toLowerCase();
  return /^v([1-9]|1[0-9])$/.test(v) ? v : 'v1';
}

function setMenuVariant(variant) {
  const clean = String(variant || '').toLowerCase().trim();
  if (!/^v([1-9]|1[0-9])$/.test(clean)) {
    return false;
  }
  settings.menuVariant = clean;
  saveSettings();
  return true;
}

module.exports = {
  settings,
  db,
  saveSettings,
  saveDB,
  saveDBNow,
  getUser,
  getGroup,
  getMenuVariant,
  setMenuVariant
};
