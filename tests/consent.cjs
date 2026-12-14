'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const os=require('node:os');
const {runSuite}=require('../runner/run.cjs');
const suite=require('../runner/consent.json');
const sourceDir=path.join(__dirname,'../runner');
const dest=process.argv[2] ? path.resolve(process.argv[2]) : fs.mkdtempSync(path.join(os.tmpdir(),'oa-consent-'));
if(process.argv[2]) fs.mkdirSync(dest);
async function test(){
  const report=await runSuite(suite,sourceDir,path.join(dest,'suite'),{baseline:null});
  assert.equal(report.total,7);
  assert.equal(report.passed,report.total,'Review failed consent steps in report.html');
  for(const item of report.results){
    const confirmations=item.events.filter(e=>e.type==='sent');
    const approved=['consent-guardian','consent-custodian'].includes(item.project);
    assert.equal(confirmations.length,approved?1:0,item.project);
    if(approved){
      assert.equal(confirmations[0].value.length,1);
      assert.equal(confirmations[0].value[0].text,'ยืนยันคำขอ QA-042');
    }
    for(const step of item.steps) {
      assert(step.passed && step.screenshot);
      assert(fs.existsSync(path.join(dest,'suite',step.screenshot)));
    }
  }
  // Two deliberately incorrect expectations must both fail, even on the other profile.
  const projects=structuredClone(suite.projects.filter(p=>['consent-unassigned','consent-withdraw'].includes(p.id)));
  for(const project of projects){
    if(project.id==='consent-unassigned'){
      project.steps=[{action:'expectVisible',selector:'#sign'}];
    }else{
      const end=project.steps.findIndex(s=>s.action==='reload');
      assert(end>0);
      project.steps=project.steps.slice(0,end+1);
      project.steps.push({action:'expectText',selector:'#status-promotion',value:'อนุญาต'});
    }
  }
  const wrong=await runSuite({projects,platforms:['android']},sourceDir,path.join(dest,'negative'),{baseline:null});
  assert.equal(wrong.total,2);
  assert.equal(wrong.passed,0);
  for(const item of wrong.results){
    const expected=projects.find(x=>x.id===item.project).steps;
    assert.equal(item.failedStep,1+expected.length);
    assert.equal(item.steps.at(-1).action,expected.at(-1).action);
  }
  console.log('PASS · 7 synthetic consent flows and 2 intentional failures · withdrawal, representative, proof, signatures, branch and retry');
}
test().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  if(!process.argv[2]) fs.rmSync(dest,{recursive:true,force:true});
});
