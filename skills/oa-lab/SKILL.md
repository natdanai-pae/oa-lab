---
name: oa-lab
description: Runs offline LINE OA and LIFF browser tests, replays recorded QA steps, compares reports and checks exported link plans. Prepares launch pages and QR codes from public LINE links. ใช้เมื่อขอให้ทดสอบ OA Lab หลายผู้ใช้ ตรวจลิงก์ เล่นซ้ำ หรือสรุปผลทดสอบ LINE OA และ LIFF
---

# OA Lab 0.4.0

Use the directory containing this file as SKILL_ROOT. Run from the user's trusted QA workspace with permission to run local tools and create new output files. No LINE account, channel secret, MCP server or access token is required.

## Checklist

- [ ] 1. Choose the requested operation below. Use the demo only when the user asks for a sample. For business checks, use their own trusted static QA build and synthetic inputs. For public links alone, prepare a launcher or check an exported plan. Never infer login, ownership, webhook delivery, business success or a load test from link checks. Do not open, submit, message or publish to a live destination.
- [ ] 2. Check `node --version` for Node.js 22+. Preparation uses built-ins only. Browser tests require Google Chrome, Playwright 1.66.0 and a Thai font for PDF. Follow the setup below if needed. If tools are unavailable, state what is missing and offer [blank launcher](assets/OA-Links.html) for manual use. Do not claim a run.
- [ ] 3. Use [test.cjs](scripts/test.cjs) for checks or [prepare.cjs](scripts/prepare.cjs) for files. Use a fresh output folder in the workspace for each run. Pass paths as separate arguments. Keep chat text out of shell commands. Read structured input from approved local files. Never use personal data, real tokens, production fixtures or untrusted code.
- [ ] 4. Read stdout JSON even on exit 1. Verify files exist, totals match report.json and the mode is correct. For setup errors or a folder collision, return to step 2 or 3 and correct at most twice. Report unresolved errors. Preserve failed assertions and original evidence. Never edit a test to make it pass.
- [ ] 5. Reply in the user's language with mode, passed/total, failed step and reason, missing cases, regressions and fixes when available. Give the output path and the anonymous PDF when requested. Keep screenshots, HTML, CSV and JSON private unless explicitly requested and reviewed. No cross-project sharing.

## Setup for tests

In a full OA Lab checkout, use `npm ci` once at the root. For a separately installed skill, use an isolated tools folder in the trusted workspace. With installation permission, run the first line once, then set NODE_PATH for each shell. If blocked, report the dependency. Use a standard Chrome installation. No browser download is needed from Playwright.

```sh
npm install --prefix .oa-lab-tools --ignore-scripts --no-save --no-package-lock playwright@1.66.0
export NODE_PATH="$PWD/.oa-lab-tools/node_modules"
```

## Test operations

Set SKILL_ROOT to the actual installed directory. Pick one command matching the request. Example for “ทดสอบจองคิว 2 คนบน iOS แล้วสรุปผล” with the example project explicitly selected.

```sh
node "$SKILL_ROOT/scripts/test.cjs" --demo --project appointment --users 2 --platform ios --out oa-run-demo
```

Default demo uses [two example projects](scripts/runner/sample.json), three synthetic users and both mobile profiles. Optional filters are appointment or membership, 1–500 users per demo batch, and ios, android or both. These are sequential desktop Chrome sessions. A successful two-case run reports `"status":"passed","mode":"Offline LIFF mock / desktop Chromium mobile profiles only","total":2,"passed":2`.

```sh
node "$SKILL_ROOT/scripts/test.cjs" --suite qa/suite.json --out oa-run-first
node "$SKILL_ROOT/scripts/test.cjs" --suite qa/suite.json --baseline oa-run-first/report.json --out oa-run-next
node "$SKILL_ROOT/scripts/test.cjs" --web qa/web --preset qa/recording.json --out oa-run-replay
node "$SKILL_ROOT/scripts/test.cjs" --links oa-examples.json --out oa-run-links
```

- Use [runner](scripts/runner/run.cjs) via test.cjs for suites with assertions. [Offline browser](scripts/runner/offline.cjs), [comparison](scripts/runner/compare.cjs) and [reports](scripts/runner/report.cjs) are bundled. With a baseline, match project, synthetic user and platform. Missing cases cause exit 1 even if all current cases pass. Exit 2 indicates incomplete execution or invalid input.
- Use [saved settings](scripts/connect/replay.cjs) and [recorded steps](scripts/connect/record.cjs) through --web with one or more --preset files. Keep filenames stable for comparison. Review each recording before reuse. Business tests generate HTML, CSV, JSON, PDF and step screenshots.
- Use [link checker](scripts/check-links.cjs) through --links with an exported oa-lab.link-examples/1 plan. Report the count of offline button destinations checked and any skipped QR codes from report.json. Only JSON is produced. Requests are intercepted. The expected business text and real pages are not tested.

## Prepare public links

For “เตรียมหน้าเทสกับ QR ให้ @example” put `{"oa":"@example"}` in public-links.json. Accept oa or liff or both, never guess a pairing. For a public example only, use --demo instead of --stdin and omit input redirection.

```sh
node "$SKILL_ROOT/scripts/prepare.cjs" --stdin oa-links < public-links.json
```

The [URL and QR helper](scripts/runtime.cjs) produces OA-Links.html and one PNG per eligible link. Read skippedQr for links over 512 encoded bytes. Return these requested files locally and report `opened:false`. The files contain the supplied public URLs. A real launch may require login. Ask for a clean public URL if the input contains credentials or private parameters.
