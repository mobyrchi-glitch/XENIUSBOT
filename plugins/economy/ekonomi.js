const { fmt, rand, reply, getTarget, tag, cooldown, fmtDur } = require('../../lib/util');
const { getUser, saveDB, db } = require('../../lib/database');

module.exports = [
  {
    name: 'balance', aliases: ['bal', 'saldo', 'dompet'], category: 'economy', description: 'Cek saldo dompet & bank',
    async execute({ sock, m, text }) {
      const target = getTarget(m, text) || m.sender; const u = getUser(target);
      reply(sock, m, `💳 *SALDO ${tag(target)}*\n👛 Dompet: ${fmt(u.coins)} X-Coin\n🏦 Bank: ${fmt(u.bank)} X-Coin\n💎 Total: ${fmt(u.coins + u.bank)}`, { mentions: [target] });
    }
  },
  {
    name: 'atm', aliases: ['bank'], category: 'economy', description: 'Setor / tarik uang dari bank',
    async execute({ sock, m, args, prefix }) {
      const u = getUser(m.sender); const act = (args[0] || '').toLowerCase();
      const amt = (args[1] || '').toLowerCase() === 'all' ? (act === 'setor' ? u.coins : u.bank) : parseInt(args[1]);
      if (!['setor', 'tarik'].includes(act) || !amt || amt < 1) return reply(sock, m, `🏦 *ATM*\n${prefix}atm setor <jumlah|all>\n${prefix}atm tarik <jumlah|all>\nSaldo bank: ${fmt(u.bank)}`);
      if (act === 'setor') { if (u.coins < amt) return reply(sock, m, '💸 Dompet tidak cukup.'); u.coins -= amt; u.bank += amt; }
      else { if (u.bank < amt) return reply(sock, m, '💸 Saldo bank tidak cukup.'); u.bank -= amt; u.coins += amt; }
      saveDB(); reply(sock, m, `✅ Berhasil ${act} ${fmt(amt)} X-Coin.\n👛 ${fmt(u.coins)}  🏦 ${fmt(u.bank)}`);
    }
  },
  {
    name: 'pay', aliases: ['transfer', 'tf'], category: 'economy', description: 'Transfer X-Coin ke pemain lain (pajak 2%)',
    async execute({ sock, m, args, text, prefix }) {
      const target = getTarget(m, text); const amt = parseInt(args.find(a => /^\d{1,9}$/.test(a)));
      if (!target || !amt || amt < 10) return reply(sock, m, `Contoh: *${prefix}pay @user 500* (min 10) atau balas pesannya.`);
      if (target === m.sender) return reply(sock, m, '⚠️ Tidak bisa transfer ke diri sendiri.');
      const u = getUser(m.sender); if (u.coins < amt) return reply(sock, m, '💸 Dompet tidak cukup.');
      const fee = Math.ceil(amt * 0.02); u.coins -= amt; getUser(target).coins += amt - fee; saveDB();
      reply(sock, m, `✅ Transfer ${fmt(amt)} ke ${tag(target)} berhasil (pajak ${fmt(fee)}).`, { mentions: [target] });
    }
  },
  {
    name: 'rich', aliases: ['topkaya'], category: 'economy', description: 'Peringkat pemain terkaya',
    async execute({ sock, m }) {
      const rows = Object.values(db.users).sort((a, b) => (b.coins + b.bank) - (a.coins + a.bank)).slice(0, 10);
      const medal = ['🥇', '🥈', '🥉'];
      reply(sock, m, '💰 *TOP 10 TERKAYA*\n' + rows.map((u, i) => `${medal[i] || (i + 1) + '.'} ${u.name} — ${fmt(u.coins + u.bank)}`).join('\n'));
    }
  },
  {
    name: 'invest', aliases: ['investasi'], category: 'economy', description: 'Investasi berisiko (cooldown 30 menit)',
    async execute({ sock, m, args, prefix }) {
      const u = getUser(m.sender); const amt = parseInt(args[0]);
      if (!amt || amt < 100) return reply(sock, m, `Contoh: *${prefix}invest 1000* (min 100)\nHasil acak: -40% sampai +60%.`);
      if (u.coins < amt) return reply(sock, m, '💸 Dompet tidak cukup.');
      const left = cooldown(u, 'invest', 30 * 60000); if (left) return reply(sock, m, `⏳ Bisa investasi lagi dalam ${fmtDur(left)}.`);
      const pct = rand(-40, 60); const delta = Math.round(amt * pct / 100); u.coins += delta; saveDB();
      reply(sock, m, `📈 *INVESTASI*\nModal ${fmt(amt)} → ${pct >= 0 ? 'untung' : 'rugi'} *${pct}%* (${delta >= 0 ? '+' : ''}${fmt(delta)})\n💰 Saldo: ${fmt(u.coins)}`);
    }
  }
];
