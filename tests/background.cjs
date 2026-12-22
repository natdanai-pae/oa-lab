'use strict';
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const bg=require('../runner/background.cjs');
const script=require.resolve('../runner/background.cjs');
const active=j=>['queued','running','reporting','cancelling'].includes(j.state);
async function waitFor(dir,id,condition,timeout=60000){
  const end=Date.now()+timeout;
  do {
    const state=bg.read(dir,id);
    if(condition(state))return state;
    await delay(100);
  }while(Date.now()<end);
  assert.fail('Job did not reach expected state: '+bg.read(dir,id).state);
}
function workspace(t){
  const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'oa-bg-test-')));
  t.after(async()=>{
    for(const j of bg.list(dir).filter(active)){
      bg.cancel(dir,j.id);
      await waitFor(dir,j.id,x=>!active(x));
    }
    fs.rmSync(dir,{recursive:true,force:true});
  });
  return dir;
}
function cli(dir,...args){
  // The starter process must exit before the worker finishes.
  const r=spawnSync(process.execPath,[script,...args],{cwd:dir,timeout:7000,encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  return JSON.parse(r.stdout);
}
test('detached CLI returns immediately, survives exit and can cancel one of two workers',async t=>{
  const dir=workspace(t);
  const a=cli(dir,'start','--flow','tracking'),b=cli(dir,'start','--flow','duplicate');
  assert.equal(a.state,'queued');
  assert.notEqual(a.id,b.id);
  assert.equal(cli(dir,'list').length,2);
  assert(active(cli(dir,'status',a.id)));
  assert.throws(()=>bg.reportPath(dir,a.id,'html'));
  cli(dir,'cancel',a.id);
  assert.equal((await waitFor(dir,a.id,x=>!active(x))).state,'cancelled');
  const done=await waitFor(dir,b.id,x=>!active(x));
  assert.deepEqual([done.state,done.completed,done.total,done.detected,done.passed,done.failed],['passed',1,1,1,0,0]);
  assert.equal(bg.cancel(dir,b.id).state,'passed');
  const status=cli(dir,'status',b.id);
  assert.equal(status.report,bg.reportPath(dir,b.id,'html'));
  assert(fs.readFileSync(status.statusPage,'utf8').includes('reports/report.pdf'));
  assert(fs.readFileSync(bg.reportPath(dir,b.id,'pdf')).subarray(0,5).equals(Buffer.from('%PDF-')));
  assert.equal(fs.statSync(path.join(dir,b.id)).mode&0o077,0);
  assert.throws(()=>bg.reportPath(dir,b.id,'../json'));
  assert.throws(()=>bg.reportPath(dir,a.id,'pdf'));
});
test('time limits, invalid inputs, interruption and filesystem boundaries',async t=>{
  const dir=workspace(t);
  for(const args of [{suite:'../../etc'},{engine:'bad'},{timeoutMs:0},{platform:'android',engine:'webkit'},
    {file:path.join(dir,'missing.json')},{branch:'missing'}])assert.throws(()=>bg.start(dir,args));
  assert.equal(bg.list(dir).length,0);
  assert.throws(()=>bg.cancel(dir,'../unrelated'));
  const a=bg.start(dir,{suite:'tracking',timeoutMs:100});
  assert.equal((await waitFor(dir,a.id,x=>!active(x))).state,'timeout');
  const alias='oa-run-bg-'+'f'.repeat(24);
  fs.symlinkSync(a.id,path.join(dir,alias),'dir');
  assert.throws(()=>bg.cancel(dir,alias));
  const file=path.join(dir,a.id,'status.json');
  fs.writeFileSync(file,JSON.stringify({...a,state:'running'}));
  fs.utimesSync(file,0,0);
  assert.equal(bg.read(dir,a.id).state,'interrupted');
  fs.writeFileSync(file,'bad job state');
  assert.deepEqual(bg.list(dir),[]);
});
test('custom multi-case suite respects filters and exposes real failures only after complete reports',async t=>{
  const dir=workspace(t);
  const p=structuredClone(require('../runner/sample.json').projects[0]);
  p.steps=[{action:'expectLoggedIn',value:false}];
  const manifest={projects:[p],platforms:['ios','android'],users:['a','b','c'].map(id=>({
    id,displayName:'NOT_IN_JOB_STATE',role:'reader',branch:id==='c'?'B':'A'
  }))};
  const root=path.join(dir,p.dir);
  fs.mkdirSync(root);
  fs.copyFileSync(require.resolve('../runner/appointment/index.html'),path.join(root,'index.html'));
  fs.writeFileSync(path.join(dir,'custom.json'),JSON.stringify(manifest));
  const j=cli(dir,'start','--suite','custom.json','--branch','A','--platform','ios','--role','reader');
  assert.equal(j.total,2);
  const row=await waitFor(dir,j.id,x=>!active(x));
  assert.deepEqual([row.state,row.completed,row.failed,row.detected],['failed',2,2,0]);
  assert(!JSON.stringify(row).includes('NOT_IN_JOB_STATE'));
  assert(!fs.readFileSync(j.statusPage,'utf8').includes('NOT_IN_JOB_STATE'));
  const html=bg.reportPath(dir,j.id,'html');
  fs.renameSync(html,html+'.original');
  fs.symlinkSync(html+'.original',html);
  assert.throws(()=>bg.reportPath(dir,j.id,'html'));
});
