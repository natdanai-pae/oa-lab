#!/usr/bin/env node
'use strict';
// Enter observations from a human tester. This never contacts LINE or certifies delivery.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {readBaseline}=require('./compare.cjs');
const levels=require('./levels.cjs');
const control=require('./control.cjs');
const {validTime}=levels;
const render=require('./report.cjs');
const schema='oa-lab.device/1';
const usage='node runner/device.cjs template|levels RUN_FOLDER observations.json | record RUN_FOLDER observations.json NEW_FOLDER';
const png=Buffer.from('89504e470d0a1a0a','hex');
const save=(file,data)=>fs.writeFileSync(file,data,{flag:'wx',mode:0o600});
const encode=data=>JSON.stringify(data,null,2)+'\n';
const fail=message=>{throw Object.assign(Error(message),{public:true});};
const check=(ok,message)=>{if(!ok) fail(message);};
const exact=(row,keys)=>row && typeof row==='object' && !Array.isArray(row) &&
  Object.keys(row).length===keys.length && keys.every(k=>Object.hasOwn(row,k));

function readFile(file,baseline=false) {
  const stat=fs.lstatSync(file);
  check(stat.isFile() && stat.nlink===1,'ระบุไฟล์ปกติที่ไม่มีลิงก์');
  const fd=fs.openSync(file,fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const info=fs.fstatSync(fd);
    check(info.isFile() && info.nlink===1 && info.ino===stat.ino && info.dev===stat.dev,
      'ข้อมูลไฟล์เปลี่ยนระหว่างอ่าน');
    if (!baseline) return fs.readFileSync(fd);
    // Validate the current runner format using the very same open descriptor.
    readBaseline(fd);
    const raw=Buffer.alloc(info.size);
    let position=0;
    while(position<raw.length) {
      const n=fs.readSync(fd,raw,position,raw.length-position,position);
      check(n>0,'รายงานไม่ครบ');
      position+=n;
    }
    const after=fs.fstatSync(fd);
    check(after.size===info.size && after.mtimeMs===info.mtimeMs,'รายงานเปลี่ยนระหว่างอ่าน');
    return raw;
  } finally {fs.closeSync(fd);}
}

function validateComparison(report) {
  const c=report.comparison;
  if(c==null) return;
  const fields=['regression','fixed','new','missing','unchanged'];
  const valid=Array.isArray(c.changes) && c.changes.length===report.total+c.missing &&
    fields.every(k=>Number.isSafeInteger(c[k]) && c[k]===c.changes.filter(r=>r.status===k).length) &&
    c.changes.every((r,i)=>{
      if(!fields.includes(r.status)) return false;
      const item=report.results[i];
      return item ? r.status!=='missing' && r.project===item.project && r.user===item.user &&
        r.platform===item.platform && r.after===(item.passed||control.detected(item)) : r.status==='missing';
    });
  check(valid,'ข้อมูลเปรียบเทียบไม่ตรงกับกรณีที่รัน');
}

function readRun(dir) {
  const root=path.resolve(dir);
  check(fs.lstatSync(root).isDirectory(),'เลือกโฟลเดอร์ผลทดสอบในเครื่องโดยตรง');
  const raw=readFile(path.join(root,'report.json'),true);
  const report=JSON.parse(raw);
  validateComparison(report);
  const images=new Set();
  for(const [i,item] of report.results.entries()) {
    const prefix='case-'+String(i+1).padStart(3,'0')+'-'+item.platform;
    const final=prefix+'.png',opening=prefix+'-open.png';
    check(item.menu && item.profile && Array.isArray(item.steps) && item.steps.length &&
      Array.isArray(item.events) && Array.isArray(item.errors) &&
      (item.passed ? item.failedStep===undefined : Number.isInteger(item.failedStep) &&
        item.failedStep>0 && item.failedStep<=item.steps.length),'ข้อมูลขั้นตอนไม่ครบ');
    check(item.screenshot===final && (item.openingScreenshot===undefined || item.openingScreenshot===opening),
      'ชื่อภาพไม่ตรงกับกรณีทดสอบ');
    images.add(final);
    if(item.openingScreenshot) images.add(opening);
    for(const [n,step] of item.steps.entries()) {
      const normal=n===0 ? opening : prefix+'-step-'+String(n+1).padStart(3,'0')+'.png';
      check(step.screenshot===normal || (!step.passed && step.screenshot===final),
        'ชื่อภาพไม่ตรงกับขั้นตอนทดสอบ');
      images.add(step.screenshot);
      if(step.observerScreenshot!==undefined) {
        check(step.observerScreenshot===prefix+'-observer-'+String(n+1).padStart(3,'0')+'.png','ชื่อภาพผู้สังเกตไม่ตรงกับขั้นตอน');
        images.add(step.observerScreenshot);
      }
    }
  }
  return {root,report,images,reportSha256:createHash('sha256').update(raw).digest('hex')};
}

