# ทดสอบ OA Lab บน Android Emulator

ชุดนี้ใช้ macOS บน Apple Silicon และ Android System WebView ในเครื่องจำลอง Android 15 ไม่ต้องติดตั้ง Node.js หรือ Playwright สำหรับวิธีนี้

## ติดตั้งก่อนใช้งาน

1. ติดตั้ง Python 3.9 ขึ้นไปและ JDK 17 ตรวจด้วย `python3 --version` และ `/usr/libexec/java_home -v 17`
2. เปิด SDK Manager ใน Android Studio แล้วติดตั้ง Android Emulator, Android SDK Platform-Tools, Android SDK Build-Tools 35.0.0, Android SDK Platform 35 และ Google APIs ARM 64 v8a System Image สำหรับ API 35
3. สคริปต์ใช้ SDK ที่ `~/Library/Android/sdk` หากติดตั้งที่อื่นให้กำหนด `ANDROID_HOME` ใน Terminal ถ้าใช้ `sdkmanager` อยู่แล้ว สามารถติดตั้งส่วนประกอบข้างต้นด้วยคำสั่งนี้

```sh
sdkmanager "emulator" "platform-tools" "build-tools;35.0.0" "platforms;android-35" "system-images;android-35;google_apis;arm64-v8a"
```

## รันการทดสอบ

ดับเบิลคลิก `android/Run-Android.command` บน Mac หรือเรียกคำสั่งนี้ใน Terminal จากโฟลเดอร์หลักที่มี `OA-Lab.html`

```sh
./android/Run-Android.command
```

หากต้องการกำหนดโฟลเดอร์ผล ให้ระบุพาธใหม่ต่อท้ายคำสั่ง ตัวรันไม่ได้ดาวน์โหลดแพ็กเกจหรือเชื่อมบัญชี LINE การบูตเครื่องจำลองอาจใช้เวลาสักครู่

ชุดนี้ใช้ Android System WebView ใน Android 15 เปิดสำเนา `../OA-Lab.html` ที่ฝังในแอปทดสอบ จากนั้นสั่งกดเมนูเปิดฟอร์ม LIFF จำลอง ตรวจว่ามีชื่อผู้ใช้ ปิดฟอร์ม แล้วกดปุ่มรันผ่าน JavaScript และอ่านผล 6 กรณีจากหน้าเว็บ ถ้าผ่านไม่ครบโปรแกรมจะออกด้วยรหัสผิดพลาด

- ผลลัพธ์อยู่ในโฟลเดอร์ `android/results-วันเวลา` หรือโฟลเดอร์ใหม่ที่ระบุ เปิด `report.json` เพื่อดูผล รุ่น WebView และ SHA-256 ของไฟล์ที่รัน ดูภาพหน้าจอจาก `menu.png` `liff.png` และ `results.png`
- สร้าง Android Virtual Device และ ADB server ชั่วคราวแยกจากเครื่องเดิม ตรวจชื่อเครื่องก่อนติดตั้งแอป แล้วปิดและล้างพื้นที่ชั่วคราวเมื่อจบ ไม่มีสิทธิ์ INTERNET ในแอปทดสอบ
- ใช้เฉพาะไฟล์ตัวอย่างที่เชื่อถือได้ ไม่มีแอป LINE หรือบัญชีจริงในชุดนี้ ผลยังไม่ยืนยันการล็อกอิน การเปิด LIFF ผ่าน LINE การส่งข้อความ หรือการได้รับ webhook ของโครงการ
