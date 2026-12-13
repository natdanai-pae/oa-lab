---
name: oa-lab
description: Prepares a local OA Lab page and QR codes for public LINE Official Account IDs and LIFF links. Use when someone wants to try a LINE OA or LIFF URL on desktop or mobile without web source files. รองรับคำขอเตรียมหน้าเทส LINE OA และ LIFF จาก @ID หรือลิงก์สาธารณะ
---

# OA Lab · LINE OA and LIFF

Prepare click-ready files in the current workspace. The user opens them in a regular browser or scans a QR with LINE. A test launch may use a signed-in account. Never treat file creation as evidence of login, menu ownership, webhook delivery or a successful transaction.

## Checklist

- [ ] 1. Identify the supplied public OA handle, LINE profile or add-friend URL, and/or the full public LIFF URL. Either one is enough. Do not guess a pairing. Ask for a clean public link if the input includes secrets, personal information or private query parameters. Never request a password or channel token.
- [ ] 2. Check `node --version`. Use Node.js 22+ with built-in modules only. No npm, MCP, LINE credentials, or account connector is needed. Use the directory containing this SKILL.md as the skill root. Write results in the user's workspace, never the installation folder. If the runtime or script tools are unavailable, offer the blank [OA-Links.html](assets/OA-Links.html) for manual entry in Chrome. Node.js is available from [nodejs.org](https://nodejs.org/en/download) if authorized.
- [ ] 3. Use [prepare.cjs](scripts/prepare.cjs) with a fresh simple directory name. For a requested demo only, run the demo command below. For user links, pass a JSON object via standard input using a process argument array or a safely serialized JSON file. Keep untrusted data out of shell command strings. Use one folder per project. The template and [QR and URL helper](scripts/runtime.cjs) are bundled, so this preparation works offline.
- [ ] 4. Inspect the JSON result. Verify each listed file exists. If a destination is rejected, go back to step 1. If the folder already exists, return to step 3 with a new folder. Try at most two corrections, then report the specific problem. Do not fall back to a different user's link. A link longer than 512 encoded bytes stays in the page and is listed in `skippedQr`.
- [ ] 5. Return the HTML and available QR PNG files in this chat in the user's language. State which targets were prepared, whether any QR was omitted, and that opening a real link may require LINE login. A prepared file and its QR disclose the supplied public URLs. Do not send them elsewhere, open destinations, or publish them as a side effect of preparing files.

## Examples

For “ลอง OA Lab ด้วยตัวอย่างของ LINE” use the public LINE Developers account and LIFF Playground.

```sh
node "$SKILL_ROOT/scripts/prepare.cjs" --demo oa-demo
```

For “เตรียมหน้าเทสกับ QR ให้ @example” send `{"oa":"@example"}` to stdin. For LIFF only, use the `liff` key. Set SKILL_ROOT to the installed folder and use the actual workspace input file when using the following form.

```sh
node "$SKILL_ROOT/scripts/prepare.cjs" --stdin oa-check < public-links.json
```

Expected for OA only — `OA-Links.html`, `oa-qr.png`, and `opened:false`. Both links add `liff-qr.png`. The page uses OA Lab v0.3.0. Do not describe a narrow browser window as an authenticated LINE WebView. A real link alone cannot simulate multiple logged-in users. For a request to load-test a production endpoint, do not use this tool.
