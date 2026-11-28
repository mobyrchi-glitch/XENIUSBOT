// Uji offline: menjalankan perintah dengan sock palsu dan mencetak balasan.
// Pakai: node scripts/selftest.js "kalkulator 2+3*4" "bmi 65 170" ...
const { plugins, findPlugin } = require('../handler');
const { getUser } = require('../lib/database');

function fakeSock(out) {
  const log = (jid, c) => out.push(c.text || (c.image ? '[IMAGE] ' + (c.caption || '') : c.sticker ? '[STICKER]' : JSON.stringify(c).slice(0, 200)));
  return {
    user: { id: '6280000000000:1@s.whatsapp.net' },
    sendMessage: async (jid, c) => { log(jid, c); return { key: { id: 'x' } }; },
    groupMetadata: async () => ({ subject: 'Grup Uji', participants: [{ id: '6281@s.whatsapp.net', admin: 'admin' }, { id: '6282@s.whatsapp.net' }, { id: '6280000000000@s.whatsapp.net', admin: 'admin' }] }),
    groupSettingUpdate: async () => {}, groupParticipantsUpdate: async () => [], groupInviteCode: async () => 'ABC123', groupRevokeInvite: async () => 'XYZ789',
    updateBlockStatus: async () => {}, profilePictureUrl: async () => { throw new Error('no pp'); }
  };
}

async function run(line, opts = {}) {
  const [command, ...args] = line.trim().split(/\s+/);
  const plugin = findPlugin(command.toLowerCase());
  if (!plugin) return `❌ perintah tidak ada: ${command}`;
  const out = [];
  const sender = opts.sender || '6281@s.whatsapp.net';
  const m = { chat: opts.chat || '120363@g.us', sender, isGroup: true, key: {}, pushName: 'Penguji', message: { conversation: line } };
  const user = getUser(sender);
  const sock = fakeSock(out);
  try {
    await plugin.execute({ sock, m, args, text: args.join(' '), rawText: line.replace(/^\S+\s*/, ''), command, prefix: '.', isOwner: !!opts.owner, isGroup: true, isAdmin: true, isBotAdmin: true, groupMetadata: await sock.groupMetadata(), plugins, user, send: (t) => sock.sendMessage(m.chat, { text: t }), reply: (t) => sock.sendMessage(m.chat, { text: t }), settings: require('../lib/database').settings, db: require('../lib/database').db });
  } catch (e) { out.push('💥 EXCEPTION: ' + e.stack.split('\n').slice(0, 3).join(' | ')); }
  return out.join('\n---\n');
}
module.exports = { run };

if (require.main === module) {
  (async () => { for (const l of process.argv.slice(2)) console.log(`\n▶ .${l}\n${await run(l, { owner: true })}`); })();
}
