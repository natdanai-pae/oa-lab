#!/usr/bin/env node
'use strict';
// Run from a trusted QA workspace. Never execute strings from a project or a chat.
const fs=require('node:fs');
const path=require('node:path');
const {parseArgs}=require('node:util');
const workspace=fs.realpathSync(process.cwd());
const usage='Use --demo | --flow branches|consent|notifications|tracking|dialogue|duplicate | --suite FILE | --web DIR --preset FILE | --links FILE, plus --out NEW_DIR';
function check(condition,message) {
  if (!condition) throw Object.assign(Error(message),{public:true});
}
function local(name,dir=false) {
  check(typeof name==='string' && name.trim(),'Missing workspace path');
  const file=fs.realpathSync(path.resolve(workspace,name));
  const relative=path.relative(workspace,file);
  check(relative!=='..' && !relative.startsWith('..'+path.sep) && !path.isAbsolute(relative),'Path outside workspace');
  const stat=fs.statSync(file);
  check(dir ? stat.isDirectory() : stat.isFile(),'Invalid file or directory');
  return file;
}
function plan(o) {
  if(o.web) return require('./connect/replay.cjs').readSuite(local(o.web,true),o.preset.map(p=>local(p)));
  if(o.flow) check(['branches','consent','notifications','tracking','dialogue','duplicate'].includes(o.flow),'Unknown offline flow');
  const file=o.demo||o.flow ? path.join(__dirname,'runner',(o.flow||'sample')+'.json') : local(o.suite);
  const sourceDir=path.dirname(file);
  const manifest=JSON.parse(fs.readFileSync(file,'utf8'));
  if (o.demo) {
    if (o.project) manifest.projects=manifest.projects.filter(p=>p.id===o.project);
    check(manifest.projects.length,'Use appointment or membership');
    if (o.platform && o.platform!=='both') {
      check(manifest.platforms.includes(o.platform),'Use ios, android or both');
      manifest.platforms=[o.platform];
    }
    if(o.users!==undefined) {
      check(/^[1-9]\d*$/.test(o.users) && Number(o.users)<=500,'Use 1 to 500 synthetic demo users per batch');
      manifest.users=Array.from({length:Number(o.users)},(_,i)=>({
        id:'demo-'+String(i+1).padStart(2,'0'),displayName:'ผู้ทดสอบ '+(i+1)
      }));
    }
  } else if (!o.flow) {
    for (const p of manifest.projects) local(path.resolve(sourceDir,p.dir),true);
  }
  const {filterSuite}=require('./runner/select.cjs');
  if (o.branch!==undefined||o.role!==undefined) {
    for(const k of ['branch','role']) check(o[k]===undefined||o[k].trim(),'Provide a role or branch name');
  }
  try { return {manifest:filterSuite(manifest,o),sourceDir}; }
  catch { check(false,'No matching test cases. Check the starting role, branch, platform and suite.'); }
}
function verifyFile(folder,name,magic) {
  check(path.basename(name)===name,'Unexpected evidence path');
  const file=path.join(folder,name);
  check(fs.statSync(file).size>0,'Empty evidence file');
  if(magic) {
    const header=Buffer.alloc(magic.length);
    const fd=fs.openSync(file,'r');
    try { fs.readSync(fd,header,0,header.length,0); } finally { fs.closeSync(fd); }
    check(header.equals(magic),'Invalid evidence file');
  }
}
function reason(item) {
  if(item.failureKind==='liff-startup') return 'เริ่ม LIFF ไม่สำเร็จ · '+item.liffStartup.hint;
  const action=item.steps[item.failedStep-1]?.action;
  const messages={expectRetained:'ฟอร์มหรือค่าหลังเปลี่ยนตัวเลือกไม่ตรง',
    observeReports:'เปิดหน้าติดตามไม่สำเร็จ',expectReportChange:'สถานะรายงานหรือประวัติไม่ตรง',
    quoteMessage:'อ้างข้อความไม่สำเร็จ',expectReply:'การ์ดหรือคำตอบไม่ตรง',expectDelivery:'ขั้นการส่งหรือจำนวนไม่ตรง',
    open:'ตรวจลิงก์ เมนู และ API จำลอง',fill:'ตรวจช่องกรอก',click:'ตรวจปุ่มที่เลือก',
    expectURL:'เส้นทางไม่ตรง',expectText:'ข้อความไม่ตรงหรือไม่ปรากฏ',expectContainsText:'ไม่พบข้อความที่ระบุ',
    expectVisible:'ไม่พบองค์ประกอบ',expectClosed:'ไม่พบเหตุการณ์ปิดหน้า',expectSent:'ข้อความจำลองไม่ตรง',
    expectSentCount:'จำนวนส่งจำลองไม่ตรง',expectAPI:'ผล API ไม่ตรง',expectChecked:'ตัวเลือกไม่ตรง',expectNoRequest:'พบคำขอที่ห้ามเรียก',
    expectRequestCount:'จำนวนคำขอไม่ตรง',expectHidden:'พบส่วนที่ห้ามแสดง',expectAbsentText:'พบข้อความที่ห้ามแสดง',
    expectDisabled:'ปุ่มไม่อยู่ในสถานะปิด',expectLoggedIn:'ตรวจสถานะการเข้าสู่ระบบ',switchUser:'ตรวจผู้ร่วมทดสอบ',
    attachDemo:'ตรวจช่องแนบไฟล์จำลอง',expireSession:'ตรวจสถานะหมดอายุ',reload:'ตรวจการเปิดหน้าใหม่',back:'ตรวจการย้อนกลับ',
    checkLiffInit:'ตรวจการเรียก liff.init'};
  return Object.hasOwn(messages,action) ? messages[action] : 'ตรวจหลักฐานในเครื่อง';
}
async function main() {
  const string={type:'string'};
  let o;
  try {
    o=parseArgs({options:{demo:{type:'boolean'},engine:string,flow:string,role:string,branch:string,users:string,platform:string,project:string,suite:string,
      web:string,preset:{type:'string',multiple:true},links:string,baseline:string,out:string}}).values;
  } catch { check(false,usage); }
  check([o.demo,o.flow,o.web,o.suite,o.links].filter(v=>v!==undefined).length===1 &&
    !Object.values(o).some(v=>typeof v==='string' && !v.trim()) &&
    (!!o.web===!!o.preset) && (!o.links||!o.baseline) &&
    (o.demo||['project','users'].every(k=>o[k]===undefined)) &&
    (o.demo||o.suite||o.flow||!o.platform) && (o.flow||o.suite||(!o.role&&!o.branch)),usage);
  check(o.engine===undefined || (!o.links && ['chrome','webkit'].includes(o.engine)),'Use chrome or webkit for browser tests');
  if(o.engine==='webkit' && !o.web) {
    check(!o.platform || o.platform==='ios','WebKit supports only the ios profile');
    o.platform='ios';
  }
  check(o.out && !path.isAbsolute(o.out) && o.out.split(/[\\/]/).every(p=>p && !p.startsWith('.')),
    'Choose a new visible output directory inside the workspace');
  const output=path.join(local(path.dirname(o.out),true),path.basename(o.out));
  check(!fs.existsSync(output),'Choose a new output directory');
  check(Number(process.versions.node.split('.')[0])>=22,'Install Node.js 22+');
  try { require.resolve('playwright'); } catch { check(false,'Install Playwright 1.66.0 for the skill and check NODE_PATH'); }
  delete process.env.OA_LAB_BASELINE;
  const baseline=o.baseline ? local(o.baseline) : undefined;
  // stdout is reserved for one JSON envelope. Runner progress is anonymous.
  console.log=console.error;
  let report;
  if(o.links) report=await require('./check-links.cjs').checkLinks(local(o.links),output);
  else {
    const {manifest,sourceDir}=plan(o);
    report=await require('./runner/run.cjs').runSuite(manifest,sourceDir,output,{baseline,engine:o.engine});
  }
  const {mode,total,passed,results,comparison}=report;
  const files=o.links ? ['report.json'] : ['report.json','report.html','report.csv','report.pdf','review.html'];
  for(const file of files) verifyFile(output,file,file==='report.pdf' ? Buffer.from('%PDF-') : null);
  const saved=JSON.parse(fs.readFileSync(path.join(output,'report.json'),'utf8'));
  check(total>0 && saved.total===total && saved.passed===passed && saved.results.length===total &&
    saved.results.filter(r=>r.passed===true).length===passed,'Incomplete report');
  let screenshots=0;
  const failures=[];
  const cases=[];
  const codes={role:new Map(),branch:new Map()};
  const code=(key,name)=> {
    if(!name)return undefined;
    if(!codes[key].has(name))codes[key].set(name,(key==='role'?'R':'B')+(codes[key].size+1));
    return codes[key].get(name);
  };
  for(const [i,row] of results.entries()) {
    if(!o.links) {
      const names=new Set([row.screenshot,...row.steps.map(s=>s.screenshot),...row.steps.map(s=>s.observerScreenshot).filter(Boolean)]);
      for(const name of names) verifyFile(output,name,Buffer.from('89504e470d0a1a0a','hex'));
      screenshots+=names.size;
      cases.push({case:i+1,platform:row.platform,passed:row.passed,
        ...(row.control?{control:row.control.status}:{}),role:code('role',row.role),
        branch:code('branch',row.branch),device:'pending',acceptance:'pending'});
    }
    if(!row.passed) failures.push(o.links ? {case:i+1,kind:row.kind,example:row.example} :
      {case:i+1,platform:row.platform,step:row.failedStep,reason:reason(row),image:row.screenshot,
        ...(row.control?{control:row.control.status}:{})});
  }
  for(const failure of failures) {
    if(o.links) break;
    const step=results[failure.case-1].steps[failure.step-1];
    if(['expectSent','expectSentCount','expectNoRequest','expectRequestCount'].includes(step.action) &&
      /^\d+$/.test(step.expected)&&/^\d+$/.test(step.actual)){
      failure.expected=Number(step.expected);failure.actual=Number(step.actual);
    }
  }
  const failed=total-passed;
  const {changes,...summary}=comparison||{};
  const ok=!failed && !comparison?.missing;
  process.stdout.write(JSON.stringify({status:ok?'passed':'failed',mode,total,passed,failed,
    comparison:comparison ? summary : null,failures,...(o.links?{}:{cases,levels:report.levels,controls:report.controls,unexpectedFailures:report.unexpectedFailures}),screenshots,folder:o.out,files})+'\n');
  if(!ok) process.exitCode=1;
}
main().catch(e=>{
  const message=e?.public ? e.message : e?.code==='ENOENT' ? 'Missing input, output parent or evidence' :
    e instanceof SyntaxError ? 'Invalid JSON' : /executable|browserType\.launch/.test(e.message) ?
    'Check Chrome installation and permissions. For WebKit, install the matching Playwright WebKit build' : 'Check the workspace, input format, test expectations and baseline';
  process.stdout.write(JSON.stringify({status:'error',message})+'\n');
  process.exitCode=2;
});
