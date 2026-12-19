#!/usr/bin/env node
'use strict';
// Only the bundled synthetic page is reachable. Never accept an endpoint or a production session.
const fs=require('node:fs');
const path=require('node:path');
const {chromium,webkit,devices}=require('playwright');
const {profiles}=require('./offline.cjs');
const {readyOffline,assertOffline,chromeSession}=require('./chrome-offline.cjs');
const URL_LOCAL='https://touch.invalid/';
const actions=['radio','label','hold'];
const engines={chrome:chromium,webkit};
const names={radio:'แตะวงกลม',label:'แตะข้อความ',hold:'กดข้อความค้าง 720 มิลลิวินาที'};
const stageNames={
  load:'เปิดหน้าเมนู',registration:'เปิดทะเบียนและตรวจสิทธิ์ 3 จาก 4',before:'ตรวจแบบฟอร์มก่อนแตะ',
  target:'ตรวจตำแหน่งและการบังปุ่ม',input:'ส่งเหตุการณ์สัมผัส',immediate:'หลังแตะทันที',
  reread:'หลังอ่านสถานะซ้ำ',resume:'หลังจำลองกลับสู่หน้าจอ',back:'กลับไปเลือกผู้ปกครอง',
  runtime:'ตรวจความครบถ้วนของเหตุการณ์',browser:'เปิดเบราว์เซอร์'
};

// Only record known element IDs, enumerated states, booleans, timestamps and geometry.
// Values typed into inputs, document text, URLs and arbitrary target attributes are excluded.
function observe(){
  const ids=new Set(['menu','open','guardian','custodian','guardianRow','custodianRow',
    'guardianText','custodianText','link','count','handoff','documentName','readState']);
  const id=node=>ids.has(node?.id)?node.id:'other';
  const el=name=>document.getElementById(name);
  const visible=node=>!!(node?.getClientRects().length && getComputedStyle(node).visibility==='visible');
  const timeline=[],snapshots=[];
  const now=()=>Math.round(performance.now());
  function push(event,fields={}){
    if(timeline.length<240) timeline.push({ms:now(),event,...fields});
  }
  function viewport(){
    const v=window.visualViewport;
    return {width:Math.round(v?.width??innerWidth),height:Math.round(v?.height??innerHeight),
      top:Math.round(v?.offsetTop??0),scale:Math.round((v?.scale??1)*100)/100};
  }
  function state(event){
    const doc=el('documentName')?.textContent.trim();
    return {ms:now(),event,draftRetained:el('link')?.value==='https://example.invalid/proof',form:visible(el('handoff')),link:visible(el('link'))&&!el('link').disabled,
      choice:el('guardian')?.checked?'guardian':el('custodian')?.checked?'custodian':'none',
      document:doc==='คำสั่งศาล'?'court-order':doc==='สูติบัตร'?'birth-certificate':'other',
      consent:visible(el('count'))&&el('count').textContent==='อนุญาต 3 จาก 4',
      focus:id(document.activeElement),viewport:viewport()};
  }
  function capture(event){
    const row=state(event);
    snapshots.push(row);
    push(event,{form:row.form,link:row.link,choice:row.choice,document:row.document});
    return row;
  }
  for(const name of ['focus','blur','touchstart','touchend','touchcancel','pointerdown','pointerup',
    'click','contextmenu','input','change','visibilitychange','resume','freeze']){
    document.addEventListener(name,e=>{
      const target=id(e.target);
      push(name,{target,trusted:e.isTrusted});
      // A microtask following the page's synchronous change handler precedes its timer response.
      if(name==='change' && ['guardian','custodian'].includes(target)){
        queueMicrotask(()=>capture('change-applied'));
      }
    },{capture:name!=='change',passive:true});
  }
  document.addEventListener('oa-read-complete',()=>capture('read-complete'));
  for(const name of ['focus','blur','pageshow','pagehide','resize']){
    window.addEventListener(name,e=>push('window.'+name,{trusted:e.isTrusted,viewport:viewport()}));
  }
  for(const name of ['resize','scroll']){
    window.visualViewport?.addEventListener(name,()=>push('visualViewport.'+name,viewport()));
  }
  function point(name){
    const node=el(name),box=node.getBoundingClientRect();
    const x=Math.round(box.left+box.width/2),y=Math.round(box.top+box.height/2);
    const hit=document.elementFromPoint(x,y);
    const covered=!visible(node)||!node.contains(hit);
    push('hit-test',{target:id(node),hit:id(hit),covered,x,y,viewport:viewport()});
    return {x,y,covered};
  }
  window.oaTouch={timeline,snapshots,state,point,capture};
}

