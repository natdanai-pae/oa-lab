# ทดสอบหลายบัญชีด้วย OA Lab 0.8.0-dev.1

## เริ่มในเครื่อง

ใช้ Node.js 22 ขึ้นไป Google Chrome และฟอนต์ไทยสำหรับรายงาน แตก ZIP โครงการแล้วรัน `npm ci` ครั้งแรก ตามด้วย `npm start` เปิด **ลอง 5 ชุดทดสอบพร้อมรายงาน** เลือกบทบาท สาขา และโปรไฟล์ กด **รันชุดทดสอบ** แล้วเปิด HTML ดูภาพและขั้นตอน หรือ PDF ดูผลย่อ

![เลือกผู้พิทักษ์สาขา A และสองโปรไฟล์](flows.png)

ถ้าใช้คำสั่ง ให้เลือกชื่อโฟลเดอร์ผลที่ยังไม่มีอยู่ แต่ละชุดทำงานได้ด้วยไฟล์ตัวอย่างในโครงการ

```sh
npm run bot -- --flow branches --platform both --out oa-run-branches
npm run bot -- --flow consent --role custodian --branch A --out oa-run-custodian
npm run bot -- --flow tracking --out oa-run-tracking
npm run bot -- --flow dialogue --out oa-run-dialogue
npm run bot -- --flow notifications --out oa-run-notices
npm run bot -- --flow duplicate --out oa-run-negative
```

| ชุด | ผลที่ควรได้ | สิ่งที่ตรวจ |
|---|---|---|
| [branches](../runner/branches.json) | 22/22 เมื่อเลือก both | พนักงาน A และ B กับลิงก์ A และ B ทั้งก่อนและหลังเข้าใช้ เพิ่มยกเลิก หมดอายุ และสลับบัญชีระหว่างดูรูป |
| [consent](../runner/consent.json) | 1/1 ตามคำสั่ง หรือ 7/7 เมื่อเอาตัวกรองออก | ถอนหนึ่งในสี่กิจกรรมแล้วเปิดซ้ำ ตรวจผู้แทน ผู้ตรวจ เอกสารและการยืนยันตามลำดับ |
| [notifications](../runner/notifications.json) | 2/2 | ส่งครั้งแรก ลองซ้ำ โหลดซ้ำ เริ่มรายการใหม่ และบัญชีที่ไม่ควรส่ง |
| [tracking](tracking.md) | 1/1 | เทียบเวลาเปิดทีละฉบับระหว่างผู้รับกับเจ้าหน้าที่ |
| [dialogue](dialogue.md) | 4/4 | ผูกบัญชี เปลี่ยนเมนูและสาขา ตอบการ์ดอ้างอิง และตรวจการส่งซ้ำ |
| [duplicate](../runner/duplicate.json) | **0/1 และรหัสออก 1** | จงใจส่งซ้ำ ขั้น 4 ควรระบุว่าคาด 1 พบ 2 และขึ้น [ตรวจพบตามคาด](evidence.md) 1/1 บน Dashboard เมื่อใช้โปรไฟล์เดียว |

ชุดหลักใช้โปรไฟล์ iOS ใน Chrome เมื่อไม่ได้เลือกโปรไฟล์อื่น เลือก `--platform both` เพื่อเพิ่ม Android หรือดู [การรันด้วย WebKit](diagnostics.md) ใช้ `--role` และ `--branch` กับ `--flow` หรือ `--suite` เพื่อเลือกผู้เริ่มงาน ผู้ร่วมทดสอบในรายการเดียวกันยังอยู่ครบ ตัวอย่างใช้ employee, owner, guardian, custodian และ reviewer

## เปลี่ยนเป็นเว็บ QA ของคุณ

1. ใช้เฉพาะเว็บ static ที่เชื่อถือได้และข้อมูลสมมติ วางเว็บใต้โฟลเดอร์ชุดทดสอบ ตัวอย่างเช่น `local/web/index.html` ถ้าเว็บ import SDK ใน JavaScript ให้ดู [ตัวช่วยสำหรับ Vite](../connect/VITE.md)
2. คัดลอกชุด JSON ที่ใกล้เคียงมาเป็น `local/suite.json` เปลี่ยน `dir` เป็น `web` ระบุเมนู รหัส LIFF สมมติ บัญชี คำตอบ API และ selector ที่ตรงกับเว็บ ดู [โครงสร้างเดิม](../runner/README.md) ถ้ามีเพียงลิงก์สาธารณะ ใช้ [หน้าเปิดลิงก์](../GUIDE.md) จดผลเอง
3. รันสองรอบ เทียบผลเดิมและตรวจกรณีที่หาย ถ้าเจอปัญหาเริ่ม LIFF หรือขาดคำตอบ API ให้กลับไปตรวจขั้น 1 และ 2 เก็บโฟลเดอร์ที่ล้มเหลวไว้

```sh
npm run bot -- --suite local/suite.json --out oa-run-before
npm run bot -- --suite local/suite.json --baseline oa-run-before/report.json --out oa-run-after
```

ใส่คำตอบใน `fixtures` ของโครงการ แยกผู้เรียกด้วย `when` ที่ตรงกับ id, role หรือ branch ของบัญชีสมมติ ถ้าคำตอบมากกว่าหนึ่งข้อใช้ได้กับผู้เรียกเดียวกัน ระบบจะปฏิเสธชุดทดสอบ เมื่อเส้นทางมีตัวอย่างที่ระบุ query ต้องส่งพารามิเตอร์ให้ครบ ชื่อพารามิเตอร์ต่างกันสลับลำดับได้ ถ้าใช้เฉพาะ path เปล่าจะละเว้น query ตามรุ่นก่อนเสมอ ไม่มีการตรวจ request body

