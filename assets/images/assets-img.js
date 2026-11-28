const path = require('path');

const IMAGES_DIR = __dirname;

const LOCAL_FILES = {
  banner: path.join(IMAGES_DIR, 'xenius-banner.png'),
  thumb: path.join(IMAGES_DIR, 'xenius-thumb.png')
};

// Seluruh aset visual menggunakan branding Xenius AI secara konsisten
const ASSETS_IMG = {
  // Utama & Menu Variants (v1 - v19)
  menuBanner: LOCAL_FILES.banner,
  menuThumb: LOCAL_FILES.thumb,
  allMenuBanner: LOCAL_FILES.banner,
  setMenuPreview: LOCAL_FILES.banner,

  // Sistem & Fitur
  welcomeBanner: LOCAL_FILES.banner,
  goodbyeBanner: LOCAL_FILES.banner,
  aiBanner: LOCAL_FILES.banner,
  rpgBanner: LOCAL_FILES.banner,
  profileThumb: LOCAL_FILES.thumb,
  ownerThumb: LOCAL_FILES.thumb,
  systemThumb: LOCAL_FILES.thumb,

  // Metadata AdReply WhatsApp
  adReply: {
    title: 'XENIUS AI • CYBER NEON v5.0',
    body: 'Next-Gen Multi-Variant Intelligence System',
    sourceUrl: 'https://xenius-ai.local/dashboard',
    mediaType: 1,
    renderLargerThumbnail: true
  }
};

module.exports = {
  LOCAL_FILES,
  ASSETS_IMG
};
