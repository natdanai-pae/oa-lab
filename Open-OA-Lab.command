#!/bin/zsh
set -eu
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "${0:A:h}"
if ! command -v npm >/dev/null || ! node -e "process.exit(Number(process.versions.node.split('.')[0])<20?1:0)"; then
  print -u2 'กรุณาติดตั้ง Node.js 20 ขึ้นไป พร้อม npm และ Google Chrome'
  exit 1
fi
if [[ ! -d node_modules ]]; then
  print 'ครั้งแรกกำลังติดตั้ง Playwright จาก package-lock.json'
  npm ci --ignore-scripts --no-audit --no-fund
fi
npm start