function check(ok){ if(!ok) throw new Error('Unexpected demo state'); }
function matches(s,role){
  return s?.form && s.draftRetained && s.link && s.consent && s.choice===role &&
    s.document===(role==='guardian'?'birth-certificate':'court-order');
}
async function gesture(engine,mode,page,target){
  const point=await page.evaluate(name=>window.oaTouch.point(name),target);
  check(!point.covered);
  const {x,y}=point;
  if(mode!=='hold') return page.touchscreen.tap(x,y);
  if(engine==='chrome'){
    const session=await chromeSession(page);
    await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    await page.waitForTimeout(720);
    await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }else{
    // WebKit has no Playwright touch-duration API. A DOM simulation tests the page handler only.
    const points=[{identifier:1,clientX:x,clientY:y,pageX:x,pageY:y}];
    const label=page.locator('#'+target);
    await label.dispatchEvent('touchstart',{touches:points,changedTouches:points,targetTouches:points});
    await page.waitForTimeout(720);
    await label.dispatchEvent('touchend',{touches:[],changedTouches:points,targetTouches:[]});
  }
}
async function runCase(browser,engine,mode,folder,html,simulateLostForm){
  const synthetic=mode==='hold' && engine==='webkit';
  const result={engine,mode,passed:false,synthetic,
    source:synthetic?'DOM touch simulation':mode==='hold'?'Chromium CDP':'Playwright touchscreen',
    screenshots:{},snapshots:[],timeline:[]};
  const {defaultBrowserType,...device}=devices[profiles.ios];
  const ctx=await browser.newContext({...device,hasTouch:true,isMobile:true,offline:true,acceptDownloads:false,
    reducedMotion:'reduce',serviceWorkers:'block',locale:'th-TH'});
  let stage='load',errors=0,blocked=0,page;
  try{
    await ctx.route('**/*',route=>{
      const req=route.request();
      if(req.url()===URL_LOCAL && req.method()==='GET' && req.resourceType()==='document'){
        return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
      }
      if(req.url()===URL_LOCAL+'favicon.ico') return route.fulfill({status:204});
      blocked++;return route.abort();
    });
    await ctx.routeWebSocket('**/*',socket=>{blocked++;void socket.close().catch(()=>{});});
    page=await ctx.newPage();
    page.setDefaultTimeout(3700);
    page.on('pageerror',()=>errors++);
    ctx.on('page',popup=>{errors++;void popup.close().catch(()=>{});});
    await page.addInitScript(observe);
    if(simulateLostForm) await page.addInitScript(onResume=>{
      let read=0;
      document.addEventListener('oa-read-complete',()=>{
        if(++read===(onResume?2:1)) document.getElementById('handoff').hidden=true;
      },{capture:true});
    },simulateLostForm==='resume');
    const shot=async label=>{
      const name=[engine,mode,label].join('-')+'.png';
      await page.screenshot({path:path.join(folder,name),mask:[page.locator('#link')],scale:'css',animations:'disabled',fullPage:true});
      result.screenshots[label]=name;
    };
    const snapshot=event=>page.evaluate(key=>window.oaTouch.state(key),event);
    const waitForRead=async n=>{
      await page.waitForFunction(k=>window.oaTouch.snapshots.filter(s=>s.event==='read-complete').length>=k,n);
      return page.evaluate(k=>window.oaTouch.snapshots.filter(s=>s.event==='read-complete')[k-1],n);
    };
    await page.goto(URL_LOCAL);
    if(engine==='chrome') result.connection=await readyOffline(page,{url:URL_LOCAL,ready:['เปิดการลงทะเบียน']});
    stage='registration';
    await page.tap('#menu');
    check(await page.isVisible('#rights') && (await snapshot('registration')).consent);
    await page.tap('#open');
    stage='before';
    await page.fill('#link','https://example.invalid/proof');
    check(matches(await snapshot('before'),'guardian'));
    await shot('before');
    await page.tap('#link');
    await page.waitForFunction(()=>document.activeElement?.id==='link');
    const target=mode==='radio'?'custodian':'custodianText';
    stage='target';
    await page.locator('#'+target).scrollIntoViewIfNeeded();
    const index=await page.evaluate(()=>window.oaTouch.timeline.length);
    stage='input';
    await gesture(engine,mode,page,target);
    if(engine==='chrome')result.connection.afterTouch=await assertOffline(page);
    stage='immediate';
    // A DOM touchend has no native default activation. Never manufacture a click.
    if(synthetic) await page.evaluate(()=>window.oaTouch.capture('hold-ended'));
    else await page.waitForFunction(()=>window.oaTouch.snapshots.some(s=>s.event==='change-applied'));
    const immediate=await page.evaluate(()=>window.oaTouch.snapshots[0]);
    const expected=synthetic?'guardian':'custodian';
    check(matches(immediate,expected));
    const events=await page.evaluate(n=>window.oaTouch.timeline.slice(n),index);
    const down=events.find(e=>e.event==='touchstart'),up=events.find(e=>e.event==='touchend');
    check(down?.target===target && up && down.trusted===!synthetic && up.trusted===!synthetic);
    result.durationMs=up.ms-down.ms;
    if(mode==='hold') check(result.durationMs>=650);
    result.clickObserved=events.some(e=>e.event==='click' && e.trusted);
    result.choiceChanged=immediate.choice==='custodian';
    check(result.clickObserved===!synthetic && result.choiceChanged===!synthetic);
    if(synthetic) {
      check(!events.some(e=>e.event==='click' || (e.event==='change' && e.target!=='link')));
      await page.evaluate(()=>{
        document.getElementById('link').blur();
        document.dispatchEvent(new Event('oa-refresh'));
      });
    }
    stage='reread';
    const after=await waitForRead(1);
    check(matches(after,expected) && after.ms>immediate.ms);
    await shot('after');
    stage='resume';
    await page.evaluate(()=>document.dispatchEvent(new Event('resume')));
    check(matches(await waitForRead(2),expected));
    if(engine==='chrome')result.connection.afterResume=await assertOffline(page);
    await shot('resume');
    stage='back';
    if(!synthetic) {
      await gesture(engine,'label',page,'guardianText');
      check(matches(await waitForRead(3),'guardian'));
      await shot('back');
    } else check(await page.evaluate(n=>window.oaTouch.timeline.slice(n).every(e=>e.event!=='click' && (e.event!=='change' || e.target==='link')),index));
    stage='runtime';
    check(await page.evaluate(()=>window.oaTouch.timeline.some(e=>e.event==='focus' && e.target==='link') &&
      window.oaTouch.timeline.some(e=>e.event==='blur' && e.target==='link')));
    check(!errors && !blocked);
    result.passed=true;
  }catch{
    result.failedStage=stage;
    if(page&&!page.isClosed()){
      const name=engine+'-'+mode+'-failure.png';
      await page.screenshot({path:path.join(folder,name),mask:[page.locator('#link')],scale:'css',fullPage:true,timeout:2500})
        .then(()=>{result.screenshots.failure=name;}).catch(()=>{});
    }
  }finally{
    if(page&&!page.isClosed()){
      const log=await page.evaluate(()=>({timeline:window.oaTouch.timeline,snapshots:window.oaTouch.snapshots}))
        .catch(()=>null);
      if(log) Object.assign(result,log);
    }
    result.pageErrors=errors;
    result.blockedRequests=blocked;
    await ctx.close();
  }
  return result;
}

