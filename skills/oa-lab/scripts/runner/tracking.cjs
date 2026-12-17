'use strict';
// One ledger per case, shared only by the two isolated browser contexts.
const assert=require('node:assert/strict');
const path=require('node:path');
const {APP,identity,installMock,intercept,fixtures}=require('./offline.cjs');

function validate(config,project,recipient) {
  const staff=project.actors?.find(a=>a.id===config.observer);
  assert(staff && staff.id!==recipient.id && staff.role && recipient.role && staff.role!==recipient.role &&
    staff.branch && staff.branch===recipient.branch && staff.loggedIn!==false,
    'เลือกผู้สังเกตต่างบทบาทในสาขาเดียวกัน');
  assert(typeof config.path==='string' && /^\/(?!\/)[a-zA-Z0-9_/-]*$/.test(config.path),
    'ใช้ path หน้าติดตามภายในเว็บ QA');
  assert(Array.isArray(config.reports) && config.reports.length>=2 && config.reports.length<=40,
    'เลือกอย่างน้อย 2 รายงานและไม่เกิน 40 รายงาน');
  const ids=new Set(), groups=new Set();
  const reports=config.reports.map(({id,visit,item,channel})=>{
    const group=JSON.stringify([visit,item,channel]);
    assert([id,visit,item].every(v=>typeof v==='string' && /^[a-zA-Z][\w-]{0,31}$/.test(v)) &&
      ['email','line'].includes(channel) && !ids.has(id) && !groups.has(group),
      'ตรวจชื่อสมมติและชุดครั้งเข้ารับบริการ รายงาน ช่องทาง ต้องไม่ซ้ำกัน');
    ids.add(id);
    groups.add(group);
    return {id,visit,item,channel,attempt:1,openedAt:null};
  });
  return {staff,reports};
}

// Compare the visible status and timeline against the ledger. Never copy arbitrary DOM text into results.
async function checkScreen(observer,reports,timeline) {
  await observer.waitForFunction(({reports,timeline})=>{
    const visible=node=>node?.getClientRects().length && getComputedStyle(node).visibility==='visible';
    const clockMatches=(node,instant)=>{
      if(!visible(node)) return false;
      const actual=node.innerText.trim();
      if(!instant) return actual==='ยังไม่เปิด';
      const bkk=new Date(Date.parse(instant)+7*3600000).toISOString();
      return actual===instant || actual===bkk.slice(0,10)+' '+bkk.slice(11,23)+' +07';
    };
    const rows=[...document.querySelectorAll('[data-oa-report]')];
    const events=[...document.querySelectorAll('[data-oa-event]')];
    if(rows.length!==reports.length || events.length!==timeline.length) return false;
    return reports.every(({id,visit,item,channel,attempt,openedAt})=>{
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
  },{reports,timeline},{timeout:3500,polling:80}).catch(()=>{
    throw Error('สถานะรายฉบับหรือเวลาในประวัติบนหน้าที่เปิดค้างไม่ตรงกับเหตุการณ์');
  });
}

async function tracking({browser,page,project,flow,platform,options,failed,file,output,number,result}) {
  const config=project.tracking;
  const recipient=flow.current.person;
  let staff,reports;
  try { ({staff,reports}=validate(config,project,recipient)); }
  catch(e) { result.failureKind='configuration'; throw e; }
  const {profile,expand}=identity(project.identityId??project.id,staff,platform);
  const lookupStaff=fixtures(project.fixtures,expand,staff);
  const timeline=[];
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
    if(action==='open' && row.openedAt) return reply(409,{error:'already open'});
    const at=new Date().toISOString();
    if(action==='resend'){
      row.attempt++;
      row.openedAt=null;
    } else row.openedAt=at;
    timeline.push({id:row.id,action,attempt:row.attempt,at});
    return reply(200,{reports,timeline});
  }

  async function start() {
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
    await checkScreen(observer,reports,timeline);
    assert(initiated,'หน้าติดตามไม่ได้เริ่ม LIFF จำลอง');
    started=true;
  }
  async function verifyRoles(){
    const same=(p,id)=>p.evaluate(id=>window.liff.isLoggedIn() && window.liff.getContext().userId===id,id);
    assert(flow.current.person===recipient && await same(page,flow.current.config.profile.userId) &&
      await same(observer,profile.userId),'บัญชีหรือสถานะเข้าระบบของผู้รับและผู้ติดตามไม่ตรง');
  }
  async function check(step,record) {
    assert(started,'ต้องเปิดหน้าติดตามด้วย observeReports ก่อนเปลี่ยนสถานะ');
    const {value,operation}=step;
    const row=reports.find(r=>r.id===value);
    assert(row && ['open','resend'].includes(operation),'ระบุชื่อรายงานและ open หรือ resend');
    record.expected=value+' · '+operation;
    const verify=()=>{
      const event=timeline[observed];
      const one=timeline.length===observed+1 && event?.id===value && event.action===operation;
      record.actual=one?record.expected:'เปลี่ยน '+(timeline.length-observed)+' รายการหรือผิดฉบับ';
      assert(one,'ต้องเปลี่ยนเฉพาะรายงานที่กำหนดเพียงฉบับเดียว');
    };
    const deadline=Date.now()+3000;
    while(timeline.length===observed && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,40));
    verify();
    await checkScreen(observer,reports,timeline);
    await new Promise(resolve=>setTimeout(resolve,1000));
    verify();
    await checkScreen(observer,reports,timeline);
    verify();
    const {visit,item,channel,attempt}=row;
    record.tracking={visit,item,channel,attempt,operation,at:timeline[observed].at,
      unaffected:reports.length-1,checkedAfterMs:1000};
    observed++;
  }
  async function handle(step,record) {
    if(!['observeReports','expectReportChange'].includes(step.action)) return false;
    record.observer=staff.id;
    try {
      if(step.action==='observeReports') await start();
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
    if(!result.errors.length && (!observed || observed!==timeline.length)) failed('ยังตรวจการเปลี่ยนรายงานไม่ครบหรือมีเหตุการณ์เกิน');
  }
  return {lookup,handle,close};
}
module.exports={tracking};
