const { cmd } = require('../../lib/factories');
const { fetchJSON, fetchBuffer, pick, cut, fmt } = require('../../lib/utils');

const JIKAN = 'https://api.jikan.moe/v4';
const A = (name, usage, fn, o = {}) => cmd('anime', name, usage, fn, { cooldown: 4, ...o });

function cleanSynopsis(s, max = 550) {
  if (!s) return 'Tidak ada sinopsis.';
  return cut(String(s).replace(/\[Written by MAL Rewrite\]/gi, '').replace(/\s+/g, ' ').trim(), max);
}

async function sendImageUrl(sock, m, url, caption) {
  try {
    const buf = await fetchBuffer(url, { timeout: 25000 });
    await sock.sendMessage(m.chat, { image: buf, caption }, { quoted: m });
  } catch (_) {
    await sock.sendMessage(m.chat, { text: `${caption}\n🖼️ Gambar: ${url}` }, { quoted: m });
  }
}

const GENRE_CURATED = {
  action: ['Attack on Titan', 'Jujutsu Kaisen', 'Demon Slayer: Kimetsu no Yaiba', 'Fullmetal Alchemist: Brotherhood', 'Vinland Saga'],
  isekai: ['Re:Zero kara Hajimeru Isekai Seikatsu', 'Mushoku Tensei: Jobless Reincarnation', 'Tensei shitara Slime Datta Ken', 'KonoSuba', 'Overlord'],
  romance: ['Kaguya-sama: Love is War', 'Horimiya', 'Your Name (Kimi no Na wa)', 'Fruits Basket (2019)', 'The Dangers in My Heart'],
  fantasy: ['Frieren: Beyond Journey\'s End', 'Sousou no Frieren', 'Made in Abyss', 'Dungeon Meshi', 'Violet Evergarden'],
  comedy: ['Gintama', 'Spy x Family', 'Bocchi the Rock!', 'Grand Blue', 'Nichijou'],
  horror: ['Another', 'Parasyte: The Maxim', 'Higurashi no Naku Koro ni', 'Shiki', 'Mieruko-chan'],
  scifi: ['Steins;Gate', 'Cyberpunk: Edgerunners', 'Code Geass', 'Psycho-Pass', '86 Eighty-Six'],
  sliceoflife: ['Barakamon', 'Yuru Camp', 'Non Non Biyori', 'Hyouka', 'A Place Further Than the Universe'],
  mystery: ['Death Note', 'Monster', 'Erased (Boku dake ga Inai Machi)', 'The Apothecary Diaries', 'Odd Taxi'],
  sports: ['Haikyuu!!', 'Blue Lock', 'Slam Dunk', 'Hajime no Ippo', 'Kuroko no Basket']
};

