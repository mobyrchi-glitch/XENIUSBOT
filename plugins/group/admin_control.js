function resolveTargetJid(m, text) {
  if (Array.isArray(m.mentionedJid) && m.mentionedJid.length > 0) {
    return m.mentionedJid[0];
  }
  if (m.quoted?.sender) return m.quoted.sender;
  if (m.quoted?.participant) return m.quoted.participant;
  const ctx = m.message?.extendedTextMessage?.contextInfo;
  if (Array.isArray(ctx?.mentionedJid) && ctx.mentionedJid.length > 0) {
    return ctx.mentionedJid[0];
  }
  if (ctx?.participant) return ctx.participant;

  const digits = String(text || '').replace(/[^0-9]/g, '');
  if (digits.length >= 8) {
    const normalized = digits.startsWith('08') ? '62' + digits.slice(1) : digits;
    return `${normalized}@s.whatsapp.net`;
  }
  return null;
}

async function handleRoleChange({ m, text, reply }, mode) {
  const chat = m.key.remoteJid;
  if (!chat.endsWith('@g.us')) {
    return reply('⚠️ Perintah ini hanya bisa digunakan di dalam grup.');
  }

  const target = resolveTargetJid(m, text);
  if (!target) {
    return reply(
      `⚠️ Tag anggota, reply pesannya, atau masukkan nomornya.\nContoh: *.${mode} @user*`
    );
  }

  try {
    const res = await fetch('http://127.0.0.1:8766/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'groupParticipants',
        groupJid: chat,
        userJid: target,
        mode
      })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) {
      throw new Error(json.error || 'Pastikan bot sudah menjadi Admin grup.');
    }

    const label = mode === 'promote' ? 'Admin Grup 👑' : 'Member Biasa 👤';
    await reply(`✅ Berhasil mengubah status *@${target.split('@')[0]}* menjadi *${label}*.`);
  } catch (e) {
    await reply(`❌ Gagal melakukan ${mode}: ${e.message}`);
  }
}

module.exports = [
  {
    name: 'promote',
    aliases: ['admin', 'jadiadmin'],
    category: 'group',
    description: 'Naikkan anggota grup menjadi admin',
    async execute(ctx) {
      return handleRoleChange(ctx, 'promote');
    }
  },
  {
    name: 'demote',
    aliases: ['unadmin', 'turunadmin'],
    category: 'group',
    description: 'Turunkan admin grup menjadi anggota biasa',
    async execute(ctx) {
      return handleRoleChange(ctx, 'demote');
    }
  }
];
