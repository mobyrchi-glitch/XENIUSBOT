#!/usr/bin/env bash
# ==============================================================================
# XENIUS AI v5.0 - CLEAN INSTALL & REINSTALL SCRIPT (TERMUX / LINUX ARM64)
# Owner: ARYA FIRMANSYAH
# ==============================================================================

set -e

GREEN='\033[0;32m'
CYAN='\033[0;36m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo -e "${CYAN}====================================================${NC}"
echo -e "${CYAN}   XENIUS AI v5.0 - INSTALASI BERSIH OTOMATIS       ${NC}"
echo -e "${CYAN}====================================================${NC}"

# 1. Backup session lama jika ada, lalu bersihkan session
if [ -d "session" ] && [ "$(ls -A session 2>/dev/null)" ]; then
  BACKUP_DIR="session_backup_$(date +%Y%m%d_%H%M%S)"
  mv session "$BACKUP_DIR"
  echo -e "${GREEN}[OK] Session lama diamankan ke: $BACKUP_DIR${NC}"
fi
mkdir -p session

# 2. Hapus node_modules dan lockfile lama
rm -rf node_modules package-lock.json
npm cache clean --force >/dev/null 2>&1 || true

# 3. Instal paket sistem jika dijalankan di Termux
if command -v pkg >/dev/null 2>&1; then
  echo -e "${YELLOW}[INFO] Memperbarui paket Termux...${NC}"
  pkg update -y && pkg upgrade -y
  pkg install -y nodejs-lts ffmpeg imagemagick libvips git python clang make pkg-config
fi

# 4. Instal modul NPM
echo -e "${YELLOW}[INFO] Menginstal dependensi Node.js Xenius AI...${NC}"
export SHARP_IGNORE_GLOBAL_LIBVIPS=0
export npm_config_build_from_source=false
npm install --legacy-peer-deps --no-audit --no-fund

# 5. Hapus addon native yang rawan gagal di ARM64 dan jalankan patch shim
rm -rf node_modules/@ffmpeg-installer \
       node_modules/ffmpeg-static \
       node_modules/@napi-rs/canvas \
       node_modules/skia-canvas
node scripts/termux-patch.js

echo -e "\n${GREEN}====================================================${NC}"
echo -e "${GREEN}   XENIUS AI v5.0 SIAP DIJALANKAN!                  ${NC}"
echo -e "${GREEN}====================================================${NC}"
echo -e "Jalankan perintah: ${YELLOW}npm start${NC}"
echo -e "Pairing code default: ${CYAN}XENIUSIN${NC}\n"