const ANIME_QUOTES = [
  ['"Jika kamu tidak mengambil risiko, kamu tidak bisa menciptakan masa depan."', 'Monkey D. Luffy — One Piece'],
  ['"Orang yang melanggar aturan memang sampah, tapi orang yang meninggalkan temannya lebih rendah dari sampah."', 'Obito Uchiha — Naruto Shippuden'],
  ['"Tidak ada gunanya hidup jika kamu tidak mau mencoba melakukan sesuatu."', 'Naruto Uzumaki — Naruto'],
  ['"Dunia ini kejam, tapi juga sangat indah."', 'Mikasa Ackerman — Attack on Titan'],
  ['"Manusia menjadi kuat karena mereka memiliki kenangan yang tidak bisa dilupakan."', 'Tsunade — Naruto'],
  ['"Jangan menyerah, tidak ada yang memalukan dari terjatuh! Yang memalukan adalah tidak bangkit lagi."', 'Shintaro Midorima — Kuroko no Basket'],
  ['"Bakat adalah sesuatu yang kamu buat mekar, insting adalah sesuatu yang kamu poles."', 'Tooru Oikawa — Haikyuu!!'],
  ['"Pelajaran tanpa rasa sakit tidak ada artinya."', 'Edward Elric — Fullmetal Alchemist: Brotherhood'],
  ['"Ketakutan bukanlah kejahatan. Ia memberitahumu apa kelemahanmu."', 'Gildarts Clive — Fairy Tail'],
  ['"Apa pun yang terjadi, jangan pernah kehilangan dirimu sendiri."', 'Tanjiro Kamado — Demon Slayer'],
  ['"Di seluruh langit dan bumi, akulah satu-satunya yang terhormat."', 'Satoru Gojo — Jujutsu Kaisen'],
  ['"Kenangan yang hangat dan lembut selalu menjadi alasan seseorang terus melangkah."', 'Frieren — Sousou no Frieren'],
  ['"Jika kamu punya waktu untuk memikirkan akhir yang indah, bukankah lebih baik hidup indah sampai akhir?"', 'Gintoki Sakata — Gintama'],
  ['"Satu-satunya orang yang boleh membunuh adalah mereka yang siap dibunuh."', 'Lelouch vi Britannia — Code Geass'],
  ['"Tidak masalah seberapa lambat kamu berjalan, asalkan kamu tidak berhenti."', 'Saitama — One Punch Man'],
  ['"Keajaiban tidak terjadi begitu saja; keajaiban dibuat oleh orang yang tidak pernah berhenti berusaha."', 'Rintarou Okabe — Steins;Gate']
];

const WAIFU_PICS_ENDPOINTS = [
  ['waifu', 'Gambar Waifu anime acak (SFW)'],
  ['neko', 'Gambar Neko / Catgirl anime imut (SFW)'],
  ['shinobu', 'Gambar karakter Shinobu Oshino (SFW)'],
  ['megumin', 'Gambar karakter Megumin (SFW)'],
  ['animesmile', 'Gambar ekspresi senyum karakter anime (SFW)', 'smile'],
  ['animewave', 'Gambar karakter anime melambai (SFW)', 'wave'],
  ['animepat', 'Gambar karakter anime mengelus kepala (SFW)', 'pat'],
  ['animehug', 'Gambar pelukan hangat anime (SFW)', 'hug'],
  ['animewink', 'Gambar kedipan mata karakter anime (SFW)', 'wink'],
  ['animeblush', 'Gambar karakter anime tersipu malu (SFW)', 'blush'],
  ['animesleep', 'Gambar karakter anime tertidur (SFW)', 'sleep'],
  ['animesmug', 'Gambar ekspresi smug ikonik anime (SFW)', 'smug'],
  ['animedance', 'Gambar karakter anime menari (SFW)', 'dance']
];

const waifuPicCmds = WAIFU_PICS_ENDPOINTS.map(([name, desc, ep]) => ({
  name,
  category: 'anime',
  cooldown: 4,
  description: desc,
  async execute({ sock, m }) {
    const endpoint = ep || name;
    try {
      const data = await fetchJSON(`https://api.waifu.pics/sfw/${endpoint}`);
      if (!data?.url) throw new Error('URL gambar tidak tersedia.');
      await sendImageUrl(sock, m, data.url, `🎌 *${name.toUpperCase()}* (SFW)\n_Sumber: waifu.pics_`);
    } catch (e) {
      await sock.sendMessage(m.chat, { text: `⚠️ Gagal mengambil gambar ${name}: ${e.message}` }, { quoted: m });
    }
  }
}));

const NEKOS_BEST_ENDPOINTS = [
  ['kitsune', 'Gambar karakter Kitsune / Rubah anime (SFW)'],
  ['husbando', 'Gambar Husbando anime acak (SFW)']
];

