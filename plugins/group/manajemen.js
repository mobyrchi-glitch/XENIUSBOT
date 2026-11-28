const { reply, getTarget, tag } = require('../../lib/util');
const { getGroup } = require('../../lib/database');
const { saveDB } = require('../../lib/database');

const adm = p => p && (p.admin === 'admin' || p.admin === 'superadmin');

async function isAdmin(sock, m) {
  const meta = await sock.groupMetadata(m.chat);
  return m.isOwner || adm(meta.participants.find(p => p.id === m.sender));
}

const guard = async (sock, m, fn) => {
  try { await fn(); } catch (e) { reply(sock, m, '⚠️ Gagal. Pastikan bot sudah dijadikan *admin* grup.\n_' + (e.message || e) + '_'); }
};

const base = { category: 'group', groupOnly: true, adminOnly: true };

module.exports = [
  {
    ...base, name: 'tagall', aliases: ['everyone'], description: 'Mention semua anggota grup',
    async execute({ sock, m, text, groupMetadata }) {
      const ps = groupMetadata.participants;
      reply(sock, m, `📣 *TAG ALL*${text ? `\n${text}` : ''}\n\n` + ps.map((p, i) => `${i + 1}. @${p.id.split('@')[0]}`).join('\n'), { mentions: ps.map(p => p.id) });
    }
  },
  {
    ...base, name: 'open', aliases: ['buka'], description: 'Buka grup (semua boleh chat)',
    async execute({ sock, m }) { guard(sock, m, async () => { await sock.groupSettingUpdate(m.chat, 'not_announcement'); reply(sock, m, '🔓 Grup dibuka. Semua anggota boleh mengirim pesan.'); }); }
  },
  {
    ...base, name: 'close', aliases: ['tutup'], description: 'Tutup grup (hanya admin boleh chat)',
    async execute({ sock, m }) { guard(sock, m, async () => { await sock.groupSettingUpdate(m.chat, 'announcement'); reply(sock, m, '🔒 Grup ditutup. Hanya admin yang boleh mengirim pesan.'); }); }
  },
  {
    ...base, name: 'linkgc', aliases: ['linkgrup'], description: 'Ambil link undangan grup',
    async execute({ sock, m }) { guard(sock, m, async () => { reply(sock, m, `🔗 *Link Grup*\nhttps://chat.whatsapp.com/${await sock.groupInviteCode(m.chat)}`); }); }
  },
  {
    ...base, name: 'revoke', aliases: ['resetlink'], description: 'Reset link undangan grup',
    async execute({ sock, m }) { guard(sock, m, async () => { await sock.groupRevokeInvite(m.chat); reply(sock, m, '♻️ Link undangan lama sudah dicabut. Ketik *.linkgc* untuk link baru.'); }); }
  },
  {
    ...base, name: 'kick', aliases: ['keluarkan'], description: 'Keluarkan anggota (mention/balas)',
    async execute({ sock, m, text, prefix, groupMetadata }) {
      const t = getTarget(m, text);
      if (!t) return reply(sock, m, `Contoh: *${prefix}kick @user* atau balas pesannya.`);
      if (adm(groupMetadata.participants.find(p => p.id === t))) return reply(sock, m, '⚠️ Tidak bisa mengeluarkan sesama admin dari sini.');
      guard(sock, m, async () => { await sock.groupParticipantsUpdate(m.chat, [t], 'remove'); reply(sock, m, `👢 ${tag(t)} dikeluarkan.`, { mentions: [t] }); });
    }
  },
  {
    ...base, name: 'add', aliases: ['tambah'], description: 'Tambah anggota lewat nomor',
    async execute({ sock, m, text, prefix }) {
      const num = (text.match(/\d{8,15}/) || [])[0];
      if (!num) return reply(sock, m, `Contoh: *${prefix}add 628123456789*`);
      guard(sock, m, async () => {
        const res = await sock.groupParticipantsUpdate(m.chat, [`${num}@s.whatsapp.net`], 'add');
        const st = res?.[0]?.status;
        reply(sock, m, st === '200' || !st ? `✅ +${num} ditambahkan.` : `⚠️ Gagal menambah (kode ${st}). Orang itu mungkin membatasi undangan grup.`);
      });
    }
  },
  {
    ...base, name: 'promote', aliases: ['jadiadmin'], description: 'Jadikan anggota sebagai admin',
    async execute({ sock, m, text, prefix }) {
      const t = getTarget(m, text); if (!t) return reply(sock, m, `Contoh: *${prefix}promote @user*`);
      guard(sock, m, async () => { await sock.groupParticipantsUpdate(m.chat, [t], 'promote'); reply(sock, m, `⬆️ ${tag(t)} kini admin.`, { mentions: [t] }); });
    }
  },
  {
    ...base, name: 'demote', aliases: ['turunadmin'], description: 'Turunkan admin jadi anggota',
    async execute({ sock, m, text, prefix }) {
      const t = getTarget(m, text); if (!t) return reply(sock, m, `Contoh: *${prefix}demote @user*`);
      guard(sock, m, async () => { await sock.groupParticipantsUpdate(m.chat, [t], 'demote'); reply(sock, m, `⬇️ ${tag(t)} bukan admin lagi.`, { mentions: [t] }); });
    }
  },
  {
    ...base, name: 'antilink', description: 'Aktif/nonaktifkan antilink grup WhatsApp (bot harus admin)',
    async execute({ sock, m, args, prefix }) {
      const g = getGroup(m.chat); const v = (args[0] || '').toLowerCase();
      if (!['on', 'off'].includes(v)) return reply(sock, m, `Antilink: *${g.antilink ? 'ON' : 'OFF'}*\nGunakan: *${prefix}antilink on* / *off*`);
      g.antilink = v === 'on'; saveDB(); reply(sock, m, `🛡️ Antilink ${g.antilink ? 'diaktifkan. Anggota biasa yang kirim link grup akan dikeluarkan.' : 'dimatikan.'}`);
    }
  },
  {
    ...base, name: 'welcome', description: 'Pesan sambutan anggota baru (on/off/set <teks>)',
    async execute({ sock, m, args, prefix }) {
      const g = getGroup(m.chat); const v = (args[0] || '').toLowerCase();
      if (v === 'set') { if (!args[1]) return reply(sock, m, 'Pakai @user dan @group di teks.\nContoh: *.welcome set Halo @user, selamat datang di @group!*'); g.welcomeText = args.slice(1).join(' '); g.welcome = true; saveDB(); return reply(sock, m, '✅ Teks welcome disimpan & diaktifkan.'); }
      if (!['on', 'off'].includes(v)) return reply(sock, m, `Welcome: *${g.welcome ? 'ON' : 'OFF'}*\n${prefix}welcome on|off\n${prefix}welcome set <teks>`);
      g.welcome = v === 'on'; saveDB(); reply(sock, m, `👋 Welcome ${g.welcome ? 'aktif' : 'nonaktif'}.`);
    }
  },
  {
    category: 'group', groupOnly: true, name: 'rules', aliases: ['aturan'], description: 'Lihat / atur peraturan grup',
    async execute({ sock, m, args, prefix }) {
      const g = getGroup(m.chat);
      if ((args[0] || '').toLowerCase() === 'set') {
        if (!(await isAdmin(sock, m))) return reply(sock, m, '⛔ Hanya admin yang boleh mengubah aturan.');
        g.rules = args.slice(1).join(' '); saveDB(); return reply(sock, m, '✅ Aturan grup disimpan.');
      }
      reply(sock, m, g.rules ? `📜 *ATURAN GRUP*\n${g.rules}` : `Belum ada aturan. Admin: *${prefix}rules set <teks>*`);
    }
  },
  {
    category: 'group', groupOnly: true, name: 'infogc', aliases: ['infogrup'], description: 'Informasi grup',
    async execute({ sock, m }) {
      const meta = await sock.groupMetadata(m.chat);
      const admins = meta.participants.filter(adm);
      reply(sock, m, `ℹ️ *INFO GRUP*\n• Nama : ${meta.subject}\n• Anggota : ${meta.participants.length}\n• Admin : ${admins.length}\n• Dibuat : ${new Date(meta.creation * 1000).toLocaleDateString('id-ID')}\n• Mode : ${meta.announce ? 'Hanya admin' : 'Semua anggota'}\n• Deskripsi : ${meta.desc || '-'}`);
    }
  }
];
