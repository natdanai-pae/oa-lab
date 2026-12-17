'use strict';
// Run real positive, matching, missed and unrelated controls together on the same synthetic QA app.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const {runSuite}=require('../runner/run.cjs');
const control=require('../runner/control.cjs'),render=require('../runner/report.cjs');
const {readBaseline,compare}=require('../runner/compare.cjs');
const source=path.resolve(__dirname,'../runner');
const base=process.argv[2]?path.resolve(process.argv[2]):fs.mkdtempSync(path.join(os.tmpdir(),'oa-controls-'));
if(process.argv[2])fs.mkdirSync(base);
const output=path.join(base,'run');
const file=name=>path.join(output,name);
const demo=require('../runner/duplicate.json').projects[0];
const clone=id=>({...structuredClone(demo),id});
async function test(){
  for(const expectFailure of [
    true,{step:4,action:'expectSent'}, {step:4,action:'expectSent',code:'*'},
    {step:4,action:'open',code:'extra_send'}, {step:1,action:'open',code:'extra_send'},
    {step:4,action:'expectSent',code:'extra_send',ignore:true}
  ])assert.throws(()=>control.validate({...demo,expectFailure}),/expectFailure/);
  const positive=clone('regular'),caught=clone('caught'),missed=clone('missed'),wrong=clone('wrong-reason'),
    plain=clone('plain-failure'),wrongStep=clone('wrong-step'),init=clone('wrong-id');
  positive.steps.at(-1).count=2;delete positive.expectFailure;
  missed.steps.at(-1).count=2;
  wrong.expectFailure.code='missing_send';
  delete plain.expectFailure;
  wrongStep.steps.push({...wrongStep.steps.at(-1)});
  wrongStep.expectFailure.step=5;
  init.menu.uri=init.menu.uri.replace('notify','other');
  init.liffId=init.liffId.replace('notify','other');
  const report=await runSuite({projects:[positive,caught,missed,wrong,plain,wrongStep,init]},source,output,{baseline:null});
  const rows=report.results;
  assert.deepEqual(rows.map(r=>r.control?.status),[undefined,'detected','missed','mismatch',undefined,'mismatch','mismatch']);
  assert.equal(rows[6].failureKind,'liff-startup');
  assert.equal(report.passed,1);
  assert.deepEqual(report.controls,{total:5,detected:1,missed:1,mismatch:3});
  assert.equal(report.unexpectedFailures,5);
  assert.deepEqual(report.levels.simulation,{verified:1,failed:5,detected:1,pending:0});
  for(const k of ['line','device','qaApi'])assert.equal(report.levels[k].pending,7);
  assert.equal(rows[1].passed,false);
  assert.equal(rows[1].failedStep,4);
  assert.equal(rows[1].steps[3].actual,'2');
  assert.equal(control.detected({...rows[1],errors:['first','unrelated']}),false);
  assert.equal(control.detected({...rows[1],failureKind:'liff-startup'}),false);
  const baseline=readBaseline(file('report.json'));
  assert.equal(compare(baseline,rows).unchanged,7);
  const newer=structuredClone(rows);
  newer[1].control.status='missed';
  assert.equal(compare(baseline,newer).regression,1);
  delete newer[1].control;
  assert.equal(compare(baseline,newer).missing,1);
  for(const doc of [render.shareable(report),fs.readFileSync(file('report.csv'),'utf8')]){
    assert.match(doc,/ตรวจพบตามคาด/);
    assert.match(doc,/ตรวจไม่พบปัญหาที่ตั้งไว้/);
  }
  assert.doesNotMatch(render.shareable(report),/wrong-reason|staff-a|extra_send|รายงานสาขา A/);
  const device=(...args)=>execFileSync(process.execPath,[path.join(source,'device.cjs'),...args],{cwd:base});
  device('levels','run','observations.json');
  device('record','run','observations.json','reviewed');
  const saved=JSON.parse(fs.readFileSync(path.join(base,'reviewed/report.json')));
  assert.deepEqual(saved.controls,report.controls);
  assert.equal(saved.unexpectedFailures,5);
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const page=await browser.newPage({offline:true});
    await page.goto(pathToFileURL(file('report.html')).href);
    const denied={...rows[0],steps:[{action:'expectAPI',passed:true,expected:'403',actual:'403'}]};
    assert.match(render({...report,results:[denied],total:1}),/ปฏิเสธตามคาด 1 ขั้นตอน/);
    denied.steps[0].actual='403, 200';
    assert.doesNotMatch(render({...report,results:[denied],total:1}),/ปฏิเสธตามคาด/);
    const sim=page.locator('tr[data-level=simulation]');
    assert.deepEqual((await sim.locator('td:not(.bar)').allTextContents()),['1','1','5','0']);
    assert.equal(await page.locator('body > details[open]').count(),5);
    assert.match(await page.locator('body > details').nth(1).locator('summary').first().innerText(),/ตรวจพบตามคาด/);
    for(const width of [320,440,1100]){
      await page.setViewportSize({width,height:800});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(process.argv[2])await page.screenshot({path:path.join(base,'dashboard-'+width+'.png')});
    }
  } finally {await browser.close()}
  console.log('PASS · explicit expected rejection, missed fault, different cause or step, unmarked failure, startup failure, comparison, recording, dashboard and PDF');
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{if(!process.argv[2])fs.rmSync(base,{recursive:true,force:true});});
