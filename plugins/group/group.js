const { getGroup, saveDB, db, getUser } = require('../../lib/database');
const { pick, rand, jidNum, tag, getTarget, getMediaMsg, downloadMedia, HARI, BULAN } = require('../../lib/utils');
const config = require('../../config');

let sockRef = null;
const metaCache = new Map();
async function meta(sock, chat, force) {
  const c = metaCache.get(chat);
  if (!force && c && Date.now() - c.t < 60000) return c.m;
  const m = await sock.groupMetadata(chat); metaCache.set(chat, { m, t: Date.now() }); return m;
}
const isAdminIn = (md, jid) => { const p = md.participants.find(x => jidNum(x.id) === jidNum(jid)); return !!(p && p.admin); };
const mentionsOf = m => m.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
const targets = (m, args) => { const t = [...mentionsOf(m)]; const q = m.message?.extendedTextMessage?.contextInfo?.participant; if (q && !t.includes(q)) t.push(q); for (const a of args) { const n = a.replace(/\D/g, ''); if (n.length >= 8 && n.length <= 15) t.push(n + '@s.whatsapp.net'); } return [...new Set(t)]; };
const toggle = (v, cur) => (/^(on|aktif|1|ya)$/i.test(v) ? true : /^(off|mati|0|tidak)$/i.test(v) ? false : !cur);
const LINK = /(https?:\/\/\S+|chat\.whatsapp\.com\/\S+|wa\.me\/\S+|\bwww\.\S+\.\S+)/i;
const BAD = ['anjing', 'bangsat', 'kontol', 'memek', 'tolol', 'goblok', 'bajingan'];
const absen = new Map();

// Pembuat perintah grup: default hanya admin, di grup, butuh metadata
const G = (name, desc, fn, o = {}) => ({
  name, category: 'group', aliases: o.aliases, groupOnly: true, adminOnly: o.admin !== false, botAdmin: !!o.bot, needsMeta: true, description: desc,
  async execute(ctx) {
    sockRef = ctx.sock;
    const { sock, m, prefix } = ctx;
    const g = getGroup(m.chat);
    try {
      const out = await fn({ ...ctx, g, md: ctx.groupMetadata, tg: targets(m, ctx.args) });
      if (typeof out === 'string') await sock.sendMessage(m.chat, { text: out }, { quoted: m });
    } catch (e) { await sock.sendMessage(m.chat, { text: `⚠️ ${e.message || e}` }, { quoted: m }); }
  }
});
const say = (sock, m, text, mentions) => sock.sendMessage(m.chat, { text, mentions }, { quoted: m });
const onoff = (g, key, label) => ({ args, g, prefix }) => { g[key] = toggle(args[0], g[key]); saveDB(); return `${g[key] ? '✅' : '⛔'} ${label} *${g[key] ? 'AKTIF' : 'NONAKTIF'}*`; };
const part = (action, past) => async ({ sock, m, tg, md, prefix }) => {
  if (!tg.length) return `Tandai (mention/reply) atau tulis nomor.\nContoh: ${prefix}${action === 'remove' ? 'kick' : action === 'add' ? 'add 62812xxxx' : action} @user`;
  const protectedIds = new Set([jidNum(sock.user.id), ...config.ownerNumber, jidNum(md.owner || '')]);
  const list = tg.filter(j => action === 'add' || !protectedIds.has(jidNum(j)));
  if (!list.length) return 'Target dilindungi (bot/owner/pembuat grup).';
  const res = await sock.groupParticipantsUpdate(m.chat, list, action);
  const ok = res.filter(r => String(r.status) === '200').length;
  return `${ok === res.length ? '✅' : '⚠️'} ${past}: ${ok}/${res.length} berhasil.${res.some(r => String(r.status) === '403') ? '\nAda yang butuh undangan (privasi akun).' : ''}`;
};

