// Browser regression test using only the bundled synthetic application.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {runSuite} = require('../runner/run.cjs');
const {readBaseline,compare} = require('../runner/compare.cjs');
const render = require('../runner/report.cjs');
const sample = require('../runner/sample.json');
const source = path.dirname(require.resolve('../runner/sample.json'));

async function check(dir) {
  const users = [{id:'\t=FORMULA()', displayName:'<script>privateName()</script>'}];
  function project(id,passes=true) {
    return {...sample.projects[0],id,steps:[{action:'expectVisible',selector:'#name'},
      {action:'expectURL',value:passes ? '/booking?branch=A' : 'invalid'}]};
  }
  const output = part => path.join(dir,part);
  const old = await runSuite({users,projects:[project('regresses'),project('fix',false),project('missing')]},
    source,output('old'),{baseline:null});
  assert.equal(old.passed,2);
  assert.equal(old.comparison,null);
  const baseline = output('old/report.json');
  const version = await runSuite({users,projects:[project('fix'),project('regresses',false),project('new')]},
    source,output('new'),{baseline});
  assert.equal(version.passed,2);
  const {comparison,results} = version;
  assert.deepEqual(comparison.changes.map(c=>c.status),['fixed','regression','new','missing']);
  for(const field of ['fixed','regression','new','missing']) assert.equal(comparison[field],1);
  assert.equal(comparison.unchanged,0);
  assert.equal(compare(readBaseline(baseline),old.results.toReversed()).unchanged,3);
  assert.equal(results[1].failedStep,3);
  assert.match(results[1].steps[2].error,/ระบุเส้นทาง/);
  const read = (file,encoding='utf8')=>fs.readFileSync(output('new/'+file),encoding);
  assert.deepEqual(JSON.parse(read('report.json')), JSON.parse(JSON.stringify(version)));
  const html=read('report.html');
  assert(!html.includes('<script>'));
  assert(html.includes('&lt;script&gt;'));
  assert(html.includes('ขั้นที่ 3'));
  for(const item of results) {
    assert.equal(item.steps.length,3);
    for(const [i,step] of item.steps.entries()) {
      assert.equal(step.passed,i+1!==item.failedStep);
      assert.equal(read(step.screenshot,null).subarray(1,4).toString(),'PNG');
      assert(html.includes('src="'+step.screenshot+'"'));
    }
  }
  const pdf=read('report.pdf',null);
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  assert(pdf.subarray(-32).toString().includes('%%EOF'));
  assert.doesNotMatch(render.shareable(version),/privateName|FORMULA|https?:|regresses|demoA|invalid/);
  const csv=read('report.csv');
  assert.equal(csv.charCodeAt(0),0xfeff);
  assert(csv.includes('"\' =FORMULA()"'));
  assert.equal(csv.trim().split('\r\n').length,5);
  for(const [bad,reason] of [
    [{...old,total:999},/รันครบ/],
    [{...old,passed:999},/ยอดตรง/],
    [{...old,results:[old.results[0],old.results[1],old.results[0]]},/ซ้ำ/]
  ]) {
    fs.writeFileSync(output('bad.json'),JSON.stringify(bad));
    await assert.rejects(runSuite({users,projects:[project('valid')]},source,output('unused'),
      {baseline:output('bad.json')}),reason);
    assert(!fs.existsSync(output('unused')));
  }
  console.log('PASS · offline reports · failures, PNGs, PDF, HTML, CSV, baseline matching and validation');
}

const temp = process.argv[2] ? path.resolve(process.argv[2]) : fs.mkdtempSync(path.join(os.tmpdir(),'oa-reports-'));
if (process.argv[2]) fs.mkdirSync(temp);
check(temp).catch(error=>{console.error(error); process.exitCode=1;}).finally(()=>{
  if (!process.argv[2]) fs.rmSync(temp,{recursive:true,force:true});
});
