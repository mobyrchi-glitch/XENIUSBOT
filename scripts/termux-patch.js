const fs = require('fs-extra');
const path = require('path');

const rootDir = path.join(__dirname, '..');
const nodeModules = path.join(rootDir, 'node_modules');
const shimsDir = path.join(rootDir, 'termux-shims');

if (!fs.existsSync(nodeModules)) {
  process.exit(0);
}

const shimTargets = [
  { pkg: 'sharp', shim: 'sharp.js' },
  { pkg: 'canvas', shim: 'canvas.js' },
  { pkg: 'ffmpeg-static', shim: 'ffmpeg-static.js' }
];

for (const item of shimTargets) {
  const pkgDir = path.join(nodeModules, item.pkg);
  const shimSrc = path.join(shimsDir, item.shim);
  if (fs.existsSync(shimSrc)) {
    fs.ensureDirSync(pkgDir);
    fs.copyFileSync(shimSrc, path.join(pkgDir, 'index.js'));
    fs.writeJsonSync(path.join(pkgDir, 'package.json'), {
      name: item.pkg,
      version: '1.0.0-xenius-shim',
      main: 'index.js'
    }, { spaces: 2 });
  }
}

console.log('[XENIUS PATCH] Termux/ARM64 compatibility shims verified.');
