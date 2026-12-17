'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {runSuite}=require('../runner/run.cjs');
const suite=require('../runner/tracking.json');
const src=path.resolve(__dirname,'../runner');
const output=process.argv[2]?path.resolve(process.argv[2]):fs.mkdtempSync(path.join(os.tmpdir(),'oa-tracking-'));
if(process.argv[2]) fs.mkdirSync(output);

async function test(){
  const good=path.join(output,'valid');
  const ok=await runSuite({...suite,platforms:['ios','android']},src,good,{baseline:null});
  assert.equal(ok.passed,2);
  for(const row of ok.results){
    assert.equal(row.verification.device,'pending');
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
  const broken=(id,change)=>{
    const p=structuredClone(suite.projects[0]);
    p.id=id;
    p.steps=p.steps.slice(0,3);
    change(p);
    return p;
  };
  const projects=[
    broken('wrong-report',p=>p.steps[1].selector='#open-beta'),
    broken('extra-report',p=>p.steps.splice(2,0,{action:'click',selector:'#open-beta'})),
    broken('missing-viewer',p=>p.steps.splice(0,2)),
    broken('foreign-staff',p=>p.actors[0].branch='B'),
    broken('external-page',p=>p.tracking.path='//example.invalid/'),
    broken('ambiguous-report',p=>p.tracking.reports[1].item='summary'),
    broken('late-report',p=>p.steps.push({action:'click',selector:'#open-gamma'}))
  ];
  const bad=await runSuite({projects},src,path.join(output,'negative'),{baseline:null});
  assert.equal(bad.total,projects.length);
  assert.equal(bad.passed,0);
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
    const stale=await runSuite({projects:[broken('wrong-view',()=>{})]},source,path.join(output,'stale'),{baseline:null});
    assert.equal(stale.passed,0);
    assert.equal(stale.results[0].failedStep,4);
    assert.match(stale.results[0].errors[0],/สถานะรายฉบับ/);
    assert.equal(stale.results[0].events.filter(e=>e.type==='fixture'&&e.value.method==='POST').length,1);
  } finally { fs.rmSync(source,{recursive:true,force:true}); }
  console.log('PASS · independent observer, LINE and email, resend, isolation, 8 negative controls');
}
test().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  if(!process.argv[2]) fs.rmSync(output,{recursive:true,force:true});
});
