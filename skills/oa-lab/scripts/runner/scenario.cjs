'use strict';
const assert=require('node:assert/strict');
const {APP,identity,installMock,fixtures}=require('./offline.cjs');
const {dialogue}=require('./dialogue.cjs');
const now=()=>new Date().toISOString();
const stamp=({id,role,branch})=>({actor:id,role,branch,at:now()});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const label=person=>({id:person.id,role:person.role,branch:person.branch});
function validateActors(project,user) {
  const people=[user,...(project.actors||[])];
  assert(people.every(x=>typeof x?.id==='string' && x.id.trim() && typeof x.displayName==='string' && x.displayName.trim()),'ระบุผู้ร่วมทดสอบพร้อมชื่อ');
  assert(new Set(people.map(x=>x.id)).size===people.length,'ชื่อผู้ร่วมทดสอบซ้ำ');
  for (const person of people) {
    assert(['success','cancel'].includes(person.loginOutcome??project.loginOutcome??'success'),'ตรวจผล loginOutcome');
    assert(typeof (person.loggedIn??true)==='boolean','ตรวจสถานะ loggedIn');
  }
  return people;
}
// Only generate a known in-memory PDF. Never accept a local file path or signature.
function demoPDF(){
  const text='BT /F1 13 Tf 40 700 Td (OA LAB DEMO - NOT A REAL DOCUMENT) Tj ET';
  const content=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+text.length+' >>\nstream\n'+text+'\nendstream'];
  let pdf='%PDF-1.4\n', index='xref\n0 6\n0000000000 65535 f \n';
  content.forEach((s,i)=>{
    index+=String(pdf.length).padStart(10,'0')+' 00000 n \n';
    pdf+=(i+1)+' 0 obj\n'+s+'\nendobj\n';
  });
  return Buffer.from(pdf+index+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+pdf.length+'\n%%EOF\n');
}
function scenario(page,project,user,platform,result) {
  const people=validateActors(project,user);
  const accounts=people.map((person,index)=>{
    const {profile,expand}=identity(project.identityId??project.id,person,platform);
    const lookup=fixtures(project.fixtures,expand,person);
    const config={app:APP,liffId:project.liffId,profile,platform,sessionKey:project.id,
      loggedIn:index===0?(project.loggedIn??person.loggedIn??true):(person.loggedIn??true),
      loginOutcome:person.loginOutcome??project.loginOutcome??'success'};
    return {person,config,lookup,expand};
  });
  const handleDialogue=dialogue(page);
  let current=accounts[0], checkpoint='', doc=0;
  const checkpoints=new Set(), attempts=new Set();
  let attempt;
  const requests=[], guards=[];
  const events=result.events;
  result.actors=people.slice(1).map(label);
  Object.assign(result,{role:user.role,branch:user.branch,verification:{device:'pending'},acceptance:'pending'});
  const tag=()=>({...stamp(current.person),document:doc,eventId:checkpoint,attempt});
  const event=({type,value})=>events.push({type,value,...tag()});
  function request(req) {
    const url=new URL(req.url());
    if (req.isNavigationRequest() && req.frame()===page.mainFrame() && url.origin===APP) doc++;
    requests.push({url,method:req.method(),...tag()});
  }
  const install=async()=>{
    // Only synthetic accounts are present in this isolated case. The browser retains
    // its web data on role changes so a stale view is detectable after navigation.
    const configs=JSON.stringify(accounts.map(a=>a.config));
    const code='if(location.origin==='+JSON.stringify(APP)+' && self===top){('+installMock.toString()+')('+
      configs+'[Number(sessionStorage.getItem("oa-lab.actor")||0)])}';
    await page.addInitScript({content:code});
  };
  async function settle(ms=160) {
    await page.waitForLoadState('domcontentloaded');
    await sleep(ms);
  }
  function countCheck(record,read,wanted,message,sticky=true) {
    record.expected=String(wanted);
    const check=()=>{
      const actual=read();
      record.actual=String(actual);
      if(actual!==wanted){
        const error=Error(message+' · คาด '+wanted+' พบ '+actual);
        if(['expectSent','expectSentCount'].includes(record.action)) {
          error.oaFailureCode=actual>wanted?'extra_send':'missing_send';
        }
        throw error;
      }
    };
    check();
    if(sticky) guards.push({record,check});
  }
  async function checkEventually(read,min) {
    const until=Date.now()+2200;
    while(read()<min && Date.now()<until) await sleep(40);
    await settle();
  }
  function finish(){
    for(const guard of guards){
      try{guard.check();} catch(e){return {record:guard.record,error:e};}
    }
  }
  async function ready(){
    assert.equal(new URL(page.url()).origin,APP,'เปิดได้เฉพาะหน้าเว็บทดสอบ');
    await page.waitForFunction(id=>window.liff?.id===id,current.config.liffId);
    const visible=await page.evaluate(()=>window.liff.getContext().userId);
    if(visible!==undefined) assert.equal(visible,current.config.profile.userId,'บัญชีหลังเปิดหน้าไม่ตรง');
  }
  async function handle(step,record) {
    const {action,selector,value}=step;
    const expand=current.expand;
    const element=selector ? page.locator(selector) : null;
    if(await handleDialogue(step,record,current,doc)) return true;
    if(action==='switchUser') {
      const i=accounts.findIndex(x=>x.person.id===value);
      assert(i>=0,'ต้องเลือกบัญชีที่อยู่ในเคสนี้');
      assert(new URL(page.url()).origin===APP,'เปลี่ยนบัญชีได้ในหน้าทดสอบเท่านั้น');
      await page.evaluate(index=>sessionStorage.setItem('oa-lab.actor',String(index)),i);
      current=accounts[i];
      Object.assign(record,stamp(current.person));
      event({type:'switchUser',value});
      await page.reload({waitUntil:'load'});
      await ready();
    } else if(action==='back') {
      const before=page.url();
      await page.goBack({waitUntil:'load',timeout:4000});
      assert(page.url()!==before,'ไม่พบหน้าเดิมที่จะย้อนกลับ');
      await ready();
    } else if(action==='reload') {
      await page.reload({waitUntil:'load'});
      await ready();
    } else if(action==='expireSession') {
      await Promise.all([page.waitForEvent('domcontentloaded'),page.evaluate(()=>window.__oaExpire())]);
      await ready();
    } else if(action==='attachDemo') {
      assert(value==='proof.pdf' && element,'แนบได้เฉพาะ proof.pdf ที่สร้างในหน่วยความจำ');
      await element.setInputFiles({name:'proof.pdf',mimeType:'application/pdf',buffer:demoPDF()});
    } else if(action==='expectChecked') {
      assert(element && typeof value==='boolean','ระบุ selector และ true หรือ false');
      await element.waitFor({state:'visible'});
      record.expected=String(value);
      record.actual=String(await element.isChecked());
      assert.equal(record.actual,record.expected,'ค่าที่เลือกไม่ตรง');
    } else if(action==='expectLoggedIn') {
      assert(typeof value==='boolean','ใช้ true หรือ false');
      record.expected=String(value);
      record.actual=String(await page.evaluate(()=>window.liff?.isLoggedIn()));
      assert.equal(record.actual,record.expected,'สถานะเข้าระบบไม่ตรง');
    } else if(action==='expectHidden' || action==='expectDisabled' || action==='expectAbsentText') {
      await settle();
      if(action==='expectDisabled') {
        assert(element,'ระบุปุ่มที่จะตรวจ');
        await element.waitFor({state:'visible'});
        record.expected='กดไม่ได้';
        record.actual=await element.isDisabled()?'กดไม่ได้':'กดได้';
      } else {
        record.expected='ไม่พบ';
        if(action==='expectHidden') {
          assert(element,'ระบุ selector');
          const all=await element.all();
          record.actual=(await Promise.all(all.map(el=>el.isVisible()))).some(Boolean)?'มองเห็น':'ไม่พบ';
        } else {
          const term=expand(value).trim();
          assert(term,'ระบุข้อความที่ห้ามแสดง');
          record.actual=(await page.locator('body').innerText()).includes(term)?'พบข้อความ':'ไม่พบ';
        }
      }
      assert.equal(record.actual,record.expected,'เงื่อนไขการมองเห็นหรือการกดไม่ตรง');
    } else if(action==='checkpoint') {
      assert(typeof value==='string' && value.trim() && !checkpoints.has(value),'ระบุชื่อช่วงทดสอบที่ไม่ซ้ำ');
      checkpoints.add(value);checkpoint=value;attempt=undefined;
      event({type:'checkpoint',value});
    } else if(action==='attempt') {
      const pair=JSON.stringify([checkpoint,value]);
      assert(typeof value==='string' && value.trim() && !attempts.has(pair),'ตั้งชื่อรอบลองใหม่ในช่วงนี้ไม่ซ้ำกัน');
      attempts.add(pair);
      attempt=value;
      event({type:'attempt',value});
    } else if(action==='expectSentCount' || action==='expectSent') {
      const wanted=step.count??(action==='expectSent'?1:undefined);
      assert(Number.isSafeInteger(wanted)&&wanted>=0,'ระบุจำนวนข้อความที่ต้องการ');
      const text=value===undefined?undefined:expand(value);
      assert(action!=='expectSent'||text,'ระบุข้อความที่คาด');
      const who=step.recipient;
      assert(who===undefined||people.some(p=>p.id===who),'ผู้รับต้องเป็นบัญชีจำลองในเคส');
      const key=step.eventId??checkpoint;
      assert(key===''||checkpoints.has(key),'ไม่พบช่วงทดสอบที่ระบุ');
      assert(step.unit===undefined||['messages','calls'].includes(step.unit),'ใช้ messages หรือ calls');
      if(step.attempt!==undefined) assert(attempts.has(JSON.stringify([key,step.attempt])),'ไม่พบรอบลองใหม่');
      Object.assign(record,{eventId:key,recipient:who,attempt:step.attempt,unit:step.unit||'messages'});
      const read=()=>events.filter(e=>e.type==='sent' && (!who||who===e.actor) && e.eventId===key &&
        (step.attempt===undefined||e.attempt===step.attempt))
        .reduce((n,e)=>{
          const matching=e.value.filter(m=>text===undefined||(m.type==='text' && m.text===text)).length;
          return n+(step.unit==='calls'?Number(matching>0):matching);
        },0);
      await checkEventually(read,wanted);
      countCheck(record,read,wanted,'จำนวนส่งจำลองไม่ตรง');
    } else if(['expectNoRequest','expectRequestCount','expectAPI'].includes(action)){
      const raw=expand(value);
      assert(/^\/(?![\/\\])|^https:\/\//.test(raw),'ตรวจเส้นทางคำขอ');
      const url=new URL(raw,APP);
      assert(!url.hash&&!url.username&&!url.password,'ตรวจเส้นทางคำขอ');
      const method=step.method?.toUpperCase();
      const actor=current.person.id, currentDoc=doc;
      const match=u=>u.origin===url.origin && u.pathname===url.pathname && (!url.search || u.search===url.search);
      if(action==='expectAPI'){
        assert(Number.isInteger(step.status) && method,'ระบุ method และ status');
        const statuses=()=>events.filter(e=>e.type==='fixture' && e.actor===actor && e.document===currentDoc &&
          e.value.method===method && match(new URL(e.value.path,APP))).map(e=>e.value.status);
        await checkEventually(()=>statuses().length,1);
        record.expected=String(step.status);record.actual=statuses().join(', ')||'ไม่พบการเรียก';
        assert(statuses().length && statuses().every(n=>n===step.status),'ผลตอบกลับ API ไม่ตรง');
      } else {
        const wanted=action==='expectNoRequest'?0:step.count;
        assert(Number.isSafeInteger(wanted)&&wanted>=0,'ระบุจำนวนคำขอ');
        const key=checkpoint;
        const read=()=>requests.filter(r=>r.actor===actor && r.eventId===key && (!method||r.method===method) && match(r.url)).length;
        await checkEventually(read,wanted);
        countCheck(record,read,wanted,'จำนวนคำขอไม่ตรง');
      }
    } else return false;
    return true;
  }
  return {install,handle,finish,event,request,get current(){return current;},
    lookup:(...args)=>current.lookup(...args),stamp:()=>stamp(current.person)};
}
module.exports={scenario,validateActors,demoPDF};
