'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {runSuite}=require('../runner/run.cjs');
const {APP,args}=require('../runner/offline.cjs');
const {chromium}=require('playwright');
const suite=require('../runner/tracking.json');
const src=path.resolve(__dirname,'../runner');
const output=process.argv[2]?path.resolve(process.argv[2]):fs.mkdtempSync(path.join(os.tmpdir(),'oa-tracking-'));
if(process.argv[2]) fs.mkdirSync(output);

// Test the same document changing from allowed to denied. A normal switchUser
// reloads the document, so it cannot detect a stale DOM after a later denial.
async function checkAccess(){
  const browser=await chromium.launch({channel:'chrome',args});
  try {
    const page=await browser.newPage({offline:true});
    page.setDefaultTimeout(4000);
    await page.addInitScript(()=>{window.liff={init:async()=>{},getProfile:async()=>({role:'recipient'})};});
    const reports=suite.projects[0].tracking.reports.map(row=>({...row,attempt:1,openedAt:null}));
    const allowed={status:200,json:{reports,timeline:[]}};
    const denied={status:403,json:{error:'denied'}};
    let response=allowed;
    await page.route('**/*',route=>{
      const url=route.request().url();
      if(url===APP+'/reports') return route.fulfill({path:path.join(src,'tracking/index.html')});
      if(url.startsWith(APP+'/__oa/reports')) return route.fulfill(response);
      return route.abort();
    });
    await page.goto(APP+'/reports');
    await page.locator('#open-alpha').waitFor();
    await page.evaluate(()=>document.querySelector('ol').append(document.createElement('li')));
    response=denied;
    await page.evaluate(()=>update());
    assert.equal(await page.locator('#rows *, ol *').count(),0);
    assert.equal(await page.innerText('[role=alert]'),'บัญชีนี้ไม่มีสิทธิ์ดูรายงาน');
    response=allowed;
    await page.evaluate(()=>update());
    assert.equal(await page.locator('[data-oa-report]').count(),reports.length);
    assert.equal(await page.innerText('[role=alert]'),'');
    // A mutation denial, a server fault, an unrelated 403 and a denied observer
    // must all remain errors. None should be counted as the expected GET.
    response=denied;
    await assert.rejects(page.evaluate(()=>update('/alpha/open')),/เรียกข้อมูลจำลองไม่สำเร็จ/);
    response={status:500,json:{error:'denied'}};
    await assert.rejects(page.evaluate(()=>update()),/เรียกข้อมูลจำลองไม่สำเร็จ/);
    response={status:403,json:{error:'unexpected'}};
    await assert.rejects(page.evaluate(()=>update()),/เรียกข้อมูลจำลองไม่สำเร็จ/);
    response=denied;
    await assert.rejects(page.evaluate(()=>{observing=true;return update();}),/เรียกข้อมูลจำลองไม่สำเร็จ/);
  } finally { await browser.close(); }
}

