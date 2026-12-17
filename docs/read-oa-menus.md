# อ่าน Rich Menu ของ OA มาใช้ใน Chrome

ใช้ Node.js 20 ขึ้นไปในโฟลเดอร์ OA Lab เมื่อคุณมีสิทธิ์อ่าน **เมนูที่สร้างด้วย Messaging API** และมี Channel access token ของช่องนั้นแล้ว ตัวอ่านทำงานเฉพาะเมื่อสั่งรันเอง แผง Chrome ไม่ต้องรับ token

หากสร้างเมนูด้วย **LINE Official Account Manager** ให้ใช้ภาพต้นฉบับในแผง Chrome ที่ **ภาพ / JSON** แล้วลากกรอบปุ่มและกำหนดลิงก์ หรือใช้ไฟล์ JSON พิกัดที่มีอยู่ [LINE แยกเมนูของ Manager กับ Messaging API](https://developers.line.biz/en/docs/messaging-api/rich-menus-overview/) จึงอ่านข้ามกันไม่ได้

## อ่านหนึ่งเมนู

ตัวอย่างสำหรับ zsh หรือ Bash บน Mac และ Linux รันคำสั่งทั้งชุดแล้ววาง token เมื่อมีข้อความถาม ขณะพิมพ์จะไม่มีตัวอักษรขึ้นจอ ใช้เฉพาะเครื่องที่ไว้ใจได้ อย่าใส่ token ในคำสั่ง ไฟล์โครงการ หรือแชต

```sh
(
  set +x
  printf 'Channel access token > '
  IFS= read -r -s secret || exit 1
  printf '\n'
  OA_LAB_LINE_CHANNEL_ACCESS_TOKEN="$secret" node tools/read-oa-menus.cjs \
    --project "ร้านตัวอย่าง" --role "ทั่วไป" --menu default --out "$HOME/oa-menu.json"
)
```

- `--menu default` อ่านเมนูเริ่มต้นของ OA หากรู้ Rich Menu ID ให้แทน `default` ด้วยรหัส `richmenu-…` ที่ได้จาก Messaging API
- `--project` ตั้งชื่อโครงการในเครื่องได้ถึง 64 ตัวอักษร `--role` ตั้งชื่อชุดปุ่มได้ถึง 50 ตัวอักษร ถ้าละไว้จะใช้ “ทั่วไป” ชื่อนี้ไม่มีผลต่อสิทธิ์หรือเมนูของผู้ใช้ LINE
- `--out` ต้องเป็นไฟล์ .json ใหม่ในโฟลเดอร์ที่มีอยู่ เขียนด้วยสิทธิ์ 0600 บนระบบ Unix เลือกโฟลเดอร์ส่วนตัวที่ไม่ซิงก์หรือเผยแพร่ เก็บภาพและลิงก์ไว้ในเครื่องเท่านั้น

เปิดแผง OA Lab ใน Chrome เลือก **นำเข้าและจัดการชุดเมนู → ชุดโครงการ OA Lab (.json)** เลือกไฟล์ ตรวจจำนวนรายการที่ชื่อโครงการและบทบาทซ้ำก่อนกด **นำเข้าชุดนี้** แล้วเลือกเมนูที่บันทึกไว้ ตรวจลิงก์ก่อนกด เพราะปุ่มอาจเปิดเว็บไซต์จริงซึ่งมีขั้นตอนเข้าสู่ระบบของตัวเอง

## สิ่งที่ตัวอ่านทำ

ตาม [Messaging API reference ของ LINE](https://developers.line.biz/en/reference/messaging-api/nojs/#get-default-rich-menu-id) ตัวอ่านใช้ GET เท่านั้นและไม่ตามการเปลี่ยนปลายทาง

1. ถ้าระบุ `default` อ่านรหัสจาก `api.line.me/v2/bot/user/all/richmenu` หากได้ HTTP 403 อาจตั้งเมนูผ่าน Manager หรือช่องทางอื่น ส่วน HTTP 404 หมายถึงยังไม่ได้ตั้งเมนูเริ่มต้น
2. อ่าน[ชื่อและพิกัดเมนู](https://developers.line.biz/en/reference/messaging-api/nojs/#get-rich-menu) จาก `api.line.me/v2/bot/richmenu/{richMenuId}`
3. อ่าน[ภาพ](https://developers.line.biz/en/reference/messaging-api/nojs/#download-rich-menu-image) จาก `api-data.line.me/v2/bot/richmenu/{richMenuId}/content` หากได้ HTTP 404 ให้ตรวจรหัสและตรวจว่าผูกภาพแล้ว

ตัวอ่านไม่ค้นหาบัญชีผู้ใช้ ไม่เปิดปลายทาง LIFF ไม่เปลี่ยนเมนูและไม่ส่งข้อความ ไฟล์ `oa-lab-menus/1` มีชื่อโครงการ บทบาท เมนู และภาพ PNG/JPEG ใช้กติกาเดียวกับแผง Chrome เพื่อตรวจพิกัด ตัดข้อมูล postback และข้อความที่จะส่ง และปิดปุ่มที่พบลิงก์ไม่ปลอดภัย แผงจะตรวจการเปิดภาพและสัดส่วนอีกครั้งตอนนำเข้า ควรตรวจภาพ ชื่อปุ่ม และลิงก์ด้วยตนเองก่อนแชร์ เนื่องจากอาจยังมีข้อมูลเฉพาะโครงการ

รัน `node --test tests/read-oa-menus.cjs` เพื่อทดสอบด้วยข้อมูลจำลองภายในเครื่อง ชุดทดสอบนี้ไม่ใช้ token จริงและไม่ยืนยันการเชื่อมต่อ OA จริง
