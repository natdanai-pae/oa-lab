---
name: oa-lab
description: Runs offline LINE OA and LIFF tests for login, consent, form retention, report tracking, role menus, quoted replies and duplicate delivery. Compares reports and prepares launchers and QR codes from public links. ใช้เมื่อขอทดสอบ OA Lab หลายบัญชีหรือสาขา ตรวจฟอร์มหลังแตะ อ้างการ์ด ติดตามรายงาน เล่นซ้ำ หรือสรุปผลแยกตามหลักฐาน
---

# OA Lab 0.10.0

Use the directory containing this file as SKILL_ROOT. Run from the user's trusted QA workspace with permission to run local tools and create new output files. No LINE account, channel secret, MCP server or access token is required.

## Checklist

- [ ] 1. Choose the requested operation below. Use the demo only when the user asks for a sample. For business checks, use their own trusted static QA build and synthetic inputs. For public links alone, prepare a launcher or check an exported plan. Never infer login, ownership, webhook delivery, business success or a load test from link checks. Do not open, submit, message or publish to a live destination.
- [ ] 2. Check `node --version` for Node.js 22+. Preparation uses built-ins only. Browser tests require Google Chrome, Playwright 1.66.0 and a Thai font for PDF. Follow the setup below if needed. If tools are unavailable, state what is missing and offer [blank launcher](assets/OA-Links.html) for manual use. Do not claim a run.
- [ ] 3. Use [test.cjs](scripts/test.cjs) for checks or [prepare.cjs](scripts/prepare.cjs) for files. Use a fresh output folder in the workspace for each run. Pass paths as separate arguments. Keep chat text out of shell commands. Read structured input from approved local files. Never use personal data, real tokens, production fixtures or untrusted code.
- [ ] 4. Read stdout JSON even on exit 1. Verify files exist, totals match report.json and the mode is correct. For setup errors or a folder collision, return to step 2 or 3 and correct at most twice. Report unresolved errors. Preserve failed assertions and original evidence. Never edit a test to make it pass.
- [ ] 5. Reply in the user's language with mode, passed/total, failed step and reason, missing cases, regressions and fixes when available. Give the output path and the anonymous PDF when requested. Keep screenshots, HTML, CSV and JSON private unless explicitly requested and reviewed. No cross-project sharing.

## Setup for tests

In a full OA Lab checkout, use `npm ci` once at the root. For a separately installed skill, use an isolated tools folder in the trusted workspace. With installation permission, run the first line once, then set NODE_PATH for each shell. If blocked, report the dependency. Use a standard Chrome installation including for PDF creation. Only explicit WebKit checks also require the Playwright WebKit build. In the isolated setup run `node .oa-lab-tools/node_modules/playwright/cli.js install webkit` with installation permission. No other plugin is required for local CLI use.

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

- Use [runner](scripts/runner/run.cjs) via test.cjs for suites with assertions. [Offline browser](scripts/runner/offline.cjs), [comparison](scripts/runner/compare.cjs) and [reports](scripts/runner/report.cjs) are bundled. With a baseline, use the same engine and match project, synthetic user, platform, device model, role, branch and participants. Older iOS baselines with a different device will show missing cases. Missing cases cause exit 1 even if all current cases pass. Exit 2 indicates incomplete execution or invalid input.
- Use [saved settings](scripts/connect/replay.cjs) and [recorded steps](scripts/connect/record.cjs) through --web with one or more --preset files. Keep filenames stable for comparison. Review each recording before reuse. Business tests generate HTML, CSV, JSON, PDF and step screenshots.
- Use [link checker](scripts/check-links.cjs) through --links with an exported oa-lab.link-examples/1 plan. Report the count of offline button destinations checked and any skipped QR codes from report.json. Only JSON is produced. Requests are intercepted. The expected business text and real pages are not tested.

## Role and branch examples

For a requested example like “ทดสอบตัวอย่างสาขา B สองโปรไฟล์” or “ลองชุดยินยอมในบทบาทผู้พิทักษ์” run the matching local command.

```sh
node "$SKILL_ROOT/scripts/test.cjs" --flow branches --role employee --branch B --platform both --out oa-run-branch
node "$SKILL_ROOT/scripts/test.cjs" --flow consent --role custodian --branch A --out oa-run-consent
node "$SKILL_ROOT/scripts/test.cjs" --flow notifications --out oa-run-notices
node "$SKILL_ROOT/scripts/test.cjs" --flow tracking --out oa-run-tracking
node "$SKILL_ROOT/scripts/test.cjs" --flow dialogue --out oa-run-dialogue
node "$SKILL_ROOT/scripts/test.cjs" --flow duplicate --out oa-run-negative
```

