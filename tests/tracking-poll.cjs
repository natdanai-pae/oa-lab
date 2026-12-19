'use strict';
// Real browser timers, synthetic data, two isolated offline contexts per case.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {runSuite}=require('../runner/run.cjs');
const base=require('../runner/tracking.json').projects[0];
const demo=fs.readFileSync(path.join(__dirname,'../runner/tracking/index.html'),'utf8');
const root=process.argv[2]?path.resolve(process.argv[2]):fs.mkdtempSync(path.join(os.tmpdir(),'oa-poll-'));
if(process.argv[2]) fs.mkdirSync(root);
const limit=13000;
const click=id=>({action:'click',selector:'#open-'+id});
const check=(value,operation='open')=>({action:'expectReportChange',value,operation});
const post='/__oa/reports/C/open';
function make(id,interval=10000){
  const p=structuredClone(base);
  p.id=p.dir=id;
  p.tracking.observerTimeoutMs=limit;
  p.tracking.repeatOpenStatus=200;
  p.tracking.reports=[{id:'C',visit:'demo',item:'summary',channel:'line'},
    {id:'D',visit:'demo',item:'summary',channel:'email'}];
  p.steps=[{action:'observeReports'},click('C'),check('C')];
  const dir=path.join(root,id);
  fs.mkdirSync(dir);
  const html=demo.replace('opening?Boolean(r.openedAt)','opening?false')
    .replace('),180);','),'+interval+');')
    .replace('const rows=reports.map', `
      if(suffix==='/C/open'){
        const current=JSON.stringify({reports,timeline});
        if(window.firstOpen && window.firstOpen!==current) throw Error('repeat response changed');
        window.firstOpen=current;
      }
      const rows=reports.map`);
  assert(html.includes('opening?false') && html.includes('),'+interval+');'));
  fs.writeFileSync(path.join(dir,'index.html'),html);
  return p;
}
function suite(name,projects){
  const data={projects};
  fs.writeFileSync(path.join(root,name+'.json'),JSON.stringify(data,null,2));
  return runSuite(data,root,path.join(root,name),{baseline:null});
}
const statuses=r=>r.events.filter(e=>e.type==='fixture' && e.value.path===post && e.value.method==='POST')
  .map(e=>e.value.status);

async function test(){
  const good=make('two-reports');
  good.steps.push({action:'expectText',selector:'#D [data-oa-status]',value:'ยังไม่เปิด'},
    {action:'checkpoint',value:'read-again'},click('C'),check('C','reopen'),
    {action:'expectRequestCount',method:'POST',value:post,count:1},
    {action:'expectAPI',method:'POST',value:post,status:200},click('D'),check('D'));
  const valid=await suite('valid',[good]);
  const row=valid.results[0];
  assert.equal(valid.passed,1,JSON.stringify(row.errors));
  const changes=row.steps.filter(s=>s.tracking);
  const [c,again,d]=changes.map(s=>s.tracking);
  assert.deepEqual(statuses(row),[200,200]);
  assert.deepEqual(changes.map(s=>[s.value,s.tracking.operation,s.tracking.timelineCount,s.tracking.unaffected]),
    [['C','open',1,1],['C','reopen',1,2],['D','open',2,1]]);
  assert.equal(c.at,c.openedAt);
  assert.equal(again.openedAt,c.at);
  assert.equal(again.httpStatus,200);
  assert.equal(again.at,c.at);
  assert.equal(again.attempt,c.attempt);
  assert(Date.parse(d.at)>Date.parse(c.at));
  for(const t of [c,d]){
    assert.equal(t.observerTimeoutMs,limit);
    assert(t.observedAfterMs>3500 && t.observedAfterMs<=limit);
    assert(t.observerWaitMs>3500 && t.observerWaitMs<=t.observedAfterMs);
    assert(t.recheckedAfterMs>=950);
    for(const ext of ['html','csv']) assert(fs.readFileSync(path.join(root,'valid','report.'+ext),'utf8')
      .includes('พบสถานะหลัง '+t.observedAfterMs+' ms'));
  }
  console.log('PASS · C, repeated C, D · observed after (ms)',c.observedAfterMs,again.observedAfterMs,d.observedAfterMs);

  // A frozen view is a real failure. Never whitelist generic timeouts as detected controls.
  const stale=make('stale',60000);
  const wrong=make('wrong');
  wrong.steps[1]=click('D');
  const legacy=make('default-timeout');
  delete legacy.tracking.observerTimeoutMs;
  const conflict=make('default-conflict',180);
  delete conflict.tracking.repeatOpenStatus;
  conflict.steps.push(click('C'),check('C','reopen'));
  const missing=make('missing-repeat',180);
  missing.steps.push(check('C','reopen'));
  const invalid=[0,-1,1.5,60001,'13000',null].map((ms,i)=>{
    const p=make('bad-delay-'+i);
    p.tracking.observerTimeoutMs=ms;
    return p;
  });
  const invalidStatus=make('bad-status');
  invalidStatus.tracking.repeatOpenStatus='200';
  const bad=await suite('negative',[stale,wrong,legacy,conflict,missing,...invalid,invalidStatus]);
  assert.equal(bad.passed,0);
  const [frozen,misdirected,short,duplicate,absent,...config]=bad.results;
  for(const [r,ms] of [[frozen,limit],[short,3500]]){
    assert.equal(r.failedStep,4);
    assert.deepEqual(statuses(r),[200]);
    assert.match(r.errors[0],/สถานะรายฉบับ/);
    const t=r.steps.at(-1).tracking;
    assert.equal(t.observerTimeoutMs,ms);
    assert.equal(t.observedAfterMs,null);
    assert(t.observerWaitMs>=ms-100);
    assert.equal(t.checkedAfterMs,undefined);
  }
  assert.equal(misdirected.steps.at(-1).failureCode,'wrong_report');
  assert.deepEqual(statuses(duplicate),[200,409]);
  assert.deepEqual(statuses(absent),[200]);
  assert.equal(absent.steps.at(-1).tracking,undefined);
  assert.match(absent.errors[0],/เฉพาะรายงาน/);
  assert.equal(config.length,invalid.length+1);
  for(const r of config){
    assert.equal(r.failureKind,'configuration');
    assert.equal(r.steps[0].failureCode,r.project==='bad-status'?'config_repeat_open':'config_observer_timeout');
  }
  console.log('PASS · frozen, wrong report, legacy timeout and 409, missing repeat, rejected invalid settings',config.length);
}
test().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  if(!process.argv[2]) fs.rmSync(root,{recursive:true,force:true});
});