module.exports = [
  G('hidetag', 'Mention semua anggota tanpa menampilkan daftar', async ({ sock, m, text, md }) => { const { quotedText } = require('../../lib/factories'); await sock.sendMessage(m.chat, { text: text || quotedText(m) || '📢 Perhatian seluruh anggota!', mentions: md.participants.map(p => p.id) }, { quoted: m }); }),
  G('tagall', 'Mention semua anggota dengan daftar', async ({ sock, m, text, md }) => { const ids = md.participants.map(p => p.id); await say(sock, m, `📣 *TAG ALL*${text ? `\n${text}` : ''}\n\n${ids.map((j, i) => `${i + 1}. ${tag(j)}`).join('\n')}`, ids); }),
  G('open', 'Buka grup (semua boleh chat)', async ({ sock, m }) => { await sock.groupSettingUpdate(m.chat, 'not_announcement'); return '🔓 Grup dibuka.'; }, { bot: true, aliases: ['buka'] }),
  G('close', 'Tutup grup (hanya admin chat)', async ({ sock, m }) => { await sock.groupSettingUpdate(m.chat, 'announcement'); return '🔒 Grup ditutup.'; }, { bot: true, aliases: ['tutup'] }),
  G('linkgc', 'Tautan undangan grup', async ({ sock, m }) => `🔗 https://chat.whatsapp.com/${await sock.groupInviteCode(m.chat)}`, { bot: true, aliases: ['link'] }),
  G('revoke', 'Reset tautan undangan', async ({ sock, m }) => `♻️ Tautan baru:\nhttps://chat.whatsapp.com/${await sock.groupRevokeInvite(m.chat)}`, { bot: true, aliases: ['resetlink'] }),
  G('kick', 'Keluarkan anggota', part('remove', 'Dikeluarkan'), { bot: true, aliases: ['tendang'] }),
  G('add', 'Tambah anggota via nomor', part('add', 'Ditambahkan'), { bot: true }),
  G('promote', 'Jadikan admin', part('promote', 'Dijadikan admin'), { bot: true }),
  G('demote', 'Turunkan admin', part('demote', 'Diturunkan'), { bot: true }),
  G('antilink', 'Anti-link: on / off / kick / delete', ({ g, args }) => { const a = (args[0] || '').toLowerCase(); g.antilink = a === 'kick' ? 'kick' : a === 'off' || (!a && g.antilink) ? false : 'delete'; saveDB(); return g.antilink ? `✅ Anti-link AKTIF (mode: *${g.antilink}*). Admin tidak terkena. Bot harus admin.` : '⛔ Anti-link NONAKTIF'; }),
  G('welcome', 'Sambutan anggota baru on/off', onoff(null, 'welcome', 'Welcome')),
  G('goodbye', 'Pesan perpisahan on/off', onoff(null, 'goodbye', 'Goodbye')),
  G('setwelcome', 'Atur teks welcome (@user, @group)', ({ g, rawText }) => { if (!rawText) return 'Contoh: .setwelcome Halo @user, selamat datang di @group!'; g.welcomeText = rawText; saveDB(); return '✅ Teks welcome disimpan.'; }),
  G('setgoodbye', 'Atur teks goodbye (@user, @group)', ({ g, rawText }) => { if (!rawText) return 'Contoh: .setgoodbye Sampai jumpa @user'; g.goodbyeText = rawText; saveDB(); return '✅ Teks goodbye disimpan.'; }),
  G('welcomepreview', 'Pratinjau pesan welcome', ({ g, md, m }) => (g.welcomeText || 'Selamat datang @user di *@group*! 🎉').replace(/@user/g, tag(m.sender)).replace(/@group/g, md.subject)),
  G('rules', 'Lihat aturan grup', ({ g }) => (g.rules ? `📜 *ATURAN GRUP*\n${g.rules}` : 'Belum ada aturan. Admin: .setrules <teks>'), { admin: false }),
  G('setrules', 'Atur aturan grup', ({ g, rawText }) => { if (!rawText) return 'Contoh: .setrules 1. Sopan\\n2. No spam'; g.rules = rawText; saveDB(); return '✅ Aturan disimpan.'; }),
  G('infogc', 'Info lengkap grup', ({ md }) => { const adm = md.participants.filter(p => p.admin).length; const d = md.creation ? new Date(md.creation * 1000) : null; return `ℹ️ *${md.subject}*\n• ID       : ${md.id}\n• Anggota  : ${md.participants.length} (admin ${adm})\n• Dibuat   : ${d ? `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}` : '-'}\n• Chat     : ${md.announce ? 'hanya admin' : 'semua anggota'}\n• Edit info: ${md.restrict ? 'hanya admin' : 'semua anggota'}\n${md.desc ? `\n📝 ${md.desc}` : ''}`; }, { admin: false, aliases: ['groupinfo'] }),
  G('setname', 'Ganti nama grup', async ({ sock, m, rawText }) => { if (!rawText) return 'Contoh: .setname Nama Baru'; await sock.groupUpdateSubject(m.chat, rawText.slice(0, 100)); return '✅ Nama grup diubah.'; }, { bot: true }),
  G('setdesc', 'Ganti deskripsi grup', async ({ sock, m, rawText }) => { await sock.groupUpdateDescription(m.chat, rawText.slice(0, 2000)); return '✅ Deskripsi diubah.'; }, { bot: true }),
  G('setppgc', 'Ganti foto grup (reply gambar)', async ({ sock, m }) => { const md = getMediaMsg(m, ['imageMessage']); if (!md) return 'Balas gambar dengan .setppgc'; await sock.updateProfilePicture(m.chat, await downloadMedia(md.node, 'image')); return '✅ Foto grup diganti.'; }, { bot: true }),
  G('delppgc', 'Hapus foto grup', async ({ sock, m }) => { await sock.removeProfilePicture(m.chat); return '✅ Foto grup dihapus.'; }, { bot: true }),
  { name: 'leavegc', category: 'group', groupOnly: true, ownerOnly: true, description: 'Bot keluar dari grup (owner)', async execute({ sock, m }) { await sock.sendMessage(m.chat, { text: '👋 Bot pamit. Sampai jumpa!' }); await sock.groupLeave(m.chat); } },
  G('listadmin', 'Daftar admin', ({ sock, m, md }) => { const a = md.participants.filter(p => p.admin); return say(sock, m, `👑 *ADMIN (${a.length})*\n${a.map((p, i) => `${i + 1}. ${tag(p.id)}${p.admin === 'superadmin' ? ' (pembuat)' : ''}`).join('\n')}`, a.map(p => p.id)); }, { admin: false }),
  G('listmember', 'Daftar anggota (maks 100)', ({ sock, m, md }) => { const a = md.participants.slice(0, 100); return say(sock, m, `👥 *ANGGOTA (${md.participants.length})*\n${a.map((p, i) => `${i + 1}. ${tag(p.id)}`).join('\n')}${md.participants.length > 100 ? '\n…' : ''}`, a.map(p => p.id)); }),
  G('totalmember', 'Jumlah anggota', ({ md }) => `👥 Total anggota: *${md.participants.length}* (admin: ${md.participants.filter(p => p.admin).length})`, { admin: false }),
  G('tagadmin', 'Panggil semua admin', ({ sock, m, md, text }) => { const a = md.participants.filter(p => p.admin).map(p => p.id); return say(sock, m, `🚨 *PANGGILAN ADMIN*${text ? `\n${text}` : ''}\n${a.map(tag).join(' ')}`, a); }, { admin: false }),
  G('tagmember', 'Mention anggota non-admin', ({ sock, m, md, text }) => { const a = md.participants.filter(p => !p.admin).map(p => p.id); return say(sock, m, `📣 ${text || 'Perhatian!'}\n${a.map(tag).join(' ')}`, a); }),
  G('delete', 'Hapus pesan yang di-reply', async ({ sock, m }) => { const c = m.message?.extendedTextMessage?.contextInfo; if (!c?.stanzaId) return 'Balas pesan yang ingin dihapus dengan .delete'; await sock.sendMessage(m.chat, { delete: { remoteJid: m.chat, fromMe: false, id: c.stanzaId, participant: c.participant } }); }, { bot: true, aliases: ['del', 'hapus'] }),
  G('warn', 'Beri peringatan (3x = kick)', async ({ sock, m, g, tg, md, text }) => { if (!tg.length) return 'Tandai orang yang diperingatkan.'; const j = tg[0]; if (isAdminIn(md, j)) return 'Admin tidak bisa diperingatkan.'; g.warns[j] = (g.warns[j] || 0) + 1; saveDB(); if (g.warns[j] >= 3) { delete g.warns[j]; saveDB(); try { await sock.groupParticipantsUpdate(m.chat, [j], 'remove'); return `🚫 ${tag(j)} dikeluarkan setelah 3 peringatan.`; } catch { return `⚠️ ${tag(j)} sudah 3 peringatan, tetapi bot bukan admin sehingga tidak bisa mengeluarkan.`; } } return say(sock, m, `⚠️ ${tag(j)} mendapat peringatan *${g.warns[j]}/3*${text.replace(/@?\d{8,15}/g, '').trim() ? `\nAlasan: ${text.replace(/@?\d{8,15}/g, '').trim()}` : ''}`, [j]); }),
  G('unwarn', 'Kurangi 1 peringatan', ({ g, tg }) => { if (!tg.length) return 'Tandai orangnya.'; g.warns[tg[0]] = Math.max(0, (g.warns[tg[0]] || 0) - 1); saveDB(); return `✅ Peringatan sekarang ${g.warns[tg[0]]}/3`; }),
  G('listwarn', 'Daftar peringatan', ({ sock, m, g }) => { const e = Object.entries(g.warns).filter(([, v]) => v > 0); return e.length ? say(sock, m, `⚠️ *PERINGATAN*\n${e.map(([j, v]) => `• ${tag(j)}: ${v}/3`).join('\n')}`, e.map(([j]) => j)) : 'Tidak ada peringatan aktif.'; }),
  G('resetwarn', 'Hapus semua peringatan', ({ g }) => { g.warns = {}; saveDB(); return '✅ Semua peringatan dihapus.'; }),
  G('mute', 'Bot diam untuk non-admin', ({ g }) => { g.mute = true; saveDB(); return '🔇 Bot dibisukan untuk non-admin.'; }),
  G('unmute', 'Aktifkan bot kembali', ({ g }) => { g.mute = false; saveDB(); return '🔊 Bot aktif untuk semua.'; }),
  G('antitoxic', 'Filter kata kasar on/off', onoff(null, 'antitoxic', 'Anti-toxic')),
  G('addbadword', 'Tambah kata terlarang', ({ g, text }) => { const w = text.toLowerCase().trim(); if (!w) return 'Contoh: .addbadword kata'; g.badwords = g.badwords || [...BAD]; if (!g.badwords.includes(w)) g.badwords.push(w); saveDB(); return `✅ "${w}" ditambahkan.`; }),
  G('delbadword', 'Hapus kata terlarang', ({ g, text }) => { g.badwords = (g.badwords || [...BAD]).filter(x => x !== text.toLowerCase().trim()); saveDB(); return '✅ Dihapus.'; }),
  G('listbadword', 'Daftar kata terlarang', ({ g }) => `🧼 *KATA TERLARANG*\n${(g.badwords || BAD).join(', ')}`),
  G('ephemeral', 'Pesan sementara: 24j / 7h / 90h / off', async ({ sock, m, args }) => { const map = { '24j': 86400, '7h': 604800, '90h': 7776000, off: 0 }; const a = (args[0] || '').toLowerCase(); if (!(a in map)) return 'Pilih: .ephemeral 24j | 7h | 90h | off'; await sock.groupToggleEphemeral(m.chat, map[a]); return `✅ Pesan sementara: ${a}`; }, { bot: true }),
  G('approval', 'Persetujuan gabung on/off', async ({ sock, m, args }) => { const on = /^on$/i.test(args[0] || ''); if (!/^(on|off)$/i.test(args[0] || '')) return 'Pakai: .approval on / off'; await sock.groupJoinApprovalMode(m.chat, on ? 'on' : 'off'); return `✅ Persetujuan gabung ${on ? 'AKTIF' : 'NONAKTIF'}`; }, { bot: true }),
  G('listrequest', 'Daftar permintaan gabung', async ({ sock, m }) => { const r = await sock.groupRequestParticipantsList(m.chat); return r.length ? `📥 *PERMINTAAN GABUNG (${r.length})*\n${r.slice(0, 50).map((x, i) => `${i + 1}. +${jidNum(x.jid || x.phone_number || '')}`).join('\n')}` : 'Tidak ada permintaan.'; }, { bot: true }),
  G('approve', 'Setujui permintaan (all / nomor)', async ({ sock, m, args }) => { const r = await sock.groupRequestParticipantsList(m.chat); const ids = args[0] === 'all' ? r.map(x => x.jid) : r.filter(x => args.some(a => jidNum(x.jid).endsWith(a.replace(/\D/g, '')))).map(x => x.jid); if (!ids.length) return 'Tidak ada yang cocok. Pakai: .approve all'; await sock.groupRequestParticipantsUpdate(m.chat, ids, 'approve'); return `✅ ${ids.length} disetujui.`; }, { bot: true }),
  G('reject', 'Tolak permintaan (all / nomor)', async ({ sock, m, args }) => { const r = await sock.groupRequestParticipantsList(m.chat); const ids = args[0] === 'all' ? r.map(x => x.jid) : r.filter(x => args.some(a => jidNum(x.jid).endsWith(a.replace(/\D/g, '')))).map(x => x.jid); if (!ids.length) return 'Tidak ada yang cocok.'; await sock.groupRequestParticipantsUpdate(m.chat, ids, 'reject'); return `✅ ${ids.length} ditolak.`; }, { bot: true }),
  G('addmode', 'Siapa yang boleh menambah anggota: admin / semua', async ({ sock, m, args }) => { const a = (args[0] || '').toLowerCase(); if (!['admin', 'semua'].includes(a)) return 'Pakai: .addmode admin / semua'; await sock.groupMemberAddMode(m.chat, a === 'admin' ? 'admin_add' : 'all_member_add'); return `✅ Tambah anggota: ${a}`; }, { bot: true }),
  G('editinfo', 'Siapa yang boleh edit info grup: admin / semua', async ({ sock, m, args }) => { const a = (args[0] || '').toLowerCase(); if (!['admin', 'semua'].includes(a)) return 'Pakai: .editinfo admin / semua'; await sock.groupSettingUpdate(m.chat, a === 'admin' ? 'locked' : 'unlocked'); return `✅ Edit info: ${a}`; }, { bot: true }),
  G('afk', 'Tandai dirimu sedang AFK', ({ m, text, user }) => { user.afk = { reason: text || 'tanpa alasan', since: Date.now() }; saveDB(); return `😴 ${tag(m.sender)} sekarang AFK: ${user.afk.reason}`; }, { admin: false }),
  G('listafk', 'Siapa yang sedang AFK', ({ md }) => { const l = md.participants.map(p => [p.id, db.users[p.id]?.afk]).filter(([, a]) => a); return l.length ? `😴 *AFK*\n${l.map(([j, a]) => `• ${tag(j)} — ${a.reason}`).join('\n')}` : 'Tidak ada yang AFK.'; }, { admin: false }),
  G('poll', 'Buat polling: .poll Pertanyaan | opsi1 | opsi2', async ({ sock, m, rawText }) => { const [q, ...o] = rawText.split('|').map(s => s.trim()).filter(Boolean); if (!q || o.length < 2) return 'Contoh: .poll Makan apa? | Nasi | Mie | Roti'; await sock.sendMessage(m.chat, { poll: { name: q.slice(0, 120), values: o.slice(0, 12), selectableCount: 1 } }); }, { admin: false }),
  G('topchat', 'Anggota paling aktif', ({ sock, m, g }) => { const e = Object.entries(g.chatCount || {}).sort((a, b) => b[1] - a[1]).slice(0, 10); return e.length ? say(sock, m, `💬 *TOP CHAT*\n${e.map(([j, n], i) => `${i + 1}. ${tag(j)} — ${n} pesan`).join('\n')}`, e.map(x => x[0])) : 'Belum ada data (dihitung sejak bot aktif).'; }, { admin: false }),
  G('mychat', 'Jumlah pesanmu di grup', ({ g, m }) => `💬 Pesanmu di grup ini: *${(g.chatCount || {})[m.sender] || 0}*`, { admin: false }),
  G('resetchat', 'Reset hitungan chat', ({ g }) => { g.chatCount = {}; saveDB(); return '✅ Hitungan chat direset.'; }),
  G('ownergc', 'Pembuat grup', ({ sock, m, md }) => { const o = md.owner || md.participants.find(p => p.admin === 'superadmin')?.id; return o ? say(sock, m, `👑 Pembuat grup: ${tag(o)}`, [o]) : 'Data pembuat tidak tersedia.'; }, { admin: false }),
  G('gcid', 'ID grup ini', ({ m }) => `🆔 ${m.chat}`, { admin: false }),
  G('botadmin', 'Cek apakah bot admin', ({ isBotAdmin }) => (isBotAdmin ? '✅ Bot adalah admin grup ini.' : '❌ Bot bukan admin. Beberapa fitur tidak akan jalan.'), { admin: false }),
  G('announce', 'Pengumuman (mention semua tersembunyi)', ({ sock, m, text, md }) => { if (!text) return 'Contoh: .announce Rapat jam 8'; return sock.sendMessage(m.chat, { text: `📢 *PENGUMUMAN*\n\n${text}`, mentions: md.participants.map(p => p.id) }, { quoted: m }); }),
  G('randommember', 'Pilih satu anggota acak', ({ sock, m, md, text }) => { const j = pick(md.participants).id; return say(sock, m, `🎯 ${text ? text + ' → ' : 'Terpilih: '}${tag(j)}`, [j]); }, { admin: false, aliases: ['acakmember'] }),
  G('bagitim', 'Bagi anggota jadi N tim acak', ({ sock, m, md, args }) => { const n = Math.min(10, Math.max(2, parseInt(args[0]) || 2)); const ids = md.participants.map(p => p.id).sort(() => Math.random() - 0.5); const teams = Array.from({ length: n }, () => []); ids.forEach((j, i) => teams[i % n].push(j)); return say(sock, m, teams.map((t, i) => `*TIM ${i + 1}* (${t.length})\n${t.map(tag).join(' ')}`).join('\n\n'), ids); }, { admin: false }),
  G('pasangan', 'Pasangkan dua anggota acak (hiburan)', ({ sock, m, md }) => { const a = [...md.participants].sort(() => Math.random() - 0.5).slice(0, 2); if (a.length < 2) return 'Anggota kurang.'; return say(sock, m, `💘 Pasangan hari ini: ${tag(a[0].id)} ❤️ ${tag(a[1].id)}\n_Hiburan semata!_`, a.map(x => x.id)); }, { admin: false }),
  G('undian', 'Undi N pemenang dari anggota', ({ sock, m, md, args }) => { const n = Math.min(10, Math.max(1, parseInt(args[0]) || 1)); const w = [...md.participants].sort(() => Math.random() - 0.5).slice(0, n).map(p => p.id); return say(sock, m, `🎉 *PEMENANG UNDIAN*\n${w.map((j, i) => `${i + 1}. ${tag(j)}`).join('\n')}`, w); }),
  G('absen', 'Mulai absen: .absen [judul]', ({ m, text }) => { absen.set(m.chat, { title: text || 'Absen', list: new Map(), at: Date.now() }); return `📋 *${text || 'Absen'}* dimulai!\nKetik *.hadir* untuk absen.`; }),
  G('hadir', 'Isi absen', ({ m, text }) => { const a = absen.get(m.chat); if (!a) return 'Belum ada absen aktif.'; a.list.set(m.sender, text || 'hadir'); return `✅ ${tag(m.sender)} tercatat hadir (${a.list.size}).`; }, { admin: false }),
  G('listabsen', 'Lihat daftar absen', ({ sock, m }) => { const a = absen.get(m.chat); if (!a) return 'Belum ada absen aktif.'; return say(sock, m, `📋 *${a.title}* (${a.list.size})\n${[...a.list].map(([j, n], i) => `${i + 1}. ${tag(j)} — ${n}`).join('\n')}`, [...a.list.keys()]); }, { admin: false }),
  G('stopabsen', 'Akhiri absen', ({ sock, m }) => { const a = absen.get(m.chat); if (!a) return 'Belum ada absen aktif.'; absen.delete(m.chat); return say(sock, m, `🏁 Absen *${a.title}* selesai. Hadir: ${a.list.size}\n${[...a.list.keys()].map(tag).join(' ')}`, [...a.list.keys()]); }),
  G('groupage', 'Umur grup', ({ md }) => { if (!md.creation) return 'Data tanggal pembuatan tidak tersedia.'; const d = Math.floor((Date.now() / 1000 - md.creation) / 86400); return `🎂 Grup ini berumur *${d} hari* (~${(d / 365).toFixed(1)} tahun)`; }, { admin: false }),
  G('kodenegara', 'Rekap anggota per kode negara', ({ md }) => { const c = {}; md.participants.forEach(p => { const n = jidNum(p.id); const k = n.startsWith('62') ? '62 (ID)' : n.slice(0, 2); c[k] = (c[k] || 0) + 1; }); return `🌏 *KODE NEGARA ANGGOTA*\n${Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v]) => `+${k}: ${v}`).join('\n')}`; }),
  G('kickprefix', 'Keluarkan semua anggota dengan awalan nomor (mis. 1, 44)', async ({ sock, m, md, args }) => { const p = (args[0] || '').replace(/\D/g, ''); if (!p) return 'Contoh: .kickprefix 1  (hati-hati, ini massal)'; if (p === '62' && args[1] !== 'yakin') return '⚠️ Awalan 62 adalah Indonesia. Tambah kata "yakin" jika memang sengaja.'; const prot = new Set([jidNum(sock.user.id), ...config.ownerNumber]); const t = md.participants.filter(x => jidNum(x.id).startsWith(p) && !x.admin && !prot.has(jidNum(x.id))).map(x => x.id); if (!t.length) return 'Tidak ada anggota yang cocok.'; if (t.length > 30) return `Terlalu banyak (${t.length}). Maks 30 sekali jalan.`; await sock.groupParticipantsUpdate(m.chat, t, 'remove'); return `✅ ${t.length} anggota berawalan +${p} dikeluarkan.`; }, { bot: true }),
  G('autoopen', 'Jadwal buka grup harian: .autoopen 06:00 | off', ({ g, args }) => { const a = args[0]; g.sched = g.sched || {}; if (a === 'off') { delete g.sched.open; saveDB(); return '⛔ Jadwal buka dimatikan.'; } if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(a || '')) return 'Format 24 jam WITA, contoh: .autoopen 06:00'; g.sched.open = a; saveDB(); return `✅ Grup otomatis dibuka tiap ${a} WITA.`; }, { bot: true }),
  G('autoclose', 'Jadwal tutup grup harian: .autoclose 22:00 | off', ({ g, args }) => { const a = args[0]; g.sched = g.sched || {}; if (a === 'off') { delete g.sched.close; saveDB(); return '⛔ Jadwal tutup dimatikan.'; } if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(a || '')) return 'Format 24 jam WITA, contoh: .autoclose 22:00'; g.sched.close = a; saveDB(); return `✅ Grup otomatis ditutup tiap ${a} WITA.`; }, { bot: true }),
  { name: 'cekgc', category: 'group', description: 'Intip info grup dari link undangan', async execute({ sock, m, text }) {
    const code = (text.match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/) || [])[1]; if (!code) return say(sock, m, 'Contoh: .cekgc https://chat.whatsapp.com/XXXX');
    try { const i = await sock.groupGetInviteInfo(code); await say(sock, m, `🔎 *${i.subject}*\n• Anggota: ${i.size}\n• ID: ${i.id}\n${i.desc ? `• Deskripsi: ${String(i.desc).slice(0, 300)}` : ''}`); } catch { await say(sock, m, 'Link tidak valid / sudah kedaluwarsa.'); }
  } },
  G('randomtag', 'Mention N anggota acak', ({ sock, m, md, args }) => { const n = Math.min(20, Math.max(1, parseInt(args[0]) || 3)); const a = [...md.participants].sort(() => Math.random() - 0.5).slice(0, n).map(p => p.id); return say(sock, m, `🎲 ${a.map(tag).join(' ')}`, a); }, { admin: false }),
  G('lockdown', 'Tutup grup N menit lalu buka otomatis', async ({ sock, m, args }) => { const n = Math.min(240, Math.max(1, parseInt(args[0]) || 10)); await sock.groupSettingUpdate(m.chat, 'announcement'); setTimeout(() => sock.groupSettingUpdate(m.chat, 'not_announcement').then(() => sock.sendMessage(m.chat, { text: '🔓 Lockdown selesai, grup dibuka.' })).catch(() => {}), n * 60000); return `🔒 Lockdown ${n} menit dimulai. Grup dibuka otomatis setelahnya (hilang jika bot restart).`; }, { bot: true }),
  G('invite', 'Kirim link grup ke nomor via chat pribadi', async ({ sock, m, args, md }) => { const n = (args[0] || '').replace(/\D/g, ''); if (n.length < 8) return 'Contoh: .invite 62812xxxx'; const code = await sock.groupInviteCode(m.chat); await sock.sendMessage(n + '@s.whatsapp.net', { text: `Kamu diundang ke grup *${md.subject}*:\nhttps://chat.whatsapp.com/${code}` }); return `✅ Undangan dikirim ke +${n}.`; }, { bot: true }),
  G('jadwalgc', 'Lihat jadwal buka/tutup otomatis', ({ g }) => `🕒 *JADWAL GRUP (WITA)*\nBuka : ${g.sched?.open || '-'}\nTutup: ${g.sched?.close || '-'}`, { admin: false })
];

