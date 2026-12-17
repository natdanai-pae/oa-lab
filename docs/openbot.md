# สั่ง OpenBot ทดสอบ OA Lab 0.8.0-dev.1

ใช้ได้ 3 แบบตามของที่มี

| มีอะไร | สั่งอะไรได้ | ตรวจได้ถึงไหน |
|---|---|---|
| @ID หรือ LIFF สาธารณะ | เตรียม HTML และ QR | ผู้ใช้เปิดและตรวจหน้าจริงเอง อาจต้องเข้าระบบ |
| JSON ส่งออกจากคลัง | ให้ Chrome กดลิงก์ในไฟล์ แล้วดักคำขอไว้ในเครื่อง | ตรวจ URL ที่ปุ่มจะเปิดและการแสดง QR รายงานเป็น JSON |
| เว็บ QA พร้อมชุดทดสอบ หรือชุดสาธิต | กดเมนู กรอกข้อมูล เล่นซ้ำ เทียบผล | ตรวจเงื่อนไขใน LIFF จำลอง มีภาพและรายงานสี่รูปแบบ |

## ใช้ชุดที่มากับรุ่นพัฒนา

ใช้ `skills/oa-lab` ในโครงการ หรือแตก ZIP ของ Skill แล้วใช้โฟลเดอร์ที่มี SKILL.md [ดูขั้นตอนติดตั้งในเครื่อง](../skills/oa-lab/SKILL.md) เมื่อทดสอบตัวตรวจด้วย `--flow duplicate` ให้ดู `controls.detected` และ `unexpectedFailures` ควบคู่กับรหัสออก [ดูวิธีแปลผล](evidence.md)

## เพิ่มรุ่นสาธารณะ 0.7.0 จาก GitHub

1. ใน OpenBot Desktop เปิด **Marketplace → Skills** แล้ววางลิงก์นี้ในช่องค้นหา

   ```text
   https://github.com/natdanai-pae/oa-lab/tree/v0.7.0/skills/oa-lab
   ```

