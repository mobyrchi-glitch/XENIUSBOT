const { execSync } = require('child_process');
let binPath = '/data/data/com.termux/files/usr/bin/ffmpeg';
try {
  binPath = execSync('which ffmpeg').toString().trim() || binPath;
} catch (_) {}
module.exports = binPath;