const nekosBestCmds = NEKOS_BEST_ENDPOINTS.map(([name, desc]) => ({
  name,
  category: 'anime',
  cooldown: 4,
  description: desc,
  async execute({ sock, m }) {
    try {
      const data = await fetchJSON(`https://nekos.best/api/v2/${name}`);
      const item = data?.results?.[0];
      if (!item?.url) throw new Error('Gambar tidak ditemukan.');
      const artist = item.artist_name ? `\n🎨 Artist: ${item.artist_name}` : '';
      await sendImageUrl(sock, m, item.url, `✨ *${name.toUpperCase()}* (SFW)${artist}\n_Sumber: nekos.best_`);
    } catch (e) {
      await sock.sendMessage(m.chat, { text: `⚠️ Gagal mengambil ${name}: ${e.message}` }, { quoted: m });
    }
  }
}));

const coreAnimeCmds = [
  {
    name: 'anime',
    aliases: ['searchanime', 'mal'],
    category: 'anime',
    cooldown: 4,
    description: 'Cari info lengkap anime dari MyAnimeList: .anime <judul>',
    async execute({ sock, m, text, prefix }) {
      if (!text) return sock.sendMessage(m.chat, { text: `🎌 Contoh: *${prefix}anime Sousou no Frieren*` }, { quoted: m });
      try {
        const res = await fetchJSON(`${JIKAN}/anime?q=${encodeURIComponent(text)}&limit=1&sfw=true`);
        const a = res?.data?.[0];
        if (!a) return sock.sendMessage(m.chat, { text: `❌ Anime *"${text}"* tidak ditemukan.` }, { quoted: m });
        const genres = (a.genres || []).map(g => g.name).join(', ') || '-';
        const studios = (a.studios || []).map(s => s.name).join(', ') || '-';
        const cap = [
          `🎌 *${a.title}*`,
          a.title_japanese ? `🇯🇵 _${a.title_japanese}_` : '',
          `━━━━━━━━━━━━━━━━━━━━━━`,
          `• *Tipe*     : ${a.type || '-'} (${a.episodes ?? '?'} eps)`,
          `• *Skor*     : ⭐ ${a.score ?? 'N/A'} (Rank #${a.rank ?? '-'})`,
          `• *Status*   : ${a.status || '-'}`,
          `• *Musim*    : ${a.season ? `${a.season} ${a.year || ''}` : (a.year || '-')}`,
          `• *Studio*   : ${studios}`,
          `• *Genre*    : ${genres}`,
          `━━━━━━━━━━━━━━━━━━━━━━`,
          `📖 *Sinopsis:*\n${cleanSynopsis(a.synopsis, 500)}`,
          `🔗 ${a.url}`
        ].filter(Boolean).join('\n');
        const img = a.images?.jpg?.large_image_url || a.images?.jpg?.image_url;
        if (img) return sendImageUrl(sock, m, img, cap);
        await sock.sendMessage(m.chat, { text: cap }, { quoted: m });
      } catch (e) {
        await sock.sendMessage(m.chat, { text: `⚠️ Gagal mencari anime: ${e.message}` }, { quoted: m });
      }
    }
  },
  {
    name: 'manga',
    aliases: ['manhwa', 'lightnovel'],
    category: 'anime',
    cooldown: 4,
    description: 'Cari info lengkap manga/manhwa/LN: .manga <judul>',
    async execute({ sock, m, text, prefix }) {
      if (!text) return sock.sendMessage(m.chat, { text: `📚 Contoh: *${prefix}manga Berserk*` }, { quoted: m });
      try {
        const res = await fetchJSON(`${JIKAN}/manga?q=${encodeURIComponent(text)}&limit=1&sfw=true`);
        const mg = res?.data?.[0];
        if (!mg) return sock.sendMessage(m.chat, { text: `❌ Manga *"${text}"* tidak ditemukan.` }, { quoted: m });
        const authors = (mg.authors || []).map(a => a.name).join(', ') || '-';
        const genres = (mg.genres || []).map(g => g.name).join(', ') || '-';
        const cap = [
          `📚 *${mg.title}*`,
          mg.title_japanese ? `🇯🇵 _${mg.title_japanese}_` : '',
          `━━━━━━━━━━━━━━━━━━━━━━`,
          `• *Tipe*    : ${mg.type || '-'}`,
          `• *Chapter* : ${mg.chapters ?? '?'} ch | ${mg.volumes ?? '?'} vol`,
          `• *Skor*    : ⭐ ${mg.score ?? 'N/A'} (Rank #${mg.rank ?? '-'})`,
          `• *Status*  : ${mg.status || '-'}`,
          `• *Author*  : ${authors}`,
          `• *Genre*   : ${genres}`,
          `━━━━━━━━━━━━━━━━━━━━━━`,
          `📖 *Sinopsis:*\n${cleanSynopsis(mg.synopsis, 500)}`,
          `🔗 ${mg.url}`
        ].filter(Boolean).join('\n');
        const img = mg.images?.jpg?.large_image_url || mg.images?.jpg?.image_url;
        if (img) return sendImageUrl(sock, m, img, cap);
        await sock.sendMessage(m.chat, { text: cap }, { quoted: m });
      } catch (e) {
        await sock.sendMessage(m.chat, { text: `⚠️ Gagal mencari manga: ${e.message}` }, { quoted: m });
      }
    }
  },
  {
    name: 'chara',
    aliases: ['karakteranime', 'char'],
    category: 'anime',
    cooldown: 4,
    description: 'Cari profil karakter anime: .chara <nama karakter>',
    async execute({ sock, m, text, prefix }) {
      if (!text) return sock.sendMessage(m.chat, { text: `🧑 Contoh: *${prefix}chara Gojo Satoru*` }, { quoted: m });
      try {
        const res = await fetchJSON(`${JIKAN}/characters?q=${encodeURIComponent(text)}&limit=1`);
        const ch = res?.data?.[0];
        if (!ch) return sock.sendMessage(m.chat, { text: `❌ Karakter *"${text}"* tidak ditemukan.` }, { quoted: m });
        const nick = (ch.nicknames || []).slice(0, 4).join(', ') || '-';
        const cap = [
          `🎭 *${ch.name}*`,
          ch.name_kanji ? `🇯🇵 _${ch.name_kanji}_` : '',
          `━━━━━━━━━━━━━━━━━━━━━━`,
          `• *Julukan* : ${nick}`,
          `• *Favorit* : ❤️ ${fmt(ch.favorites || 0)} pengguna MAL`,
          `━━━━━━━━━━━━━━━━━━━━━━`,
          `📝 *Tentang:*\n${cleanSynopsis(ch.about, 520)}`,
          `🔗 ${ch.url}`
        ].filter(Boolean).join('\n');
        const img = ch.images?.jpg?.image_url;
        if (img) return sendImageUrl(sock, m, img, cap);
        await sock.sendMessage(m.chat, { text: cap }, { quoted: m });
      } catch (e) {
        await sock.sendMessage(m.chat, { text: `⚠️ Gagal mencari karakter: ${e.message}` }, { quoted: m });
      }
    }
  },
  {
    name: 'seiyuu',
    aliases: ['voiceactor', 'va'],
    category: 'anime',
    cooldown: 4,
    description: 'Cari info pengisi suara (Seiyuu): .seiyuu <nama>',
    async execute({ sock, m, text, prefix }) {
      if (!text) return sock.sendMessage(m.chat, { text: `🎙️ Contoh: *${prefix}seiyuu Kenjiro Tsuda*` }, { quoted: m });
      try {
        const res = await fetchJSON(`${JIKAN}/people?q=${encodeURIComponent(text)}&limit=1`);
        const p = res?.data?.[0];
        if (!p) return sock.sendMessage(m.chat, { text: `❌ Seiyuu *"${text}"* tidak ditemukan.` }, { quoted: m });
        const bday = p.birthday ? p.birthday.slice(0, 10) : '-';
        const cap = [
          `🎙️ *${p.name}*`,
          p.given_name || p.family_name ? `🇯🇵 _${p.family_name || ''} ${p.given_name || ''}_` : '',
          `━━━━━━━━━━━━━━━━━━━━━━`,
          `• *Lahir*   : ${bday}`,
          `• *Favorit* : ❤️ ${fmt(p.favorites || 0)} pengguna MAL`,
          `━━━━━━━━━━━━━━━━━━━━━━`,
          `📝 *Biografi:*\n${cleanSynopsis(p.about, 480)}`,
          `🔗 ${p.url}`
        ].filter(Boolean).join('\n');
        const img = p.images?.jpg?.image_url;
        if (img) return sendImageUrl(sock, m, img, cap);
        await sock.sendMessage(m.chat, { text: cap }, { quoted: m });
      } catch (e) {
        await sock.sendMessage(m.chat, { text: `⚠️ Gagal mencari seiyuu: ${e.message}` }, { quoted: m });
      }
    }
  },
  A('studioanime', '<nama studio>', async t => {
    const res = await fetchJSON(`${JIKAN}/producers?q=${encodeURIComponent(t)}&limit=1`);
    const st = res?.data?.[0];
    if (!st) throw new Error(`Studio "${t}" tidak ditemukan.`);
    const title = st.titles?.[0]?.title || t;
    return `🎬 *STUDIO: ${title}*\n• Total Karya : ${st.count ?? '-'} judul\n• Favorit MAL : ❤️ ${fmt(st.favorites || 0)}\n• Berdiri     : ${st.established ? st.established.slice(0, 10) : '-'}\n• Tentang     : ${cleanSynopsis(st.about, 420)}\n🔗 ${st.url}`;
  }, { desc: 'Info studio animasi (MAPPA, Ufotable, dll.)' }),

  A('topanime', '[airing|upcoming|bypopularity|favorite]', async t => {
    const valid = ['airing', 'upcoming', 'bypopularity', 'favorite'];
    const flt = valid.includes((t || '').toLowerCase()) ? `&filter=${t.toLowerCase()}` : '';
    const res = await fetchJSON(`${JIKAN}/top/anime?limit=10${flt}`);
    const list = res?.data || [];
    if (!list.length) throw new Error('Data top anime tidak tersedia.');
    return `🏆 *TOP 10 ANIME${flt ? ` (${t.toUpperCase()})` : ''}*\n━━━━━━━━━━━━━━━━━━━━━━\n${list.map((a, i) => `${i + 1}. *${a.title}*\n   ⭐ ${a.score ?? 'N/A'} • ${a.type || '-'} (${a.episodes ?? '?'} eps)`).join('\n')}`;
  }, { noArg: true, desc: 'Peringkat Top 10 Anime MyAnimeList' }),

  A('topmanga', '[manga|manhwa|novels|bypopularity]', async t => {
    const valid = ['manga', 'manhwa', 'novels', 'lightnovels', 'oneshots', 'doujin', 'manhua'];
    const tp = valid.includes((t || '').toLowerCase()) ? `&type=${t.toLowerCase()}` : '';
    const res = await fetchJSON(`${JIKAN}/top/manga?limit=10${tp}`);
    const list = res?.data || [];
    if (!list.length) throw new Error('Data top manga tidak tersedia.');
    return `📚 *TOP 10 MANGA${tp ? ` (${t.toUpperCase()})` : ''}*\n━━━━━━━━━━━━━━━━━━━━━━\n${list.map((m, i) => `${i + 1}. *${m.title}*\n   ⭐ ${m.score ?? 'N/A'} • ${m.type || '-'} (${m.chapters ?? '?'} ch)`).join('\n')}`;
  }, { noArg: true, desc: 'Peringkat Top 10 Manga/Manhwa MAL' }),

  A('topchara', '', async () => {
    const res = await fetchJSON(`${JIKAN}/top/characters?limit=10`);
    const list = res?.data || [];
    return `👑 *TOP 10 KARAKTER ANIME FAVORIT*\n━━━━━━━━━━━━━━━━━━━━━━\n${list.map((c, i) => `${i + 1}. *${c.name}* — ❤️ ${fmt(c.favorites || 0)}`).join('\n')}`;
  }, { noArg: true, desc: 'Top 10 karakter anime paling favorit' }),

  A('airing', '', async () => {
    const res = await fetchJSON(`${JIKAN}/top/anime?filter=airing&limit=10`);
    const list = res?.data || [];
    return `📡 *ANIME SEDANG TAYANG (AIRING)*\n━━━━━━━━━━━━━━━━━━━━━━\n${list.map((a, i) => `${i + 1}. *${a.title}*\n   ⭐ ${a.score ?? 'N/A'} • Eps: ${a.episodes ?? '?'}`).join('\n')}`;
  }, { noArg: true, desc: 'Daftar anime populer yang sedang tayang' }),

  A('upcoming', '', async () => {
    const res = await fetchJSON(`${JIKAN}/top/anime?filter=upcoming&limit=10`);
    const list = res?.data || [];
    return `🗓️ *ANIME MENDATANG (UPCOMING)*\n━━━━━━━━━━━━━━━━━━━━━━\n${list.map((a, i) => `${i + 1}. *${a.title}*\n   🎬 ${a.type || 'TV'} • ❤️ ${fmt(a.members || 0)} members`).join('\n')}`;
  }, { noArg: true, desc: 'Daftar anime yang paling ditunggu' }),

  A('seasonnow', '[winter|spring|summer|fall] [tahun]', async t => {
    const parts = (t || '').trim().split(/\s+/);
    const seasons = ['winter', 'spring', 'summer', 'fall'];
    let url = `${JIKAN}/seasons/now?limit=10`;
    let label = 'MUSIM INI';
    if (parts.length >= 2 && seasons.includes(parts[0].toLowerCase()) && /^\d{4}$/.test(parts[1])) {
      url = `${JIKAN}/seasons/${parts[1]}/${parts[0].toLowerCase()}?limit=10`;
      label = `${parts[0].toUpperCase()} ${parts[1]}`;
    }
    const res = await fetchJSON(url);
    const list = res?.data || [];
    if (!list.length) throw new Error('Data anime musiman tidak ditemukan.');
    return `🌸 *ANIME MUSIMAN (${label})*\n━━━━━━━━━━━━━━━━━━━━━━\n${list.map((a, i) => `${i + 1}. *${a.title}* (⭐ ${a.score ?? 'N/A'})`).join('\n')}`;
  }, { noArg: true, desc: 'Daftar anime musiman saat ini atau musim tertentu' }),

  A('jadwalanime', '<senin|selasa|rabu|kamis|jumat|sabtu|minggu>', async t => {
    const mapDay = { senin: 'monday', selasa: 'tuesday', rabu: 'wednesday', kamis: 'thursday', jumat: 'friday', sabtu: 'saturday', minggu: 'sunday', monday: 'monday', tuesday: 'tuesday', wednesday: 'wednesday', thursday: 'thursday', friday: 'friday', saturday: 'saturday', sunday: 'sunday' };
    const day = mapDay[(t || '').trim().toLowerCase()];
    if (!day) throw new Error('Pilih hari: senin, selasa, rabu, kamis, jumat, sabtu, atau minggu.');
    const res = await fetchJSON(`${JIKAN}/schedules?filter=${day}&limit=12`);
    const list = res?.data || [];
    if (!list.length) throw new Error('Tidak ada jadwal ditemukan.');
    return `📺 *JADWAL RILIS ANIME — HARI ${t.toUpperCase()}*\n━━━━━━━━━━━━━━━━━━━━━━\n${list.map((a, i) => `${i + 1}. *${a.title}*\n   🕒 ${a.broadcast?.string || 'Jadwal Jepang'} • ⭐ ${a.score ?? 'N/A'}`).join('\n')}`;
  }, { desc: 'Jadwal tayang anime berdasarkan hari' }),

  {
    name: 'randomanime',
    category: 'anime',
    cooldown: 4,
    description: 'Dapatkan 1 rekomendasi anime acak dari MyAnimeList',
    async execute({ sock, m }) {
      try {
        const res = await fetchJSON(`${JIKAN}/random/anime?sfw=true`);
        const a = res?.data;
        if (!a) throw new Error('Gagal memuat anime acak.');
        const cap = `🎲 *RANDOM ANIME*\n━━━━━━━━━━━━━━━━━━━━━━\n🎌 *${a.title}*\n• Tipe   : ${a.type || '-'} (${a.episodes ?? '?'} eps)\n• Skor   : ⭐ ${a.score ?? 'N/A'}\n• Genre  : ${(a.genres || []).map(g => g.name).join(', ') || '-'}\n━━━━━━━━━━━━━━━━━━━━━━\n📖 ${cleanSynopsis(a.synopsis, 420)}\n🔗 ${a.url}`;
        const img = a.images?.jpg?.large_image_url || a.images?.jpg?.image_url;
        if (img) return sendImageUrl(sock, m, img, cap);
        await sock.sendMessage(m.chat, { text: cap }, { quoted: m });
      } catch (e) {
        await sock.sendMessage(m.chat, { text: `⚠️ ${e.message}` }, { quoted: m });
      }
    }
  },
  {
    name: 'randommanga',
    category: 'anime',
    cooldown: 4,
    description: 'Dapatkan 1 rekomendasi manga acak dari MyAnimeList',
    async execute({ sock, m }) {
      try {
        const res = await fetchJSON(`${JIKAN}/random/manga?sfw=true`);
        const mg = res?.data;
        if (!mg) throw new Error('Gagal memuat manga acak.');
        const cap = `🎲 *RANDOM MANGA*\n━━━━━━━━━━━━━━━━━━━━━━\n📚 *${mg.title}*\n• Tipe   : ${mg.type || '-'} (${mg.chapters ?? '?'} ch)\n• Skor   : ⭐ ${mg.score ?? 'N/A'}\n• Genre  : ${(mg.genres || []).map(g => g.name).join(', ') || '-'}\n━━━━━━━━━━━━━━━━━━━━━━\n📖 ${cleanSynopsis(mg.synopsis, 420)}\n🔗 ${mg.url}`;
        const img = mg.images?.jpg?.large_image_url || mg.images?.jpg?.image_url;
        if (img) return sendImageUrl(sock, m, img, cap);
        await sock.sendMessage(m.chat, { text: cap }, { quoted: m });
      } catch (e) {
        await sock.sendMessage(m.chat, { text: `⚠️ ${e.message}` }, { quoted: m });
      }
    }
  },
  {
    name: 'randomchara',
    category: 'anime',
    cooldown: 4,
    description: 'Tampilkan 1 karakter anime acak dari MyAnimeList',
    async execute({ sock, m }) {
      try {
        const res = await fetchJSON(`${JIKAN}/random/characters`);
        const ch = res?.data;
        if (!ch) throw new Error('Gagal memuat karakter acak.');
        const cap = `🎲 *RANDOM CHARACTER*\n━━━━━━━━━━━━━━━━━━━━━━\n🎭 *${ch.name}*\n• Favorit: ❤️ ${fmt(ch.favorites || 0)}\n━━━━━━━━━━━━━━━━━━━━━━\n📝 ${cleanSynopsis(ch.about, 420)}\n🔗 ${ch.url}`;
        const img = ch.images?.jpg?.image_url;
        if (img) return sendImageUrl(sock, m, img, cap);
        await sock.sendMessage(m.chat, { text: cap }, { quoted: m });
      } catch (e) {
        await sock.sendMessage(m.chat, { text: `⚠️ ${e.message}` }, { quoted: m });
      }
    }
  },
  A('rekomanime', '[action|isekai|romance|fantasy|comedy|horror|scifi|sliceoflife|mystery|sports]', t => {
    const keys = Object.keys(GENRE_CURATED);
    const k = (t || '').toLowerCase().replace(/[^a-z]/g, '');
    const chosen = keys.includes(k) ? k : pick(keys);
    const list = GENRE_CURATED[chosen];
    return `✨ *REKOMENDASI ANIME — ${chosen.toUpperCase()}*\n━━━━━━━━━━━━━━━━━━━━━━\n${list.map((title, i) => `${i + 1}. *${title}*`).join('\n')}\n━━━━━━━━━━━━━━━━━━━━━━\n_Ketik *.anime <judul>* untuk melihat detail lengkapnya!_`;
  }, { noArg: true, desc: 'Rekomendasi anime pilihan berdasarkan genre' }),

  A('animegenre', '', () => {
    return `🗂️ *DAFTAR GENRE ANIME POPULER*\n━━━━━━━━━━━━━━━━━━━━━━\n${Object.entries(GENRE_CURATED).map(([g, l]) => `• *${g.toUpperCase()}* — cth: _${l[0]}_`).join('\n')}\n━━━━━━━━━━━━━━━━━━━━━━\n_Gunakan *.rekomanime <genre>* untuk rekomendasi lengkap._`;
  }, { noArg: true, desc: 'Daftar kategori genre anime populer' }),

  A('animesong', '<judul anime>', async t => {
    const s = await fetchJSON(`${JIKAN}/anime?q=${encodeURIComponent(t)}&limit=1&sfw=true`);
    const a = s?.data?.[0];
    if (!a) throw new Error(`Anime "${t}" tidak ditemukan.`);
    const th = await fetchJSON(`${JIKAN}/anime/${a.mal_id}/themes`);
    const ops = (th?.data?.openings || []).slice(0, 6);
    const eds = (th?.data?.endings || []).slice(0, 6);
    return `🎵 *SOUNDTRACK — ${a.title}*\n━━━━━━━━━━━━━━━━━━━━━━\n*Opening (OP):*\n${ops.length ? ops.map(x => `• ${x}`).join('\n') : '• Tidak tercatat'}\n\n*Ending (ED):*\n${eds.length ? eds.map(x => `• ${x}`).join('\n') : '• Tidak tercatat'}`;
  }, { desc: 'Daftar lagu Opening & Ending sebuah anime' }),

  A('animequote', '[kata kunci]', t => {
    if (t) {
      const q = t.toLowerCase();
      const found = ANIME_QUOTES.filter(([quote, src]) => quote.toLowerCase().includes(q) || src.toLowerCase().includes(q));
      if (found.length) {
        const [quote, src] = pick(found);
        return `💬 *ANIME QUOTE*\n\n_${quote}_\n— *${src}*`;
      }
    }
    const [quote, src] = pick(ANIME_QUOTES);
    return `💬 *ANIME QUOTE*\n\n_${quote}_\n— *${src}*`;
  }, { noArg: true, aliases: ['quotesanime'], desc: 'Kutipan ikonik karakter anime' }),

  {
    name: 'animewallpaper',
    aliases: ['wpnime'],
    category: 'anime',
    cooldown: 4,
    description: 'Wallpaper anime SFW acak untuk HP/Desktop',
    async execute({ sock, m }) {
      try {
        const data = await fetchJSON('https://api.waifu.pics/sfw/waifu');
        if (!data?.url) throw new Error('Wallpaper tidak tersedia.');
        await sendImageUrl(sock, m, data.url, '🖼️ *ANIME WALLPAPER (SFW)*\n_Siap disimpan sebagai wallpaper._');
      } catch (e) {
        await sock.sendMessage(m.chat, { text: `⚠️ Gagal mengambil wallpaper: ${e.message}` }, { quoted: m });
      }
    }
  }
];

module.exports = [...coreAnimeCmds, ...waifuPicCmds, ...nekosBestCmds];