```json
[
  {"path":"/api/report?branch=A","when":{"user":"employee-a","branch":"A"},"json":{"percent":68}},
  {"path":"/api/report?branch=A","when":{"role":"employee","branch":"B"},"status":403,"json":{"error":"denied"}}
]
```

| ขั้นใน steps | วิธีใช้ |
|---|---|
| `switchUser` | ระบุ id ใน `value` ของผู้เริ่มหรือคนใน `actors` สลับบัญชีแล้วเปิดหน้าเดิม ใช้พื้นที่เว็บร่วมกันในกรณีเดียวเพื่อจับข้อมูลค้าง |
| `reload`, `back`, `expireSession` | โหลดหน้า ย้อนกลับ หรือให้บัญชีปัจจุบันออกจากระบบแล้วโหลดใหม่ ตรวจต่อด้วย `expectURL` และ `expectLoggedIn` ที่รับ true หรือ false |
| `loginOutcome` | ตั้งที่โครงการหรือบัญชีเป็น success หรือ cancel คู่กับ `loggedIn:false` เว็บต้องเรียก `liff.login()` เอง ใช้ลิงก์กลับภายในเว็บทดสอบเท่านั้น |
| `expectHidden`, `expectDisabled`, `expectChecked` | ระบุ selector เพื่อตรวจว่าซ่อน ปิดปุ่ม หรือตรวจสถานะที่เลือกโดยใส่ true หรือ false ใน value |
| `expectAbsentText` | ระบุข้อความห้ามแสดงใน value ตรวจข้อความที่แสดงเมื่อถึงขั้นนี้ ควรตรวจก่อนและหลังสถานะโหลดเสร็จ |
| `expectAPI` | ระบุ method, status และ path ใน value ตรวจคำตอบจำลองในหน้าเอกสารปัจจุบัน ถ้าระบุ query ให้ใส่ลำดับเดียวกับคำขอ |
| `expectNoRequest`, `expectRequestCount` | ระบุ path ใน value ตัวหลังต้องมี count ตรวจเฉพาะผู้ใช้และช่วงปัจจุบัน |
| `attachDemo` | ระบุ selector ของช่องไฟล์ และ value เป็น proof.pdf ตัวรันสร้าง PDF ตัวอย่างในหน่วยความจำ |
| `checkpoint`, `attempt` | ตั้งชื่อช่วงและรอบลองด้วย value ที่ไม่ซ้ำ ใช้ก่อนเริ่มกิจกรรม ตรวจผลก่อนเปลี่ยนช่วง |
| `expectSent`, `expectSentCount` | ตัวแรกตรวจข้อความตรง value หนึ่งข้อความพอดีโดยปริยาย ตัวหลังต้องใส่ count เช่น 0 หรือ 1 ระบุ unit เป็น messages หรือ calls ได้ |

ตัวอย่างตรวจไม่ให้การลองครั้งที่สองเพิ่มข้อความ

```json
[
  {"action":"checkpoint","value":"notice-01"},
  {"action":"click","selector":"#send"},
  {"action":"attempt","value":"retry"},
  {"action":"click","selector":"#retry"},
  {"action":"expectSentCount","recipient":"staff-a","eventId":"notice-01","count":1},
  {"action":"expectSentCount","attempt":"retry","count":0}
]
```

ตัวนับผูก eventId กับช่วง checkpoint และ recipient กับบัญชีจำลองที่เรียก sendMessages ในห้องทดสอบ ตรวจซ้ำก่อนจบเคส เหตุการณ์ที่ช้าข้ามช่วงจะตกในช่วงที่สังเกตเห็น ให้รอข้อความหรือสถานะจบงานของเว็บก่อนเปลี่ยนช่วง การนับนี้ไม่ยืนยันผู้รับหรือการนำส่งจากระบบ LINE

## บันทึกผลตรวจบนมือถือแยกจากผลจำลอง

ใช้ [แบบฟอร์มในรายงาน](evidence.md) เพื่อบันทึกทั้ง API, LINE และมือถือได้ในรอบเดียว หากต้องการบันทึกเฉพาะมือถือผ่าน JSON แบบเดิม ใช้คำสั่งด้านล่าง

```sh
npm run device -- template oa-run-before observations.json
```

เปิดไฟล์ JSON คงหมายเลขเคสและค่าแฮชเดิมครบทุกแถว เว้น pending ไว้ถ้ายังไม่ได้ตรวจ เมื่อคนทดสอบมีหลักฐานจึงใช้ verified หรือ failed พร้อมรหัสอ้างอิงสมมติและเวลาจริงที่มีเขตเวลา เช่น `{"case":1,"device":"verified","reference":"QA-100","checkedAt":"2026-01-02T10:30:00+07:00"}` ห้ามใส่ลิงก์หรือรายละเอียดส่วนบุคคล จากนั้นรัน

```sh
npm run device -- record oa-run-before observations.json oa-run-reviewed
```

ผลใหม่อยู่คนละโฟลเดอร์ มีตัวเลขจำลองแยกจากสิ่งที่คนบันทึก การตรวจรับยังรอยืนยัน ระบบไม่ตรวจหลักฐานภายนอกเอง การเทียบรอบใหม่ไม่คัดลอกผลยืนยันเดิม เก็บ HTML, CSV, JSON และภาพไว้ในเครื่อง ตรวจ PDF ที่ใช้รหัสแทนชื่อก่อนแชร์
