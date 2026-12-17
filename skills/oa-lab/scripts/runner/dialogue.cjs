'use strict';
const assert=require('node:assert/strict');
const {APP}=require('./offline.cjs');
const {richMenu}=require('./menu.cjs');

const stages=['pressed','accepted','visible','read'];
const labels={none:'ไม่มีรายการ',pressed:'กดส่ง',accepted:'รับคำขอ',visible:'ปรากฏในแชต',read:'เปิดอ่าน'};
function validId(id) {
  assert(typeof id==='string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id),'ใช้รหัสข้อความสมมติ 1–64 ตัว');
}
function mismatch(code,reason){
  throw Object.assign(Error(reason),{oaFailureCode:code});
}
function dialogue(page) {
  const menu=richMenu(page);
  let serial=0,pending;
  // A QA page must acknowledge this custom event and render a fresh, correlated reply.
  // No network calls or claims about Messaging API receipts are made by the bridge.
  return async function handle(step,record,account,doc) {
    const {action,selector,value,quotedMessageId,messageId}=step;
    if(!['quoteMessage','expectReply','expectDelivery','expectRichMenu','tapRichMenu'].includes(action)) return false;
    assert(new URL(page.url()).origin===APP,'ใช้ได้เฉพาะเว็บ QA ในเครื่อง');
    if(action==='expectRichMenu'||action==='tapRichMenu') return menu(step,record,account,doc);
    const userId=account.config.profile.userId;
    if(action==='quoteMessage'){
      validId(quotedMessageId);
      assert(typeof value==='string' && value.trim() && value.length<=500,'ระบุคำถามสมมติที่ต้องการตอบกลับ');
      const id='qa-reply-'+(++serial);
      const detail={type:'message',source:{type:'user',userId},
        message:{type:'text',id,quotedMessageId,text:account.expand(value)}};
      const received=await page.evaluate(input=>{
        if(window.liff?.getContext()?.userId!==input.source.userId) return false;
        return !window.dispatchEvent(new CustomEvent('oa-lab:message',{detail:input,cancelable:true}));
      },detail);
      if(!received) mismatch('quote_unhandled','หน้า QA ยังไม่รับเหตุการณ์ oa-lab:message ของบัญชีนี้');
      pending={id,quotedMessageId,account,doc};
      Object.assign(record,{quotedMessageId,messageId:id});
      return true;
    }
    assert(typeof selector==='string' && selector.trim(),'ระบุ selector ของผลลัพธ์');
    const element=page.locator(selector);
    await element.waitFor({state:'visible'});
    if(action==='expectReply'){
      validId(quotedMessageId);
      assert(pending && pending.account===account && pending.doc===doc &&
        pending.quotedMessageId===quotedMessageId,'ต้องถามถึงการ์ดนี้ในหน้าและบัญชีเดียวกันก่อนตรวจคำตอบ');
      assert(typeof value==='string' && value.trim(),'ระบุข้อความที่คาด');
      const expected=account.expand(value).trim();
      Object.assign(record,{quotedMessageId,messageId:pending.id,expected:'ตรงการ์ดและคำตอบ'});
      const read=()=>element.evaluate(el=>({id:el.dataset.replyTo,source:el.dataset.quotedMessageId,text:el.innerText.trim()}));
      // An asynchronous answer can replace an earlier reply in the same visible element.
      const deadline=Date.now()+1800;
      let answer=await read();
      while(answer.id!==pending.id && Date.now()<deadline){
        await page.waitForTimeout(40);
        answer=await read();
      }
      record.actual=answer.id!==pending.id?'ผิดรอบคำถาม':answer.source!==quotedMessageId?'อ้างการ์ดผิด':
        answer.text!==expected?'ข้อความไม่ตรง':'ตรงการ์ดและคำตอบ';
      if(record.actual!==record.expected) mismatch(
        answer.id!==pending.id?'reply_stale':answer.source!==quotedMessageId?'reply_wrong_card':'reply_wrong_text',
        'การอ้างข้อความหรือคำตอบไม่ตรง');
      pending=undefined;
    } else {
      validId(messageId);
      assert(value==='none'||stages.includes(value),'ระบุขั้น none, pressed, accepted, visible หรือ read');
      const expected=stages.slice(0,stages.indexOf(value)+1);
      Object.assign(record,{messageId,expected:labels[value]});
      const ledger=await element.evaluate((el,id)=>({
        user:el.dataset.userId,
        chain:Array.from(el.querySelectorAll('[data-message-id]')).filter(row=>row.dataset.messageId===id)
          .map(row=>row.dataset.stage)
      }),messageId);
      const match=ledger.chain.length===expected.length && ledger.chain.every((stage,i)=>stage===expected[i]);
      record.actual=ledger.user!==userId?'ผิดบัญชี':match?labels[value]:ledger.chain.length?
        ledger.chain.slice(0,8).map(k=>stages.includes(k)?labels[k]:'ไม่ทราบขั้น').join(' → '):labels.none;
      if(ledger.user!==userId) mismatch('delivery_owner','บัญชีที่ส่งไม่ตรง');
      if(!match){
        const duplicates=new Set(ledger.chain).size!==ledger.chain.length;
        const early=ledger.chain.length<expected.length && ledger.chain.every((v,i)=>v===expected[i]);
        mismatch(duplicates?'delivery_duplicate':early?'delivery_incomplete':'delivery_order',
          'ลำดับขั้นส่งจำลองไม่ตรง อาจมีรายการขาดหรือซ้ำ');
      }
    }
    return true;
  };
}
module.exports={dialogue};