async function test(){
  await checkAccess();
  console.log('PASS · stale rows cleared on denied recipient GET, restored, unexpected errors preserved');
  const good=path.join(output,'valid');
  const ok=await runSuite({...suite,platforms:['ios','android']},src,good,{baseline:null});
  assert.equal(ok.passed,2);
  assert.equal(ok.controls.total,0);
  assert.equal(ok.unexpectedFailures,0);
  for(const row of ok.results){
    assert.equal(row.verification.device,'pending');
    assert.deepEqual(row.steps.filter(s=>s.action==='expectAPI').map(s=>[s.actor,s.actual]),[
      ['other-a','403'],['reader','200'],['other-b','403'],['reader','200']
    ]);
    assert.equal(row.steps.filter(s=>s.action==='expectHidden' && s.actual==='ไม่พบ').length,2);
    const checked=row.steps.filter(s=>s.tracking);
    assert.deepEqual(checked.map(s=>[s.value,s.tracking.operation,s.tracking.attempt]),[
      ['alpha','open',1],['delta','open',1],['alpha','resend',2],['alpha','open',2]
    ]);
    assert.equal(row.steps.filter(s=>s.observerScreenshot).length,5);
    for(const s of checked){
      assert.equal(s.observer,'watcher');
      assert.equal(s.tracking.unaffected,3);
      assert.equal(s.tracking.checkedAfterMs,1000);
      assert(Number.isFinite(Date.parse(s.tracking.at)));
      assert(s.screenshot!==s.observerScreenshot);
      assert(fs.statSync(path.join(good,s.observerScreenshot)).size>500);
    }
  }
  const control=(step,code,action='expectReportChange')=>({step,action,code});
  const broken=(id,expectFailure,change)=>{
    const p=structuredClone(suite.projects[0]);
    p.id=id;
    p.expectFailure=expectFailure;
    p.steps=p.steps.slice(0,3);
    change(p);
    return p;
  };
  const projects=[
    broken('wrong-report',control(4,'wrong_report'),p=>p.steps[1].selector='#open-beta'),
    broken('extra-report',control(5,'extra_report'),p=>p.steps.splice(2,0,{action:'click',selector:'#open-beta'})),
    broken('missing-viewer',control(2,'missing_observer'),p=>p.steps.splice(0,2)),
    broken('foreign-staff',control(1,'config_observer','open'),p=>p.actors[0].branch='B'),
    broken('external-page',control(1,'config_tracking_path','open'),p=>p.tracking.path='//example.invalid/'),
    broken('ambiguous-report',control(1,'config_report','open'),p=>p.tracking.reports[1].item='summary'),
    broken('late-report',control(5,'tracking_extra','click'),p=>p.steps.push({action:'click',selector:'#open-gamma'}))
  ];
  const bad=await runSuite({projects},src,path.join(output,'negative'),{baseline:null});
  assert.equal(bad.total,projects.length);
  assert.equal(bad.passed,0);
  assert.equal(bad.controls.detected,projects.length);
  assert.equal(bad.unexpectedFailures,0);
  bad.results.forEach((r,i)=>assert.deepEqual(r.control,{...projects[i].expectFailure,status:'detected'}));
  const reasons=[/เฉพาะรายงาน/,/เฉพาะรายงาน/,/observeReports/,/สาขาเดียวกัน/,/path/,/ซ้ำกัน/,/เหตุการณ์เกิน/];
  bad.results.forEach((r,i)=>assert.match(r.errors[0],reasons[i]));
  assert.equal(bad.results[1].steps.at(-1).actual,'เปลี่ยน 2 รายการหรือผิดฉบับ');
  // A wrong visible status must fail even when only the correct POST reached the ledger.
  const source=fs.mkdtempSync(path.join(os.tmpdir(),'oa-wrong-row-'));
  try {
    const demo=fs.readFileSync(path.join(src,'tracking/index.html'),'utf8');
    fs.mkdirSync(path.join(source,'tracking'));
    fs.writeFileSync(path.join(source,'tracking/index.html'),demo+`
      <script>
      if(location.pathname==='/tracking'){
        new MutationObserver(()=>{
          const a=document.querySelector('#alpha [data-oa-status]');
          const b=document.querySelector('#beta [data-oa-status]');
          if(a && b) b.textContent=a.textContent;
        }).observe(document.querySelector('#rows'),{childList:true});
      }
      </script>`);
    const stale=await runSuite({projects:[broken('wrong-view',control(4,'wrong_report_status'),()=>{})]},source,path.join(output,'stale'),{baseline:null});
    assert.equal(stale.passed,0);
    assert.equal(stale.controls.detected,1);
    assert.equal(stale.unexpectedFailures,0);
    assert.equal(stale.results[0].control.status,'detected');
    assert.equal(stale.results[0].failedStep,4);
    assert.match(stale.results[0].errors[0],/สถานะรายฉบับ/);
    assert.equal(stale.results[0].events.filter(e=>e.type==='fixture'&&e.value.method==='POST').length,1);
  } finally { fs.rmSync(source,{recursive:true,force:true}); }
  console.log('PASS · independent observer, LINE and email, resend, denied accounts, owner restoration, 8 negative controls');
}
test().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  if(!process.argv[2]) fs.rmSync(output,{recursive:true,force:true});
});
