'use strict';
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {APP}=require('../runner/offline.cjs');

// Keep the same narrow CSS syntax for DOM lookups and Playwright masks.
// No selector engines, piercing frames/shadow roots, arbitrary code or URLs.
const marker=/^(?:[a-z][a-z0-9-]*)?(?:[.#][a-z_][\w-]*|\[(?:name|role|type|data-testid|value)=(?:"[\w-]+"|'[\w-]+'|[a-z_][\w-]*)\])?$/i;
function validateGuard(config) {
  assert(config && typeof config==='object' && !Array.isArray(config) &&
    Object.keys(config).every(k=>['form','choice','field','hint','maskedDemo'].includes(k)), 'ตรวจการตั้งค่าฟอร์ม');
  for(const key of ['form','choice','field']){
    const s=config[key];
    assert(typeof s==='string' && s.trim()===s && s.length>0 && s.length<=160 &&
      s.split(' ').every(p=>p && marker.test(p)) && (key==='choice'||!s.includes('[value=')) && !/pass(word|code)|secret|token|api[-_]?key|otp|credit|cvv|cvc/i.test(s),
      'ระบุ CSS ของกรอบฟอร์ม ตัวเลือก และช่องกรอก เช่น #panel, #role และ #sample');
  }
  assert(new Set([config.form,config.choice,config.field]).size===3,'เลือกกรอบ ตัวเลือก และช่องกรอกคนละจุด');
  assert(config.hint===undefined || (typeof config.hint==='string' && config.hint.length<=180 &&
    !/https?:|www\.|\S+@\S+|[\w-]{32,}|(?:\d[ -]?){9}/i.test(config.hint)),'กรอกเฉพาะข้อความแนะนำที่ไม่เป็นข้อมูลส่วนบุคคล');
  assert(config.maskedDemo===undefined || typeof config.maskedDemo==='boolean','ตั้งค่าช่องปิดบังให้ถูกต้อง');
  return config;
}
const reasons={
  waiting:'กรอกค่าจำลองในแท็บมือถือแล้วแตะตัวเลือกที่กำหนด',
  checking:'กำลังตรวจค่าหลังแตะและรอ 1 วินาที',
  returned:'เปลี่ยนตัวเลือกแล้ว ฟอร์มและค่าเดิมอยู่ครบ รอแตะตัวเลือกที่ตั้งไว้',
  passed:'ตัวเลือก ฟอร์ม คำแนะนำที่กำหนด และค่าเดิมอยู่ครบ',
  form:'กรอบฟอร์มหาย เปลี่ยนหน้า หรือพบมากกว่าหนึ่งจุด',
  field:'ไม่พบช่องกรอกเดิมในฟอร์ม หรือพบมากกว่าหนึ่งช่อง',
  masked:'ช่องปิดบังรองรับเฉพาะข้อความ OA-LAB-DEMO ในฟอร์มทดสอบ',
  empty:'กรอกค่าจำลองก่อนแตะแล้วเปิดรอบใหม่',
  changed:'ค่าที่กรอกเปลี่ยนหรือถูกล้าง',
  choice:'ตัวเลือกไม่ได้ถูกเลือกหรือหาไม่พบในฟอร์ม',
  hint:'ไม่พบคำแนะนำที่กำหนดในฟอร์ม',
  click:'แตะแล้วไม่มีเหตุการณ์เลือก',
  navigation:'มีการเปิดหน้าใหม่หรือปิดหน้าขณะตรวจฟอร์ม'
};
// Only codes cross the browser boundary. The input value and DOM references
// live in this closure and are never returned, serialized or sent to the desk.
function observe({origin,guard,nonce}) {
  if (location.origin!==origin || self!==top) return;
  const publish=window.oaGuardEvent;
  const send=(code,phase)=>void publish(nonce,code,phase);
  const find=selector=>{
    const all=document.querySelectorAll(selector);
    return all.length===1 ? all[0] : null;
  };
  const visible=node=>{
    if(!node?.isConnected || !node.getClientRects().length || node.closest('[hidden],[inert],[aria-hidden=true]'))return false;
    for(let e=node;e;e=e.parentElement){
      const css=getComputedStyle(e);
      if(css.visibility!=='visible'||css.opacity==='0'||css.display==='none')return false;
    }
    return true;
  };
  const radios='input[type=radio],[role=radio]';
  function sameGroup(choice,peer,box){
    if(!choice?.matches(radios)||!peer?.matches(radios)||choice===peer||
       !box.contains(choice)||!box.contains(peer))return false;
    if(choice.matches('input[type=radio]')&&peer.matches('input[type=radio]')){
      if(choice.form!==peer.form)return false;
      if(choice.name||peer.name)return choice.name===peer.name;
    }
    // For custom controls require an explicit group, or an unambiguous pair.
    const scope='[role=radiogroup],fieldset', group=choice.closest(scope);
    return group && group===peer.closest(scope) &&
      (group.matches('[role=radiogroup]')||group.querySelectorAll(radios).length===2);
  }
  const checked=node=>node.matches('input[type=radio],input[type=checkbox]')?node.checked:
    node.matches('[role=radio][aria-checked=true],[role=checkbox][aria-checked=true]');
  let current, failed=false;
  function fail(code,phase){
    failed=true;
    current=null;
    send(code,phase);
  }
  function inspect(run,phase){
    if(current!==run||failed)return;
    const box=find(guard.form),field=find(guard.field),choice=find(guard.choice);
    if(!visible(box)||box!==run.box||location.href!==run.url)return fail('form',phase);
    if(!visible(field)||!box.contains(field))return fail('field',phase);
    if((guard.maskedDemo && field.type!=='password') || field.value!==run.value)return fail('changed',phase);
    if(!visible(choice)||!box.contains(choice))return fail('choice',phase);
    if(run.peer){
      if(!sameGroup(choice,run.peer,box)||!visible(run.peer)||!checked(run.peer)||checked(choice))
        return fail('choice',phase);
      // The configured hint belongs only to the original choice.
      if(phase!=='now')send('returned',phase);
      return;
    }
    if(!checked(choice))return fail('choice',phase);
    if(guard.hint && !box.innerText.includes(guard.hint))return fail('hint',phase);
    if(phase!=='now')send('passed',phase);
  }
  function begin(peer=null){
    const box=find(guard.form),field=find(guard.field);
    if(!visible(box))return fail('form','before');
    if(!visible(field)||!box.contains(field)||!field.matches('textarea,input')||
       field.closest('[inert],[data-oa-private],[data-oa-lab-private],:disabled,[aria-disabled=true]')||
       /one-time-code|current-password|new-password/.test(field.autocomplete))return fail('field','before');
    if(guard.maskedDemo || field.type==='password'){
      if(!guard.maskedDemo || field.type!=='password' || field.value!=='OA-LAB-DEMO')return fail('masked','before');
    }else if(!['text','search','url','textarea'].includes(field.type))return fail('field','before');
    if(!field.value.trim())return fail('empty','before');
    if(current && (box!==current.box||location.href!==current.url))return fail('form','before');
    if(current && current.value!==field.value)return fail('changed','before');
    current={box,url:location.href,value:guard.maskedDemo?'OA-LAB-DEMO':field.value,peer,clicked:false};
    send('checking','before');
    const run=current;
    setTimeout(()=>{if(current===run && !run.clicked)fail('click','now');},2000);
  }
  function schedule(phase){
    // Superseded click/resume timers cannot publish a stale verdict.
    const run=current={...current,clicked:true};
    setTimeout(()=>inspect(run,'now'),0);
    setTimeout(()=>inspect(run,phase),1000);
  }
  // Capture before blur. A return to another radio must start with a trusted
  // gesture in the same group. Scripted resets must still fail inspection.
  addEventListener('pointerdown',event=>{
    if(failed||!event.isTrusted)return;
    const node=event.target, control=node.closest?.('label')?.control;
    const target=node.closest?.(guard.choice)||control?.matches(guard.choice);
    const peer=target?null:node.closest?.(radios)||control;
    if(!target && (!current||!sameGroup(find(guard.choice),peer,current.box)))return;
    if(current && !current.clicked)return fail('click','now');
    if(current)inspect(current,'now');
    if(!failed)begin(peer);
  },true);
  addEventListener('click',event=>{
    if(failed||!event.isTrusted)return;
    // A native label dispatches a second click to its control.
    if(event.target.closest?.(guard.choice)){
      if(!current||current.clicked)begin();
      else if(current.peer)return fail('choice','now');
    }else if(!current?.peer?.contains(event.target)||current.clicked)return;
    if(!failed)schedule('later');
  },true);
  addEventListener('pagehide',()=>{if(current)fail('navigation','later');},true);
  function resume(event){
    if(!current?.clicked || (event.type==='visibilitychange' && document.hidden))return;
    send('checking','resume');
    schedule('resume');
  }
  addEventListener('resume',resume,true);
  document.addEventListener('visibilitychange',resume,true);
}
async function watchGuard(page,config,onUpdate=()=>{},beforeNavigation=true){
  const guard=validateGuard(config);
  let state={code:'waiting',message:reasons.waiting};
  const nonce=randomUUID();
  function change(code,phase){
    if(state.code==='failed')return;
    const where={before:'ก่อนแตะ',now:'หลังแตะทันที',later:'หลัง 1 วินาที',resume:'หลังกลับสู่หน้าเว็บ'}[phase];
    if(typeof code!=='string' || !['before','now','later','resume'].includes(phase) || !Object.hasOwn(reasons,code))return;
    const status=code==='returned'?'waiting':['checking','passed'].includes(code)?code:'failed';
    state={code:status,phase,message:where+' · '+reasons[code]};
    onUpdate();
  }
  await page.exposeBinding('oaGuardEvent',({frame},key,code,phase)=>{
    if(frame===page.mainFrame() && key===nonce)change(code,phase);
  });
  const data={guard,nonce,origin:APP};
  if(beforeNavigation)await page.addInitScript(observe,data);
  else await page.evaluate(observe,data);
  page.on('close',()=>{if(state.code!=='waiting'||state.phase)change('navigation','later');});
  return ()=>state;
}
async function checkRetention(page,config,watch){
  const guard=validateGuard(config);
  const state=watch || await watchGuard(page,guard,undefined,false);
  const field=page.locator(guard.field),choice=page.locator(guard.choice);
  let beforeTap;
  try{
    await field.waitFor({state:'visible'});
    await choice.waitFor({state:'visible'});
    assert(new URL(page.url()).origin===APP);
    assert(await field.evaluate((el,masked)=> (masked ? el.type==='password' && !el.value :
      ['text','search','url','textarea'].includes(el.type)) &&
      !/one-time-code|current-password|new-password/.test(el.autocomplete) &&
      !el.closest('[inert],[data-oa-private],[data-oa-lab-private],:disabled,[aria-disabled=true]'),guard.maskedDemo===true));
    assert(await choice.evaluate(el=>el.matches('input[type=radio],input[type=checkbox],[role=radio],[role=checkbox]') &&
      !el.closest('a,[type=submit],button:not([type=button]),[data-oa-private],[data-oa-lab-private],[inert],:disabled,[aria-disabled=true]')));
    await field.fill('OA-LAB-DEMO');
    beforeTap=state();
    await choice.tap();
  }catch{throw Error('ตรวจฟอร์มไม่ได้ ตรวจชนิดและตำแหน่งของตัวเลือกและช่องกรอก');}
  async function wait(previous,phase){
    const end=Date.now()+3500;
    while(Date.now()<end){
      const s=state();
      if(s.code==='failed')throw Error(s.message);
      if(s!==previous && s.code==='passed' && (!phase||s.phase===phase))return;
      await new Promise(r=>setTimeout(r,40));
    }
    throw Error('รอผลตรวจฟอร์มไม่สำเร็จ');
  }
  // The app itself may trigger a resume while the first check is pending.
  // Each action needs a fresh verdict, even when both finish in the same phase.
  await wait(beforeTap);
  const beforeResume=state();
  await page.evaluate(()=>document.dispatchEvent(new Event('resume',{bubbles:true})));
  await wait(beforeResume,'resume');
}
module.exports={validateGuard,watchGuard,checkRetention};