// ---- Hook: antilink, antitoxic, mute, AFK, penghitung chat ----
let lastTick = '';
setInterval(async () => {
  if (!sockRef) return;
  const now = new Date(Date.now() + 8 * 3600e3), hhmm = now.toISOString().slice(11, 16);
  if (hhmm === lastTick) return; lastTick = hhmm;
  for (const [jid, g] of Object.entries(db.groups)) {
    try {
      if (g.sched?.open === hhmm) { await sockRef.groupSettingUpdate(jid, 'not_announcement'); await sockRef.sendMessage(jid, { text: '🔓 Grup dibuka otomatis.' }); }
      if (g.sched?.close === hhmm) { await sockRef.groupSettingUpdate(jid, 'announcement'); await sockRef.sendMessage(jid, { text: '🔒 Grup ditutup otomatis.' }); }
    } catch (_) {}
  }
}, 20000).unref();

module.exports.before = async function ({ sock, m, body, isGroup, isOwner, sender, chat }) {
  if (!isGroup) return false;
  sockRef = sock;
  const g = getGroup(chat);
  g.chatCount = g.chatCount || {}; g.chatCount[sender] = (g.chatCount[sender] || 0) + 1; saveDB();

  const me = db.users[sender];
  if (me?.afk && !/^[.!/#]afk\b/i.test(body)) { const d = Math.round((Date.now() - me.afk.since) / 60000); delete me.afk; saveDB(); await sock.sendMessage(chat, { text: `👋 Selamat datang kembali ${tag(sender)}! Kamu AFK selama ${d} menit.`, mentions: [sender] }, { quoted: m }); }
  const mentioned = mentionsOf(m);
  for (const j of mentioned) { const a = db.users[j]?.afk; if (a) await sock.sendMessage(chat, { text: `🤫 ${tag(j)} sedang AFK: ${a.reason}`, mentions: [j] }, { quoted: m }); }

  const needAdmin = g.mute || g.antilink || g.antitoxic;
  if (!needAdmin || !body || isOwner) return false;
  let md; try { md = await meta(sock, chat); } catch { return false; }
  if (isAdminIn(md, sender)) return false;
  const botIsAdmin = isAdminIn(md, jidNum(sock.user.id));

  if (g.mute && config.prefixes.some(p => body.startsWith(p))) return true; // diam
  if (g.antilink && LINK.test(body) && botIsAdmin) {
    await sock.sendMessage(chat, { delete: m.key }).catch(() => {});
    if (g.antilink === 'kick') { await sock.groupParticipantsUpdate(chat, [sender], 'remove').catch(() => {}); await sock.sendMessage(chat, { text: `🚫 ${tag(sender)} dikeluarkan karena mengirim link.`, mentions: [sender] }); }
    else await sock.sendMessage(chat, { text: `⚠️ ${tag(sender)}, dilarang mengirim link di grup ini.`, mentions: [sender] });
    return true;
  }
  if (g.antitoxic && botIsAdmin) {
    const words = (g.badwords || BAD), low = body.toLowerCase();
    if (words.some(w => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(low))) {
      await sock.sendMessage(chat, { delete: m.key }).catch(() => {});
      await sock.sendMessage(chat, { text: `🧼 ${tag(sender)}, jaga ucapan ya.`, mentions: [sender] });
      return true;
    }
  }
  return false;
};
