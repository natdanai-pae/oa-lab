'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const script=path.resolve(process.env.OA_LAB_SKILL || path.join(root,'skills/oa-lab'),'scripts/test.cjs');
const dir=process.argv[2] ? path.resolve(process.argv[2]) : fs.mkdtempSync(path.join(os.tmpdir(),'oa-bot-'));
if (process.argv[2]) fs.mkdirSync(dir);
const test=(code,...args)=>{
  const r=spawnSync(process.execPath,[script,...args],{cwd:dir,encoding:'utf8',timeout:90000,
    env:{...process.env,OA_LAB_BASELINE:'do-not-read-inherited-baseline'}});
  assert.equal(r.status,code,r.stdout+' '+r.stderr);
  const result=JSON.parse(r.stdout);
  assert(!/secret-sentinel|token-sentinel|private-note/.test(r.stderr+r.stdout));
  assert.equal(result.status,['passed','failed','error'][code]);
  if(code!==2) {
    const json=read(result.folder+'/report.json');
    assert.equal(result.total,json.results.length);
    assert.deepEqual(fs.readdirSync(path.join(dir,result.folder)).filter(f=>!f.endsWith('.png')).sort(),result.files.sort());
    assert.equal(result.screenshots,fs.readdirSync(path.join(dir,result.folder)).filter(f=>f.endsWith('.png')).length);
  }
  return result;
};
const read=f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));
const save=(name,data)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(data));
try {
  const demo=['--demo','--project','appointment','--platform','ios'];
  const a=test(0,...demo,'--users','2','--out','before');
  assert.equal(a.passed,2);
  assert.equal(a.screenshots,24);
  test(2,...demo,'--users','0','--out','baduser');
  test(2,...demo,'--users','2','--out','before');
  test(2,...demo,'--out','../escape');
  test(2,'--suite',path.join(root,'runner/sample.json'),'--out','outside');
  test(2,'--demo','--links','sample.json','--out','ambiguous');
  const less=test(1,...demo,'--users','1','--baseline','before/report.json','--out','less');
  assert.equal(less.comparison.missing,1);
  assert.equal(less.failed,0);
  const fixture=require('../examples/appointment-recording.json');
  fs.mkdirSync(path.join(dir,'appointment'));
  fs.copyFileSync(path.join(root,'runner/appointment/index.html'),path.join(dir,'appointment/index.html'));
  save('recording.json',fixture);
  const {readSuite}=require('../connect/replay.cjs');
  function version(n){
    const file='project-demo.170000000000'+n+'-12345678-4321-4321-abcd-0123456789af.json';
    save(file,fixture);
    return path.join(dir,file);
  }
  const versions=[version(1),version(2)];
  const web=path.join(dir,'appointment');
  const ids=versions.map(f=>readSuite(web,[f]).manifest.projects[0].id);
  assert.equal(ids[0],ids[1]);
  assert.throws(()=>readSuite(web,versions));
  const replay=['--web','appointment','--preset','recording.json'];
  assert.equal(test(0,...replay,'--out','recorded').passed,1);
  assert.deepEqual(read('recorded/report.json').results[0].steps.map(s=>s.action),['open','fill','click','expectContainsText']);
  const suite=require('../runner/sample.json');
  suite.projects=suite.projects.slice(0,1);
  suite.users=suite.users.slice(0,1);
  suite.platforms=['ios'];
  const run=['--suite','suite.json','--baseline'];
  const original=suite.projects[0].steps[3].value;
  suite.projects[0].steps[3].value='private-note';
  save('suite.json',suite);
  const fail=test(1,...run,'less/report.json','--out','regressed');
  assert.equal(fail.comparison.regression,1);
  assert.equal(fail.failures[0].step,5);
  suite.projects[0].steps[3].value=original;
  save('suite.json',suite);
  assert.equal(test(0,...run,'regressed/report.json','--out','fixed').comparison.fixed,1);
  suite.projects[0].steps=[];
  save('suite.json',suite);
  test(2,'--suite','suite.json','--out','noassert');
  const bank=require('../examples/oa-examples.json');
  bank.examples.push({...bank.examples[0],oa:'',liff:bank.examples[0].liff+'?q='+'a'.repeat(530)+'#view'});
  save('links.json',bank);
  assert.equal(test(0,'--links','links.json','--out','links').passed,3);
  assert.equal(read('links/report.json').results[2].qr,'skipped-over-512-bytes');
  bank.examples[0].liff+='?access_token=token-sentinel';
  save('links.json',bank);
  test(2,'--links','links.json','--out','badlinks');
  assert(!fs.existsSync(path.join(dir,'badlinks')));
  console.log('PASS · OpenBot commands · demo, replay, suite, links, missing case, regression at step 5, fix, error exit, path and privacy controls');
} finally {
  if(!process.argv[2]) fs.rmSync(dir,{recursive:true,force:true});
}