const description='ทดสอบหน้าเว็บจำลองออฟไลน์บนคอมพิวเตอร์ ไม่ได้เปิด LINE หรือ iPhone จริง';
const caveat='WebKit กดค้างด้วยเหตุการณ์ DOM จำลอง ส่วน Chrome ใช้ CDP ทุกเคสจำลองเหตุการณ์ resume ของหน้าเว็บ';
function render(report){
  const images={resume:'หลังจำลองกลับหน้าจอ',before:'ก่อนแตะ',after:'หลังอ่านซ้ำ',back:'กลับเป็นผู้ปกครอง',failure:'เมื่อพบปัญหา'};
  const cards=report.results.map(item=>{
    const label=item.passed?(item.clickObserved?'ผ่าน · เปลี่ยนตัวเลือก':'คงค่าเดิม · ไม่มี click'):item.blocked?'เปิดไม่ได้':'ไม่ผ่าน · '+stageNames[item.failedStage];
    const shots=Object.entries(item.screenshots).map(([key,name])=>
      '<figure><figcaption>'+images[key]+'</figcaption><a href="'+name+'"><img loading="lazy" src="'+name+'" alt="'+images[key]+'"></a></figure>').join('');
    const rows=item.timeline.map(x=>'<tr><td>'+x.ms+'</td><td>'+x.event+'</td><td>'+
      (x.target||x.choice||'—')+'</td><td>'+(x.trusted===undefined?'—':x.trusted?'เบราว์เซอร์':'จำลอง')+'</td></tr>').join('');
    return '<article><div class="line"><strong>'+item.engine+' · '+names[item.mode]+'</strong><b class="'+
      (item.passed?'ok':'bad')+'">'+label+'</b></div><p>'+item.source+(item.durationMs!=null?' · '+item.durationMs+' ms':'')+
      '</p><div class="shots">'+shots+'</div>'+(rows?'<details><summary>ลำดับเหตุการณ์</summary><table><tr><th>ms</th><th>เหตุการณ์</th><th>เป้าหมาย</th><th>ที่มา</th></tr>'+
      rows+'</table></details>':'')+'</article>';
  }).join('');
  return '<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\' file:; style-src \'unsafe-inline\'">'+
    '<title>OA Lab · ตรวจการแตะ</title><style>body{font:15px/1.5 system-ui;color:#16364a;background:#f1f6f7;max-width:920px;margin:auto;padding:18px}h1{font-size:24px}article{border:1px solid #d5e3e4;border-radius:16px;background:white;padding:16px;margin:16px 0}.line,.shots{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}.ok{color:#087457}.bad{color:#a43927}figure{margin:0;flex:1;min-width:135px}img{width:100%;max-width:360px;border:1px solid #d6e6e5;border-radius:8px}summary{cursor:pointer;font-weight:600}table{width:100%;table-layout:fixed;font-size:13px}td,th{padding:6px;text-align:left;overflow-wrap:anywhere;border-bottom:1px solid #e2ebeb}th:first-child{width:42px}</style>'+
    '<h1>OA Lab · ตรวจการคงข้อมูล '+report.passed+'/'+report.total+' ผ่าน</h1><p>'+description+'<br>'+caveat+
    '</p><p>ตรวจฟอร์มและข้อมูลทันที หลังอ่านซ้ำ และหลังกลับหน้าจอ ถ้ามี click ต้องเลือกผู้พิทักษ์ได้และสลับกลับเป็นผู้ปกครองได้ กรณีกดค้างจำลองที่ไม่มี click ต้องคงค่าเดิม</p>'+
    '<a href="report.json">ข้อมูลเหตุการณ์ JSON</a>'+cards+'</html>';
}

