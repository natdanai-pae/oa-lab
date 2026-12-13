'use strict';
// Feed the user's actions to a local function. No LINE transport or signing.
const fs = require('node:fs');
const {createHash} = require('node:crypto');

function* actions(report) {
  if (report?.mode !== 'offline mock only' || !Array.isArray(report.cases)) {
    throw Error('ใช้ไฟล์ JSON จากปุ่มบันทึกผลของ OA-Lab.html');
  }
  for (const {project, account, events} of report.cases) {
    const userId = 'U' + createHash('sha256').update(JSON.stringify([project,account])).digest('hex').slice(0,32);
    const source = {type:'user', userId};
    // Use events once. Ignore the automaticRun snapshot and the chat display text.
    for (const {name, payload} of events) {
      if ((name === 'Rich Menu · message' || name === 'แป้นพิมพ์ · message') &&
          payload?.type === 'message' && typeof payload.text === 'string') {
        yield {type:'message', source, message:{type:'text',text:payload.text}};
      } else if (name === 'Rich Menu · postback' && payload?.type === 'postback' && typeof payload.data === 'string') {
        yield {type:'postback', source, postback:{data:payload.data}};
      }
    }
  }
}

// Replace this function with your own offline handler and mock its dependencies.
function reply(event) {
  if (event.type === 'postback' && event.postback.data === 'action=status') return 'ยังไม่มีรายการจองหนังสือ';
  if (event.type === 'message' && event.message.text === 'เวลาทำการ') return 'ห้องสมุดเปิด 9–17 น.';
  return 'สอบถามเวลาทำการหรือดูสถานะการจองได้ที่เมนู';
}

if (require.main === module) {
  if (!process.argv[2]) throw Error('node local/chat.cjs local/events.json');
  const report = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  let count = 0;
  for (const event of actions(report)) {
    console.log(JSON.stringify({type:event.type,reply:reply(event)}));
    count++;
  }
  if (!count) throw Error('กดปุ่มข้อความหรือ postback ก่อนบันทึกผลอีกครั้ง');
}
module.exports = {actions,reply};
