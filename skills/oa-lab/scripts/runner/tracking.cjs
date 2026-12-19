'use strict';
// One ledger per case, shared only by the two isolated browser contexts.
const assert=require('node:assert/strict');
const path=require('node:path');
const {APP,identity,installMock,intercept,fixtures}=require('./offline.cjs');

// A control matches only a specific assertion. Timeouts, page errors and missing
// responses must not be mistaken for deliberate denial or stale-data controls.
function verify(condition,code,message){
  if(!condition) throw Object.assign(Error(message),{oaFailureCode:code});
}

function validate(config,project,recipient) {
  const {observerTimeoutMs=3500,repeatOpenStatus=409}=config;
  verify(Number.isSafeInteger(observerTimeoutMs) && observerTimeoutMs>=1 && observerTimeoutMs<=60000,
    'config_observer_timeout','กำหนด tracking.observerTimeoutMs เป็นจำนวนเต็ม 1–60000 มิลลิวินาที');
  verify([200,409].includes(repeatOpenStatus),'config_repeat_open','กำหนด tracking.repeatOpenStatus เป็น 200 หรือ 409');
  const staff=project.actors?.find(a=>a.id===config.observer);
  assert(staff && staff.id!==recipient.id && staff.role && recipient.role && staff.role!==recipient.role &&
    staff.branch && recipient.branch && staff.loggedIn!==false,'เลือกผู้สังเกตต่างบทบาทในสาขาเดียวกัน');
  verify(staff.branch===recipient.branch,'config_observer','เลือกผู้สังเกตต่างบทบาทในสาขาเดียวกัน');
  verify(typeof config.path==='string' && /^\/(?!\/)[a-zA-Z0-9_/-]*$/.test(config.path),
    'config_tracking_path','ใช้ path หน้าติดตามภายในเว็บ QA');
  assert(Array.isArray(config.reports) && config.reports.length>=2 && config.reports.length<=40,
    'เลือกอย่างน้อย 2 รายงานและไม่เกิน 40 รายงาน');
  const ids=new Set(), groups=new Set();
  const reports=config.reports.map(({id,visit,item,channel})=>{
    const group=JSON.stringify([visit,item,channel]);
    assert([id,visit,item].every(v=>typeof v==='string' && /^[a-zA-Z][\w-]{0,31}$/.test(v)) &&
      ['email','line'].includes(channel),'ตรวจชื่อสมมติและช่องทางของรายงาน');
    verify(!ids.has(id) && !groups.has(group),'config_report',
      'ตรวจชื่อสมมติและชุดครั้งเข้ารับบริการ รายงาน ช่องทาง ต้องไม่ซ้ำกัน');
    ids.add(id);
    groups.add(group);
    return {id,visit,item,channel,attempt:1,openedAt:null};
  });
  return {staff,reports,observerTimeoutMs,repeatOpenStatus};
}

// Compare the visible status and timeline against the ledger. Never copy arbitrary DOM text into results.
async function checkScreen(observer,reports,timeline,timing,receivedAt) {
  const compare=({reports,timeline,diagnose})=>{
    let wrongStatus=false;
    const visible=node=>node?.getClientRects().length && getComputedStyle(node).visibility==='visible';
    const clockMatches=(node,instant)=>{
      if(!visible(node)) return false;
      const actual=node.innerText.trim();
      const bkk=instant && new Date(Date.parse(instant)+7*3600000).toISOString();
      const matches=instant ? actual===instant || actual===bkk.slice(0,10)+' '+bkk.slice(11,23)+' +07' :
        actual==='ยังไม่เปิด';
      if(!matches && actual) wrongStatus=true;
      return matches;
    };
    const rows=[...document.querySelectorAll('[data-oa-report]')];
    const events=[...document.querySelectorAll('[data-oa-event]')];
    if(rows.length!==reports.length || events.length!==timeline.length) return false;
    const matches=reports.every(({id,visit,item,channel,attempt,openedAt})=>{
      const row=rows.find(x=>x.dataset.oaReport===id);
      const status=row?.querySelector('[data-oa-status]');
      return visible(row) && row.dataset.attempt===String(attempt) && row.dataset.visit===visit &&
        row.dataset.item===item && row.dataset.channel===channel && clockMatches(status,openedAt);
    }) && timeline.every(({id,attempt,action,at},i)=>{
      const row=events[i], clock=row.querySelector('time');
      return visible(row) && row.dataset.oaEvent===id &&
        row.dataset.action===action && row.dataset.attempt===String(attempt) &&
        clockMatches(clock,at);
    });
    return diagnose ? wrongStatus : matches;
  };
  const message='สถานะรายฉบับหรือเวลาในประวัติบนหน้าที่เปิดค้างไม่ตรงกับเหตุการณ์';
  const start=performance.now();
  timing.observedAfterMs=null;
  try {
    await observer.waitForFunction(compare,{reports,timeline},{timeout:timing.observerTimeoutMs,polling:80});
  } catch(error) {
    if(error.name!=='TimeoutError') throw error;
    timing.observerWaitMs=Math.round(performance.now()-start);
    const wrongStatus=await observer.evaluate(compare,{reports,timeline,diagnose:true});
    verify(!wrongStatus,'wrong_report_status',message);
    throw Error(message+' ภายใน '+timing.observerTimeoutMs+' มิลลิวินาที');
  }
  const firstMatch=performance.now();
  timing.observerWaitMs=Math.round(firstMatch-start);
  timing.observedAfterMs=Math.round(firstMatch-(receivedAt??start));
  if(receivedAt===undefined) return;
  // A later poll must not be allowed to mask a regression at the one-second check.
  await new Promise(resolve=>setTimeout(resolve,1000));
  timing.checkedAfterMs=1000;
  timing.recheckedAfterMs=Math.round(performance.now()-firstMatch);
  if(!await observer.evaluate(compare,{reports,timeline})){
    const wrongStatus=await observer.evaluate(compare,{reports,timeline,diagnose:true});
    verify(!wrongStatus,'wrong_report_status',message);
    throw Error(message+' เมื่อตรวจซ้ำ');
  }
}

