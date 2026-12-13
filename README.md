# OA Lab

ซ้อมกด Rich Menu เปิดฟอร์ม LIFF และสลับบัญชีทดสอบได้บนคอม โดยไม่ต้องล็อกอิน LINE ไม่มีการส่งข้อความจริงหรือขอรหัสผ่าน

**[ดาวน์โหลด OA-Lab.html](https://github.com/natdanai-pae/oa-lab/releases/download/v0.1.0/OA-Lab.html)** · [คู่มือภาษาไทยและตัวอย่างคำสั่ง](GUIDE.md) · [ดาวน์โหลดโค้ดทั้งชุด](https://github.com/natdanai-pae/oa-lab/archive/refs/heads/main.zip)

เปิดไฟล์ที่ดาวน์โหลดด้วย Chrome แล้วกด **เริ่มทดสอบ 6 กรณี** ได้เลย หรือเลือก “มะลิ” แล้วกด “จองคิว” บนจอจำลอง เลือกเวลา กดยืนยัน แล้วเปลี่ยนเป็น “ต้น” เพื่อตรวจว่าคิวของมะลิไม่ได้ติดมาด้วย

![หน้าจอ OA Lab พร้อมห้องแชต ตัวเลือกบัญชี และรายการทดสอบ](docs/preview.png)

## เลือกวิธีทดสอบ

| เป้าหมาย | วิธีเริ่ม | ขอบเขต |
| --- | --- | --- |
| ลองเมนูและฟอร์มในหน้าเดียว | เปิด `OA-Lab.html` | 2 โครงการตัวอย่าง × 3 บัญชี รวมกรณีปฏิเสธสิทธิ์ ข้อมูลอยู่ในหน่วยความจำของหน้านี้ |
| ตรวจว่าปุ่มเปิดลิงก์ถูกหรือเปล่า | นำเข้า [ภาพเมนู](examples/menu.png) กับ [JSON](examples/menu.json) ตาม[คู่มือ](GUIDE.md) | เทียบ URL เต็ม เปิดเฉพาะฟอร์มจำลอง ไม่มีการไปยังเว็บปลายทาง |
| รันเว็บรุ่นทดสอบของคุณ | [อ่านคู่มือ Playwright](runner/README.md) แล้วแก้สำเนา [sample.json](runner/sample.json) | ใช้เว็บที่ build ไว้ในเครื่องและรองรับ `window.liff` จำลอง มีรายงาน HTML, JSON และภาพรายขั้นตอน |
| ตรวจหน้า OA Lab ใน Android WebView | [อ่านคู่มือ Android](android/README.md) | ต้องมี Android SDK บน Mac ชิป Apple Silicon สร้างเครื่องจำลองชั่วคราว ไม่มีแอป LINE |

## เริ่มพัฒนาต่อ

ติดตั้ง Google Chrome, Node.js 20 ขึ้นไป และ npm แล้วใช้คำสั่งต่อไปนี้

```sh
git clone https://github.com/natdanai-pae/oa-lab.git
cd oa-lab
npm ci
npm test
node tests/smoke.cjs
```

- `npm test` ทดสอบเว็บตัวอย่าง 2 โครงการ × 3 บัญชี × 2 โปรไฟล์หน้าจอ รวม 12 กรณีใน Chrome เปิด `report.html` ในโฟลเดอร์ `oa-run-…` ที่สร้างขึ้น
- `node tests/smoke.cjs` ตรวจการแยกบัญชี การปฏิเสธสิทธิ์ และการจับลิงก์ผิดสาขาในหน้า OA Lab
- อยากเพิ่มปุ่มหรือสถานการณ์ใหม่ เริ่มที่ `projects`, `users`, `handle()` และ `simulate()` ใน `OA-Lab.html` ส่วนคำสั่ง LIFF จำลองของตัวรันอยู่ที่ `installMock()` ใน `runner/run.cjs`
- ยินดีรับ Issue และ Pull Request ที่มีขั้นตอนทำซ้ำ ผลที่คาด และผลที่พบ ใช้ข้อมูลสมมติเท่านั้น อย่าแนบโทเคน ข้อมูลผู้ใช้จริง หรือรายงานภายใน

## ก่อนใช้กับงานจริง

OA Lab เป็นโครงการอิสระ ใช้ตัวจำลองที่เขียนขึ้นเอง รองรับเพียงบางคำสั่งของ LIFF ใช้เฉพาะไฟล์ทดสอบจากแหล่งที่เชื่อถือได้ การปิดการเชื่อมต่อระหว่างทดสอบไม่ใช่ระบบกักกันโค้ดที่ไม่ปลอดภัย

ยืนยันการล็อกอิน การขอสิทธิ์ การแสดงผลจริงบนมือถือ การส่งข้อความถึงผู้รับ และ webhook บนระบบทดสอบจริงอีกครั้ง อ่านเพิ่มเติมจาก [LINE Developers เรื่อง LIFF Browser](https://developers.line.biz/en/docs/liff/overview/) และ [เหตุการณ์ webhook](https://developers.line.biz/en/docs/messaging-api/receiving-messages/)

เผยแพร่โค้ดภายใต้ [MIT License](LICENSE) · กระจอกบอกเจ๋ง