2. ตรวจรุ่นและไฟล์ของ **oa-lab** แล้วเลือก **Add to agents** เฉพาะ Agent ที่ต้องการ เอกสารนี้อ้างอิง [ตัวอ่าน GitHub ของ OpenBot Desktop 0.88.0](https://github.com/nightly-labs/openbot/blob/v0.88.0/src/main/github-skill-source.ts) การเพิ่มจาก GitHub โดยตรงแยกจากการขึ้นรายการสาธารณะของ Marketplace หาก GitHub จำกัดคำขอ ให้ลองภายหลัง หรือดาวน์โหลด [ชุด Skill](https://github.com/natdanai-pae/oa-lab/releases/download/v0.7.0/oa-lab-openbot.zip) มาใช้จากโฟลเดอร์ที่แตกไฟล์
3. ให้ Agent ใช้พื้นที่ QA ที่เชื่อถือได้และมีสิทธิ์รันคำสั่งกับเขียนรายงาน ตรวจ `node --version` ใช้ Node.js 22 ขึ้นไป คำสั่งเตรียมลิงก์ใช้เพียง Node.js ส่วนการสั่ง Chrome ทดสอบต้องมี Google Chrome, Playwright 1.66.0 และฟอนต์ไทยสำหรับ PDF เช่น Noto Sans Thai
4. ถ้าใช้โครงการเต็ม รัน `npm ci` ที่โฟลเดอร์หลักครั้งเดียว แล้วใช้คำสั่งด้านล่างได้ทันที ถ้าใช้เฉพาะ Skill ให้ติดตั้ง Playwright แยกในพื้นที่งานของ Agent ครั้งแรกด้วยคำสั่งนี้

   ```sh
   npm install --prefix .oa-lab-tools --ignore-scripts --no-save --no-package-lock playwright@1.66.0
   ```

   ก่อนรันในแต่ละ Terminal บน macOS หรือ Linux ตั้ง `export NODE_PATH="$PWD/.oa-lab-tools/node_modules"` ในพื้นที่งานเดิม บน PowerShell ใช้ `$env:NODE_PATH = Join-Path $PWD '.oa-lab-tools/node_modules'` ดู [คำสั่งของ Skill](../skills/oa-lab/SKILL.md)

## ข้อความสำหรับสั่ง Agent

> ใช้ oa-lab ทดสอบตัวอย่างจองคิว 2 ผู้ใช้จำลองบน iOS เก็บใน oa-run-a แล้วสรุปจำนวนผ่านและแนบ PDF

> ใช้ oa-lab รันชุดเดิมอีกครั้ง แต่ลดเหลือ 1 ผู้ใช้ เก็บใน oa-run-b เทียบกับ oa-run-a/report.json บอกด้วยว่ามีเคสหายไปไหม

รอบหลังควรแสดงผ่าน 1/1 ที่รัน แต่ขาด 1 กรณีจากรอบแรก จึงคืนสถานะ failed เก็บหลักฐานทั้งสองรอบไว้

> ตรวจปุ่มและ QR ของ oa-examples.json ด้วย oa-lab แบบออฟไลน์ รายงานว่ามีกี่ลิงก์ที่ไม่ได้สร้าง QR

> ใช้ oa-lab ทดสอบเว็บ qa/web ตาม qa/recording.json สรุปขั้นที่พลาดและไฟล์ภาพ ถ้ารันไม่ได้ให้บอกสาเหตุ

> ใช้ oa-lab เตรียม HTML กับ QR ให้ @linedevelopers และ https://liff.line.me/1656508316-k7jNojXm ยังไม่ต้องเปิดปลายทาง

## เลือกบทบาทหรือสาขา

ตัวอย่างคำขอ “ให้ oa-lab รันชุดสาธิตสาขา B ทั้งสองโปรไฟล์ แล้วแยกผลรายกรณี” ใช้คำสั่งแรกด้านล่าง ถ้าใช้เว็บ QA ของคุณให้ระบุไฟล์ชุดทดสอบแทนชุดสาธิต

```sh
npm run bot -- --flow branches --role employee --branch B --platform both --out oa-run-branch
npm run bot -- --flow consent --role custodian --branch A --out oa-run-sign
npm run bot -- --flow tracking --out oa-run-tracking
npm run bot -- --flow dialogue --out oa-run-dialogue
npm run bot -- --flow notifications --out oa-run-send
```

ตัวกรองเลือกผู้เริ่มงาน ผู้ร่วมลงนามยังอยู่ครบ ดู [รูปแบบชุดทดสอบ](flows.md) และ [การเลือก WebKit](diagnostics.md) ผลรันในเครื่องยืนยันเฉพาะคำสั่ง CLI และเว็บจำลอง ต้องตรวจการเรียกผ่าน Agent และการส่งจริงแยกกัน

## ลองคำสั่งโดยตรงจาก ZIP โครงการ

ใช้ชื่อโฟลเดอร์ใหม่ทุกครั้ง ไฟล์อินพุตและผลลัพธ์ของคำสั่งนี้ต้องอยู่ภายในพื้นที่งานปัจจุบัน เลือกคำสั่งให้ตรงกับข้อมูล

```sh
npm run bot -- --demo --project appointment --users 2 --platform ios --out oa-run-a
npm run bot -- --demo --project appointment --users 1 --platform ios --out oa-run-b --baseline oa-run-a/report.json
npm run bot -- --links examples/oa-examples.json --out oa-run-links
npm run bot -- --web runner/appointment --preset examples/appointment-recording.json --out oa-run-replay
npm run bot -- --suite starter/suite.json --out oa-run-starter
node skills/oa-lab/scripts/prepare.cjs --demo oa-links
```

ดูวิธีตรวจ [รายงานข้ามบทบาท](tracking.md) และ [อ้างการ์ดและการส่ง](dialogue.md) อ่านค่า `levels` จากผลของชุดจำลอง แยกแถวที่รอตรวจไว้จนกว่าผู้ทดสอบจะ [บันทึกหลักฐาน](evidence.md) การรันผ่าน CLI ยังไม่ยืนยันว่า Agent ในแชตหรือ LINE จริงทำงานสำเร็จ

สำหรับระบบอัตโนมัติเรียก `node skills/oa-lab/scripts/test.cjs` โดยตรง หรือ `npm run --silent bot --` เพื่อรับ JSON หนึ่งชุดที่ stdout รายการระหว่างรันออกทาง stderr รหัส 0 คือผ่านครบ รหัส 1 คือพบข้อผิดพลาดหรือกรณีเดิมหาย รหัส 2 คือเริ่มไม่ได้หรือหลักฐานไม่ครบ โหมดเตรียมลิงก์รายงาน `opened:false`

ใช้เฉพาะข้อมูลสมมติ เว็บ static ที่ไว้ใจได้ และลิงก์สาธารณะ ห้ามใส่รหัสผ่าน โทเคน หรือข้อมูลส่วนบุคคล รูป QR, HTML และชุดตั้งค่าอาจเผยลิงก์ทั้งหมด เก็บรายงานในเครื่อง ทบทวน PDF ก่อนแชร์ ผลจำลองยังต้องยืนยันแยกต่างหากบนมือถือใน LINE จริง

## สำหรับผู้พัฒนา

แก้ตัวรันที่ `runner/` และ `connect/` แล้วใช้ `node tools/sync-skill.cjs` เพื่อคัดลอกไฟล์ที่ระบุไว้เข้า Skill จากนั้นรัน `npm run test:bot` เพื่อตรวจความตรงกัน ทดสอบเตรียมลิงก์ สั่งรัน ตรวจความผิดพลาดและเทียบผล
