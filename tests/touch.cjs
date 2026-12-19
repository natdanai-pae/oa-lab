'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {runTouch}=require('../runner/touch.cjs');
const [output,flag,requested]=process.argv.slice(2);
if((flag && (flag!=='--engine' || !requested)) || process.argv.length>5){
  throw Error('Use node tests/touch.cjs NEW_FOLDER [--engine chrome|webkit|both]');
}
const engine=requested||'both';
const root=output?path.resolve(output):fs.mkdtempSync(path.join(os.tmpdir(),'oa-touch-'));
if(output) fs.mkdirSync(root,{mode:0o700});
async function test(){
  const valid=path.join(root,'valid');
  const good=await runTouch(valid,engine);
  assert.equal(good.total,engine==='both'?6:3);
  assert.equal(good.passed,good.total,'Check browser installation and the per-case diagnostic report');
  assert.equal(good.blocked,0);
  assert.equal(good.failed,0);
  const saved=fs.readFileSync(path.join(valid,'report.json'),'utf8');
  assert.deepEqual(JSON.parse(saved),good);
  assert.doesNotMatch(saved,/https?:\/\/|file:\/\/|example\.invalid|data:image|\/(Users|home)\//i);
  const html=fs.readFileSync(path.join(valid,'report.html'),'utf8');
  assert(html.includes('WebKit กดค้างด้วยเหตุการณ์ DOM จำลอง'));
  for(const r of good.results){
    if(r.engine==='chrome')assert.deepEqual(r.connection,{urlMatched:true,contentReady:true,topLevel:true,
      noOpener:true,offline:true,afterTouch:true,afterResume:true});
    assert.equal(r.synthetic,r.mode==='hold'&&r.engine==='webkit');
    if(r.mode==='hold') assert(r.durationMs>=650);
    assert.equal(r.clickObserved,!r.synthetic);
    assert.equal(r.choiceChanged,!r.synthetic);
    assert.deepEqual(r.snapshots.map(s=>s.event),r.synthetic?['hold-ended','read-complete','read-complete']:[
      'change-applied','read-complete','read-complete','change-applied','read-complete'
    ]);
    const snapshots=r.snapshots;
    assert(snapshots[0].ms<snapshots[1].ms);
    for(const [i,s] of snapshots.entries()){
      assert(s.form&&s.link&&s.consent&&s.draftRetained);
      assert.equal(s.choice,!r.synthetic&&i<3?'custodian':'guardian');
      assert.equal(s.document,!r.synthetic&&i<3?'court-order':'birth-certificate');
      assert(s.viewport.width>0&&s.viewport.height>0);
    }
    const target=r.mode==='radio'?'custodian':'custodianText';
    assert(r.timeline.some(x=>x.event==='touchstart' && x.target===target && x.trusted===!r.synthetic));
    assert(r.timeline.some(x=>x.event==='hit-test' && x.target===target && x.hit===target && !x.covered));
    assert(r.timeline.some(x=>x.event==='resume' && !x.trusted));
    assert(r.timeline.some(x=>x.event==='focus' && x.target==='link'));
    assert(r.timeline.some(x=>x.event==='blur' && x.target==='link'));
    assert.equal(r.pageErrors+r.blockedRequests,0);
    assert.deepEqual(Object.keys(r.screenshots),r.synthetic?['before','after','resume']:['before','after','resume','back']);
    for(const image of Object.values(r.screenshots)){
      assert(html.includes(image));
      assert.equal(fs.readFileSync(path.join(valid,image)).subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    }
  }
  await assert.rejects(runTouch(valid,engine),{code:'EEXIST'});
  assert.equal(fs.readFileSync(path.join(valid,'report.json'),'utf8'),saved);
  const bad=await runTouch(path.join(root,'lost-form'),engine,{simulateLostForm:true});
  assert.equal(bad.failed,good.total);
  assert.equal(bad.blocked,0);
  for(const r of bad.results){
    assert.equal(r.failedStage,'reread');
    assert.equal(r.snapshots[0].form,true);
    assert.equal(r.snapshots[1].form,false);
    assert.equal(r.snapshots[1].link,false);
    assert(fs.statSync(path.join(root,'lost-form',r.screenshots.failure)).size>0);
  }
  const resume=await runTouch(path.join(root,'lost-on-resume'),engine,{simulateLostForm:'resume'});
  assert.equal(resume.failed,good.total);
  for(const r of resume.results){
    assert.equal(r.failedStage,'resume');
    assert.equal(r.snapshots[1].form,true);
    assert.equal(r.snapshots[2].form,false);
  }
  console.log('PASS · touch diagnostic ·',good.selectionVerified,'selection,',good.noClickPreserved,'no click,',bad.failed+resume.failed,'intentional lost forms detected');
}
test().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  if(!output) fs.rmSync(root,{recursive:true,force:true});
});
