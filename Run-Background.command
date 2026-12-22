#!/bin/zsh
set -eu
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "${0:A:h}"
if ! command -v node >/dev/null || ! node -e "process.exit(Number(process.versions.node.split('.')[0])<20?1:0)" || [[ ! -f node_modules/playwright/package.json ]]; then
  print -u2 'ต้องมี Node.js 20 ขึ้นไปและ Chrome ติดตั้ง Playwright ด้วย npm ci ในโฟลเดอร์นี้ก่อน'
  exit 1
fi
node runner/background.cjs start "$@"
print 'เริ่มทดสอบเบื้องหลังแล้ว ปิด Terminal ได้ ดูสถานะจาก status.html หรือใน OA Lab'
