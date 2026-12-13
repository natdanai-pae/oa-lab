#!/bin/zsh
set -eu
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
here="${0:A:h}"
if ! command -v node >/dev/null; then
  print -u2 'ไม่พบ Node.js โปรดดู README.md ในโฟลเดอร์ runner'
  exit 1
fi
if [[ ! -f "$here/../node_modules/playwright/package.json" ]]; then
  print -u2 'ติดตั้ง Playwright ก่อนโดยรัน npm ci ในโฟลเดอร์หลักของ OA Lab'
  exit 1
fi
out="${1:-$here/results-$(date +%Y%m%d-%H%M%S)-$$}"
status_code=0
node "$here/run.cjs" "$here/sample.json" "$out" || status_code=$?
if [[ $# -eq 0 && -f "$out/report.html" ]]; then
  /usr/bin/open "$out/report.html"
fi
exit "$status_code"