async function runTouch(folder,engine='both',{simulateLostForm=false}={}){
  if(!folder||!['both','chrome','webkit'].includes(engine)) throw Error('arguments');
  const html=fs.readFileSync(path.join(__dirname,'touch/index.html'),'utf8');
  fs.mkdirSync(folder,{mode:0o700});
  const selected=engine==='both'?Object.keys(engines):[engine];
  const report={device:profiles.ios,mode:'Offline synthetic browser touch diagnostic',started:new Date().toISOString(),
    syntheticResume:true,syntheticWebKitHold:true,simulatedFailure:simulateLostForm,versions:{},
    total:selected.length*actions.length,passed:0,failed:0,blocked:0,results:[]};
  for(const name of selected){
    let browser;
    try {
      browser=await engines[name].launch(name==='chrome'?{channel:'chrome',args:[
        '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://127.0.0.1:1'
      ]}:{});
      report.versions[name]=browser.version();
    }catch{
      console.error(name==='webkit'?'WebKit unavailable. Install with npx playwright install webkit':'Google Chrome unavailable');
    }
    try{
      for(const mode of actions){
        const item=browser?await runCase(browser,name,mode,folder,html,simulateLostForm):
          {engine:name,mode,blocked:true,passed:false,failedStage:'browser',source:'Unavailable',timeline:[],screenshots:{}};
        report.results.push(item);
        report[item.blocked?'blocked':item.passed?'passed':'failed']++;
        console.log(name,mode,item.passed?(item.clickObserved?'SELECTED':'PRESERVED_NO_CLICK'):item.blocked?'BLOCKED':'FAIL',item.failedStage||'');
      }
    } finally { if(browser) await browser.close(); }
  }
  report.selectionVerified=report.results.filter(r=>r.passed && r.clickObserved && r.choiceChanged).length;
  report.noClickPreserved=report.results.filter(r=>r.passed && !r.clickObserved && !r.choiceChanged).length;
  fs.writeFileSync(path.join(folder,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  fs.writeFileSync(path.join(folder,'report.html'),render(report),{flag:'wx'});
  return report;
}
async function main([folder,...options]){
  if(!folder||folder.startsWith('--')||(options.length && (options.length!==2 || options[0]!=='--engine'))) throw Error('usage');
  const report=await runTouch(path.resolve(folder),options[1]);
  console.log('Offline touch',report.passed+'/'+report.total,'blocked',report.blocked);
  if(report.blocked) process.exitCode=2;
  else if(report.failed) process.exitCode=1;
}
if(require.main===module) main(process.argv.slice(2)).catch(e=>{
  console.error(e.code==='EEXIST'?'Choose a fresh output directory':'Check the output folder and browser setup. Use node runner/touch.cjs NEW_FOLDER [--engine chrome|webkit|both]');
  process.exitCode=2;
});
module.exports={runTouch};