async function tracking({browser,page,project,flow,platform,options,failed,file,output,number,result}) {
  const config=project.tracking;
  const recipient=flow.current.person;
  let staff,reports,observerTimeoutMs,repeatOpenStatus;
  try { ({staff,reports,observerTimeoutMs,repeatOpenStatus}=validate(config,project,recipient)); }
  catch(e) { result.failureKind='configuration'; throw e; }
  const {profile,expand}=identity(project.identityId??project.id,staff,platform);
  const lookupStaff=fixtures(project.fixtures,expand,staff);
  // Successful requests include reopens. Only changes appear in the public timeline.
  const timeline=[],requests=[];
  let context,observer,observed=0,started=false,initiated=false;
  const reply=(status,data)=>({status,body:JSON.stringify(data)});
  function lookup(method,url,watcher=false) {
    const base='/__oa/reports';
    if(url.origin!==APP || !(url.pathname===base || url.pathname.startsWith(base+'/'))) return;
    if(!watcher && (flow.current.person!==recipient || !flow.current.config.loggedIn))
      return reply(403,{error:'denied'});
    if(!url.search && method==='GET' && url.pathname===base) return reply(200,{reports,timeline});
    if(watcher || !started || method!=='POST' || url.search) return reply(403,{error:'denied'});
    const match=/^\/__oa\/reports\/([\w-]+)\/(open|resend)$/.exec(url.pathname);
    const row=reports.find(r=>r.id===match?.[1]);
    if(!row) return reply(404,{error:'unknown report'});
    const action=match[2];
    const receivedAt=performance.now();
    const success=(operation,at)=>{
      const response=reply(200,{reports,timeline});
      requests.push({id:row.id,action:operation,at,receivedAt,httpStatus:response.status});
      return response;
    };
    if(action==='open' && row.openedAt){
      if(repeatOpenStatus===409) return reply(409,{error:'already open'});
      return success('reopen',row.openedAt);
    }
    const at=new Date().toISOString();
    if(action==='resend'){
      row.attempt++;
      row.openedAt=null;
    } else row.openedAt=at;
    timeline.push({id:row.id,action,attempt:row.attempt,at});
    return success(action,at);
  }

  async function start(record) {
    assert(!context,'เปิดหน้าติดตามได้ครั้งเดียวต่อกรณี');
    context=await browser.newContext({...options,locale:'th-TH',timezoneId:'Asia/Bangkok',
      serviceWorkers:'block',offline:true,acceptDownloads:false,reducedMotion:'reduce'});
    observer=await context.newPage();
    observer.setDefaultTimeout(4000);
    observer.on('pageerror',()=>failed('หน้าติดตามเกิดข้อผิดพลาด'));
    context.on('page',popup=>{failed('หน้าติดตามเปิดหน้าต่างใหม่');void popup.close().catch(()=>{});});
    await context.routeWebSocket('**/*',ws=>{
      failed('ปิดกั้น WebSocket ในหน้าติดตาม'); void ws.close().catch(()=>{});
    });
    await context.route('**/*',async route=>{
      try {
        await intercept(route,{
          lookup:(m,u)=>lookup(m,u,true) ?? lookupStaff(m,u),file,
          blocked:()=>failed('ปิดกั้นคำขอจากหน้าติดตาม'),
          onFixture:()=>{},missing:()=>failed('หน้าติดตามยังขาด API จำลอง')
        });
      } catch {
        failed('คำขอในหน้าติดตามไม่ถูกต้อง');
        await route.abort().catch(()=>{});
      }
    });
    await observer.exposeBinding('recordMock',({frame},event)=>{
      if(frame!==observer.mainFrame() || new URL(frame.url()).origin!==APP) return;
      if(event?.type==='init' && event.value===project.liffId) initiated=true;
      if(event?.type==='wrongId') failed('หน้าติดตามใช้ LIFF ID ไม่ตรงกับโครงการ');
    });
    await observer.addInitScript(installMock,{app:APP,liffId:project.liffId,profile,platform,sessionKey:project.id});
    await observer.goto(APP+config.path);
    observer.on('framenavigated',frame=>{
      if(frame===observer.mainFrame()) failed('หน้าติดตามต้องเปิดค้างโดยไม่โหลดใหม่');
    });
    await observer.waitForFunction(id=>window.liff?.id===id,project.liffId);
    record.observerTiming={observerTimeoutMs};
    await checkScreen(observer,reports,timeline,record.observerTiming);
    assert(initiated,'หน้าติดตามไม่ได้เริ่ม LIFF จำลอง');
    started=true;
  }
  async function verifyRoles(){
    const same=(p,id)=>p.evaluate(id=>window.liff.isLoggedIn() && window.liff.getContext().userId===id,id);
    assert(flow.current.person===recipient && await same(page,flow.current.config.profile.userId) &&
      await same(observer,profile.userId),'บัญชีหรือสถานะเข้าระบบของผู้รับและผู้ติดตามไม่ตรง');
  }
  async function check(step,record) {
    verify(started,'missing_observer','ต้องเปิดหน้าติดตามด้วย observeReports ก่อนเปลี่ยนสถานะ');
    const {value,operation}=step;
    const row=reports.find(r=>r.id===value);
    assert(row && ['open','resend','reopen'].includes(operation),'ระบุชื่อรายงานและ open, reopen หรือ resend');
    record.expected=value+' · '+operation;
    const verifyChange=()=>{
      const event=requests[observed];
      const one=requests.length===observed+1 && event?.id===value && event.action===operation;
      record.actual=one?record.expected:'เปลี่ยน '+(requests.length-observed)+' รายการหรือผิดฉบับ';
      const message='ต้องเปลี่ยนเฉพาะรายงานที่กำหนดเพียงฉบับเดียว';
      assert(event,message);
      verify(requests.length===observed+1,'extra_report',message);
      verify(event.id===value,'wrong_report',message);
      assert(event.action===operation,message);
    };
    const deadline=Date.now()+3000;
    while(requests.length===observed && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,40));
    verifyChange();
    const {visit,item,channel,attempt}=row;
    const {at,receivedAt,httpStatus}=requests[observed];
    record.tracking={visit,item,channel,attempt,operation,at,observerTimeoutMs,
      openedAt:row.openedAt,timelineCount:timeline.length,httpStatus};
    try {
      await checkScreen(observer,reports,timeline,record.tracking,receivedAt);
    } catch(error) {
      record.actual='หน้าติดตามไม่ตรงกับประวัติ';
      throw error;
    }
    verifyChange();
    record.tracking.unaffected=operation==='reopen'?reports.length:reports.length-1;
    observed++;
  }
  async function handle(step,record) {
    if(!['observeReports','expectReportChange'].includes(step.action)) return false;
    record.observer=staff.id;
    try {
      if(step.action==='observeReports') await start(record);
      else await check(step,record);
      await verifyRoles();
      return true;
    } finally {
      if(observer && !observer.isClosed()){
        const image='case-'+String(number).padStart(3,'0')+'-'+platform+'-observer-'+
          String(result.steps.length).padStart(3,'0')+'.png';
        await observer.screenshot({path:path.join(output,image),fullPage:true,animations:'disabled',scale:'css',
          mask:[observer.locator('input,textarea,[data-oa-private],[data-oa-lab-private]')]});
        record.observerScreenshot=image;
      }
    }
  }
  async function close() {
    await context?.close().catch(()=>failed('ปิดหน้าติดตามไม่สำเร็จ'));
    if(!result.errors.length && (!observed || observed!==requests.length)){
      failed('ยังตรวจการเปลี่ยนรายงานไม่ครบหรือมีเหตุการณ์เกิน',
        observed && requests.length>observed ? 'tracking_extra' : undefined);
    }
  }
  return {lookup,handle,close};
}
module.exports={tracking};