- Choose [branches](scripts/runner/branches.json) for login, canceled login, expiration, account switch and denied data. Choose [consent](scripts/runner/consent.json) for withdrawal, mock proof and joint signing. Choose [notifications](scripts/runner/notifications.json) for retry counts. Only use [duplicate](scripts/runner/duplicate.json) as a requested negative control. It should exit 1 with step 4, expected 1, actual 2.
- Choose [tracking](scripts/runner/tracking.json) for report opens across roles. Read [observer checks](scripts/runner/tracking.cjs) for per-item changes. Choose [dialogue](scripts/runner/dialogue.json) for linked accounts, branch access and quoted replies. Check [dialogue actions](scripts/runner/dialogue.cjs) for simulated send stages.
- For slow polling in a custom suite, set each project's `tracking.observerTimeoutMs` in milliseconds (1–60000, default 3500). For example, use 13000 for a 10-second poll. Report `steps[].tracking.observedAfterMs` from the mock POST to the first matching screen, or null if no match. Set `tracking.repeatOpenStatus` to 200 only for a repeatable open (default 409) and check the second POST with `expectReportChange` and operation `reopen`. Preserve the first open time.
- For a before/after menu check in one session read [menu actions](scripts/runner/menu.cjs). Verify the active actor and displayed menu before and after the tap. For tracking, a scoped 403 must match the expected step and clear prior report data.
- For negative controls read [matching rules](scripts/runner/control.cjs). Preserve the raw exit code and pass count. In the duplicate example `--flow duplicate --platform ios --out oa-negative`, expect exit 1, 0/1 raw passes, `controls.detected` 1 and `unexpectedFailures` 0. Report missed and mismatched controls as problems. Never convert an unrelated 403 or startup failure to an expected result.
- When replaying a form guard, see [retention checks](scripts/connect/guard.cjs). Use only synthetic values. Never enter a real credential or signing URL.
- Read [evidence levels](scripts/runner/levels.cjs) for pending results. For manual observations point the tester to [the local form](scripts/runner/review.cjs) in review.html. Only when requested, apply a supplied observation file with [device.cjs](scripts/runner/device.cjs) using `record RUN observations.json NEW`. Never promote mock events into human observations.
- Check [selection](scripts/runner/select.cjs) for --role and --branch on --flow or --suite. Filters apply to the starting user. Other actors stay available. Choose --engine webkit only for iOS checks when installed. Never substitute a different engine silently. Default ios and android are Chrome profiles. Legacy presets and suites without display settings use the browser profile (iPhone 17 Pro or Pixel 7).
- Preserve saved display settings. For a requested device or size check [display options](scripts/runner/offline.cjs). For example, a suite project with `"iosDevice":"iPhone 16 Pro Max","viewportMode":"liff","liffInset":106` simulates a 440 × 850 web area. The inset is an estimate. Use `full` for the entire screen or `responsive` with `customViewport` for a supplied size. Report the profile and simulated dimensions separately from measurements on a real phone.
- See [scenario actions](scripts/runner/scenario.cjs) when interpreting event counts. A checkpoint separates event windows. An attempt labels retries inside that window. Calls to the mock and messages inside them differ. The recipient filter matches a simulated account. No message reaches LINE.
- Return per-case anonymous codes from cases. Report startup failures separately when the mock did not initialize. Keep pending device and acceptance states explicit. Running this CLI alone cannot verify a chat agent, delivery, actual authorization, signing or a device.

## Prepare public links

For “เตรียมหน้าเทสกับ QR ให้ @example” put `{"oa":"@example"}` in public-links.json. Accept oa or liff or both, never guess a pairing. For a public example only, use --demo instead of --stdin and omit input redirection.

```sh
node "$SKILL_ROOT/scripts/prepare.cjs" --stdin oa-links < public-links.json
```

The [URL and QR helper](scripts/runtime.cjs) produces OA-Links.html and one PNG per eligible link. Read skippedQr for links over 512 encoded bytes. Return these requested files locally and report `opened:false`. The files contain the supplied public URLs. A real launch may require login. Ask for a clean public URL if the input contains credentials or private parameters.
