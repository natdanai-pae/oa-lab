'use strict';
// Exercise the actual CLI. All manual observations and case data are synthetic.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {createHash}=require('node:crypto');
const {spawnSync}=require('node:child_process');
const assert=require('node:assert/strict');
const {MODE}=require('../runner/compare.cjs');
const cli=path.resolve(__dirname,'../runner/device.cjs');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2iYgAAAAASUVORK5CYII=','base64');
const temp=process.argv[2] ? path.resolve(process.argv[2]) : fs.mkdtempSync(path.join(os.tmpdir(),'oa-device-'));
if(process.argv[2]) fs.mkdirSync(temp);
const write=(name,data)=>fs.writeFileSync(path.join(temp,name),JSON.stringify(data));
const read=(name)=>fs.readFileSync(path.join(temp,name),'utf8');
const run=(code,...args)=>{
  const result=spawnSync(process.execPath,[cli,...args],{cwd:temp,encoding:'utf8',timeout:45000});
  assert.equal(result.status,code,result.stderr+' '+result.stdout);
  assert(!/DO-NOT-ECHO/.test(result.stderr+result.stdout));
  return JSON.parse(code===0 ? result.stdout : result.stderr);
};
try {
  fs.mkdirSync(path.join(temp,'run'));
  const results=[true,false,true].map((passed,i)=>{
    const prefix='case-00'+(i+1)+'-ios';
    const screenshot=prefix+'.png',openingScreenshot=prefix+'-open.png';
    for(const name of [screenshot,openingScreenshot]) fs.writeFileSync(path.join(temp,'run',name),png);
    return {project:'demo',user:'test-'+i,platform:'ios',role:'test',branch:'A',passed,
      device:'iPhone',menu:{label:'demo'},profile:{displayName:'Anonymous'},events:[],errors:[],
      verification:{device:'pending'},acceptance:'pending',failedStep:passed ? undefined : 1,
      steps:[{action:'open',passed,screenshot:openingScreenshot}],screenshot,openingScreenshot};
  });
  const report={mode:MODE,started:'2025-01-01T02:00:00Z',total:3,passed:2,results,comparison:null};
  write('run/report.json',report);
  write('run/internal.json',{secret:'DO-NOT-ECHO'});
  const original=read('run/report.json');
  run(0,'template','run','template.json');
  run(2,'template','run','template.json');
  const form=JSON.parse(read('template.json'));
  assert.equal(form.schema,'oa-lab.device/1');
  assert.equal(form.reportSha256,createHash('sha256').update(original).digest('hex'));
  assert.deepEqual(form.cases.map(x=>x.case),[1,2,3]);
  const approved={device:'verified',reference:'QA-100',checkedAt:'2025-01-01T12:30:00+07:00'};
  const failed={device:'failed',reference:'QA-101',checkedAt:'2025-01-01T05:30:00.000Z'};
  Object.assign(form.cases[0],failed);
  Object.assign(form.cases[1],approved);
  const invalid=data=>{
    write('invalid.json',data);
    run(2,'record','run','invalid.json','unexpected');
    assert(!fs.existsSync(path.join(temp,'unexpected')));
  };
  invalid({...form,schema:'wrong'});
  invalid({...form,cases:form.cases.slice(1)});
  invalid({...form,acceptance:'approved'});
  for(const patch of [
    {case:2},{case:0},{case:'1'},{case:4},{device:'passed'},{acceptance:'approved'},{reference:''},
    {reference:'https://private.invalid/DO-NOT-ECHO'},{checkedAt:'2025-01-01T08:30:00'},
    {checkedAt:'2025-02-30T08:30:00Z'},{checkedAt:'2999-01-01T00:00:00Z'},{device:'pending'}
  ]) invalid({...form,cases:[{...form.cases[0],...patch},...form.cases.slice(1)]});
  fs.appendFileSync(path.join(temp,'run/report.json'),' ');
  invalid(form);
  write('run/report.json',{...report,mode:'unknown'});
  run(2,'template','run','rejected.json');
  write('run/report.json',{...report,results:[{...results[0],screenshot:'../evidence.png'},...results.slice(1)]});
  run(2,'template','run','rejected.json');
  write('run/report.json',report);
  const first=path.join(temp,'run',results[0].screenshot);
  if(process.platform!=='win32') {
    fs.unlinkSync(first);
    fs.symlinkSync(results[0].openingScreenshot,first);
    invalid(form);
    fs.unlinkSync(first);
  }
  fs.writeFileSync(first,'not an image');
  invalid(form);
  fs.writeFileSync(first,png);

  write('reviewed.json',{...form,cases:form.cases.slice().reverse()});
  const summary=run(0,'record','run','reviewed.json','new');
  assert.equal(summary.simulatedPassed,2);
  assert.deepEqual(summary.devices,{pending:1,verified:1,failed:1});
  assert.equal(summary.acceptance,'pending');
  assert.equal(read('run/report.json'),original);
  const saved=JSON.parse(read('new/report.json'));
  assert.deepEqual(saved.results.map(x=>x.verification),[failed,approved,{device:'pending'}]);
  assert.deepEqual(saved.results.map(x=>x.passed),[true,false,true]);
  assert(saved.results.every(x=>x.acceptance==='pending'));
  assert.equal(saved.passed,2);
  assert(fs.readFileSync(path.join(temp,'new',results[0].screenshot)).equals(png));
  assert(!fs.existsSync(path.join(temp,'new/internal.json')));
  for(const ext of ['html','csv']) {
    const text=read('new/report.'+ext);
    for(const label of ['QA-100','QA-101','มือถือไม่ผ่าน','ยืนยันบนมือถือแล้ว','รอตรวจบนมือถือ','รอตรวจรับ']) {
      assert(text.includes(label),label);
    }
  }
  assert(read('new/report.pdf').startsWith('%PDF-'));
  run(2,'record','run','reviewed.json','new');
  console.log('PASS · manual device CLI · SHA-256 binding, complete unique cases, strict timestamps, no links, anonymized PDF, independent offline and mobile results');
} finally {
  if(!process.argv[2]) fs.rmSync(temp,{recursive:true,force:true});
}