function apply(run,file) {
  const form=JSON.parse(readFile(file));
  const extended=form?.schema===levels.schema;
  check(exact(form,['schema','reportSha256','cases']) && (extended || form.schema===schema) &&
    form.reportSha256===run.reportSha256,'แบบบันทึกไม่ตรงกับ report.json ต้นฉบับ');
  check(Array.isArray(form.cases) && form.cases.length===run.report.total,'ต้องระบุทุกกรณีในรายงาน');
  const seen=new Set();
  const counts={pending:0,verified:0,failed:0};
  for (const row of form.cases) {
    check(exact(row,extended ? ['case',...levels.keys] : ['case','device','reference','checkedAt']) &&
      Number.isInteger(row.case) && row.case>=1 && row.case<=run.report.total && !seen.has(row.case),
      'ตรวจเลขกรณีซ้ำหรือข้อมูลเกินแบบบันทึก');
    seen.add(row.case);
    const result=run.report.results[row.case-1];
    if(extended) {
      check(levels.keys.every(k=>levels.valid(row[k])),'ตรวจสถานะ รหัสหลักฐาน และเวลาในแต่ละขั้น');
      result.observations=Object.fromEntries(levels.keys.filter(k=>k!=='device').map(k=>[k,row[k]]));
    }
    const {device,reference,checkedAt}=extended ? {...row.device,device:row.device.status} : row;
    check(typeof device==='string' && Object.hasOwn(counts,device),'ใช้ pending, verified หรือ failed เท่านั้น');
    if(device==='pending') {
      check(reference==='' && checkedAt==='','กรณีที่รอตรวจให้เว้นรหัสและเวลาว่าง');
    } else {
      check(typeof reference==='string' && /^[A-Za-z][A-Za-z0-9_-]{1,31}$/.test(reference),
        'ใช้รหัสหลักฐานสมมติ เช่น QA-100 ห้ามใส่ชื่อ ลิงก์ หรือข้อมูลส่วนตัว');
      check(validTime(checkedAt),'ระบุเวลาตรวจจริงแบบ ISO พร้อมเขตเวลา และต้องไม่อยู่ในอนาคต');
    }
    counts[device]++;
    result.verification=device==='pending' ? {device} : {device,reference,checkedAt};
    result.acceptance='pending';
  }
  return counts;
}

async function main([command,dir,form,out,...extra]) {
  check(dir && form && !extra.length &&
    ((['template','levels'].includes(command) && out===undefined) || (command==='record' && out)),usage);
  const run=readRun(dir);
  const {report,reportSha256}=run;
  if (command==='levels') {
    save(form,encode(levels.template(report,reportSha256)));
    return {status:'levels',total:report.total,reportSha256};
  }
  if (command==='template') {
    const cases=report.results.map((_,i)=>({case:i+1,device:'pending',reference:'',checkedAt:''}));
    save(form,encode({schema,reportSha256,cases}));
    return {status:'template',total:cases.length,reportSha256};
  }
  const devices=apply(run,form);
  report.controls=control.summary(report);
  report.unexpectedFailures=report.total-report.passed-report.controls.detected;
  report.levels=levels.summary(report);
  const loadImage=name=>{
    const bytes=readFile(path.join(run.root,name));
    check(bytes.subarray(0,png.length).equals(png),'ไฟล์ภาพไม่ใช่ PNG');
    return bytes;
  };
  // Validate every input before creating an output. Never copy arbitrary side files.
  for (const name of run.images) loadImage(name);
  const html=render(report), csv=render.csv(report);
  const {chromium}=require('playwright');
  const browser=await chromium.launch({channel:'chrome'});
  try {
    fs.mkdirSync(out,{mode:0o700});
    for(const name of run.images) save(path.join(out,name),loadImage(name));
    save(path.join(out,'report.csv'),csv);
    save(path.join(out,'report.html'),html);
    await render.pdf(browser,report,path.join(out,'report.pdf'));
    const json=encode(report);
    save(path.join(out,'review.html'),require('./review.cjs')(report,json));
    save(path.join(out,'report.json'),json);
  } finally {await browser.close();}
  return {status:'recorded',reportSha256,total:report.total,simulatedPassed:report.passed,devices,acceptance:'pending'};
}
if(require.main===module) main(process.argv.slice(2))
  .then(result=>console.log(JSON.stringify(result)))
  .catch(err=>{
    const message=err.public ? err.message : err.code==='EEXIST' ? 'ใช้ไฟล์หรือโฟลเดอร์ปลายทางใหม่' :
      err.code==='ENOENT' ? 'ไม่พบไฟล์หรือโฟลเดอร์ที่ต้องใช้' :
      /browserType\.launch|Cannot find module 'playwright'/.test(err.message) ? 'ตรวจการติดตั้ง Chrome และ Playwright' :
      'ตรวจรายงาน OA Lab และไฟล์หลักฐานอีกครั้ง';
    console.error(JSON.stringify({status:'error',message}));
    process.exitCode=2;
  });
