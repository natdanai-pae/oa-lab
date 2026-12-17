'use strict';
// Run against the source or the unpacked Skill, using only fabricated data.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const cli=path.resolve(process.env.OA_LAB_SKILL||path.join(root,'skills/oa-lab'),'scripts/test.cjs');
const dir=process.argv[2]?path.resolve(process.argv[2]):fs.mkdtempSync(path.join(os.tmpdir(),'oa-flows-'));
if(process.argv[2]) fs.mkdirSync(dir);
function check(status,out,...args){
  const result=spawnSync(process.execPath,[cli,...args,'--out',out],{cwd:dir,encoding:'utf8',timeout:90000});
  assert.equal(result.status,status,result.stdout+result.stderr);
  const info=JSON.parse(result.stdout);
  assert.equal(info.status,['passed','failed','error'][status]);
  assert.doesNotMatch(result.stdout+result.stderr,/hidden-demo|U[a-f0-9]{32}|example\.invalid/);
  if(status===2) return;
  const file=name=>fs.readFileSync(path.join(dir,out,'report.'+name));
  const report=JSON.parse(file('json'));
  assert.equal(info.total,report.results.length);
  assert.equal(info.passed,report.passed);
  assert(info.cases.every(c=>c.device==='pending' && c.acceptance==='pending'));
  assert(report.results.every(r=>r.verification.device==='pending' && r.acceptance==='pending'));
  assert(file('pdf').subarray(0,5).equals(Buffer.from('%PDF-')));
  assert(file('html').includes('รอตรวจรับ') && file('csv').includes('รอตรวจบนมือถือ'));
  return {info,report};
}
try {
  check(2,'empty','--flow','branches','--branch','Z');
  check(2,'unknown','--flow','../../no');
  check(2,'bad','--flow','notifications','--platform','desktop');
  const {info:negative}=check(1,'negative','--flow','duplicate');
  assert.equal(negative.unexpectedFailures,0);
  assert.equal(negative.controls.detected,1);
  assert.equal(negative.failures[0].control,'detected');
  assert.equal(negative.failures[0].expected,1);
  assert.equal(negative.failures[0].actual,2);
  assert.equal(negative.failures[0].step,4);
  const notice=['--flow','notifications','--role','employee','--branch','B'];
  const {info:both}=check(0,'both',...notice,'--platform','both');
  assert.equal(both.passed,2);
  assert(both.cases.every(row=>row.role==='R1' && row.branch==='B1'));
  const {info:less}=check(1,'missing',...notice,'--baseline','both/report.json');
  assert.equal(less.comparison.missing,1);
  assert.equal(less.failed,0);
  const {report:signed}=check(0,'signed','--flow','consent','--branch','A','--role','custodian');
  assert.equal(signed.passed,1);
  assert.deepEqual(new Set(signed.results[0].steps.map(s=>s.role)),new Set(['owner','custodian','reviewer']));
  const projects=[];
  function project(id,js,steps,init=true){
    fs.mkdirSync(path.join(dir,id));
    fs.writeFileSync(path.join(dir,id,'index.html'),'<meta name="viewport" content="width=device-width"><p id="visible">hidden-demo</p><script>(async()=>{'+
      (init?'await liff.init({liffId:"000-demo"});':'')+js+'})()</script>');
    projects.push({id,dir:id,liffId:'000-demo',menu:{label:'Test',uri:'https://liff.line.me/000-demo'},
      fixtures:[{path:'/private',json:{ok:true}}],steps});
  }
  const shown={action:'expectVisible',selector:'#visible'};
  project('hidden','',[{action:'expectHidden',selector:'#visible'}]);
  project('leak','',[{action:'expectAbsentText',value:'hidden-demo'}]);
  project('request','await fetch("/private")',[{action:'expectNoRequest',value:'/private'}]);
  project('bundled','const sdk="@line/liff";',[shown],false);
  project('wrong','await liff.init({liffId:"other"})',[shown],false);
  project('delayed','await new Promise(r=>setTimeout(r,220));await liff.init({liffId:"000-demo"})',[shown,{action:'reload'}],false);
  project('batch','await liff.sendMessages([{type:"text",text:"a"},{type:"text",text:"b"}])',[
    {action:'expectSentCount',unit:'calls',count:1},{action:'expectSentCount',count:2}]);
  project('late','const msg=[{type:"text",text:"a"}];await liff.sendMessages(msg);setTimeout(()=>liff.sendMessages(msg),480)',[
    {action:'expectSentCount',count:1},{action:'expectHidden',selector:'#hidden'},{action:'expectHidden',selector:'#hidden'}]);
  fs.writeFileSync(path.join(dir,'suite.json'),JSON.stringify({users:[{id:'self',displayName:'hidden-demo'}],projects}));
  const {report,info}=check(1,'controls','--suite','suite.json');
  assert.deepEqual(report.results.map(i=>i.passed),[false,false,false,false,false,true,true,false]);
  assert.equal(report.results[3].failureKind,'liff-startup');
  assert.equal(report.results[3].liffStartup.possibleBundledSDK,true);
  assert.match(info.failures[3].reason,/SDK/);
  assert.equal(report.results[4].liffStartup.state,'wrong-id');
  assert.equal(report.results[7].failedStep,2);
  assert.equal(report.results[7].steps[1].actual,'2');
  console.log('PASS · filtered users, handoff roles, missing case, duplicates, late send, count units, denied requests, visible data and SDK startup');
} finally {
  if(!process.argv[2]) fs.rmSync(dir,{recursive:true,force:true});
}
