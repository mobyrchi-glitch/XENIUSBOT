const fs = require('fs');
const { LOCAL_FILES, ASSETS_IMG } = require('../assets/images/assets-img');

const bufferCache = new Map();

function loadBuffer(filePath) {
  if (bufferCache.has(filePath)) {
    return bufferCache.get(filePath);
  }
  if (fs.existsSync(filePath)) {
    const buf = fs.readFileSync(filePath);
    bufferCache.set(filePath, buf);
    return buf;
  }
  return null;
}

function getXeniusBanner() {
  return loadBuffer(LOCAL_FILES.banner);
}

function getXeniusThumb() {
  return loadBuffer(LOCAL_FILES.thumb);
}

function buildXeniusAdReply(customTitle, customBody, large = true) {
  const thumb = large ? getXeniusBanner() : getXeniusThumb();
  return {
    title: customTitle || ASSETS_IMG.adReply.title,
    body: customBody || ASSETS_IMG.adReply.body,
    thumbnail: thumb,
    sourceUrl: ASSETS_IMG.adReply.sourceUrl,
    mediaType: 1,
    renderLargerThumbnail: large
  };
}

module.exports = {
  getXeniusBanner,
  getXeniusThumb,
  buildXeniusAdReply
};
