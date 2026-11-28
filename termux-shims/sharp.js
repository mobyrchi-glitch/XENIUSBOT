const Jimp = require('jimp');

function sharp(input) {
  let width = null;
  let height = null;
  let format = 'png';

  const api = {
    resize(w, h) {
      width = w || Jimp.AUTO;
      height = h || Jimp.AUTO;
      return api;
    },
    png() { format = 'png'; return api; },
    jpeg() { format = 'jpeg'; return api; },
    webp() { format = 'png'; return api; },
    toFormat(fmt) { format = fmt === 'jpg' ? 'jpeg' : 'png'; return api; },
    async toBuffer() {
      const img = await Jimp.read(input);
      if (width || height) {
        img.resize(width || Jimp.AUTO, height || Jimp.AUTO);
      }
      const mime = format === 'jpeg' ? Jimp.MIME_JPEG : Jimp.MIME_PNG;
      return img.getBufferAsync(mime);
    },
    async toFile(outPath) {
      const buf = await api.toBuffer();
      require('fs').writeFileSync(outPath, buf);
      return { size: buf.length };
    }
  };
  return api;
}

module.exports = sharp;
