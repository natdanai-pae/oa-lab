#!/usr/bin/env node
'use strict';
// One short-lived, detached worker per run. No server, shared browser profile or PID signals.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {randomBytes,createHash}=require('node:crypto');
const {spawn}=require('node:child_process');
const {parseArgs}=require('node:util');
const {filterSuite}=require('./select.cjs');

const flows=['sample','branches','consent','notifications','tracking','dialogue','duplicate'];
const ids=/^oa-run-bg-[a-f0-9]{24}$/;
const live=['queued','running','reporting','cancelling'];
const labels={queued:'กำลังเริ่ม',running:'กำลังทดสอบ',reporting:'กำลังสร้างรายงาน',
  passed:'เสร็จตามเงื่อนไข',failed:'พบกรณีไม่ผ่าน',error:'รันไม่สำเร็จ ตรวจชุดทดสอบ เบราว์เซอร์ และพื้นที่ว่าง',
  cancelled:'ยกเลิกแล้ว',cancelling:'กำลังยกเลิก',timeout:'หมดเวลาทดสอบ',interrupted:'การทำงานขาดช่วง'};
const now=()=>new Date().toISOString();
const marker='cancel.request';
const finished=job=>['passed','failed'].includes(job.state);

function directory(root,id){
  assert(typeof id==='string' && ids.test(id),'รหัสงานไม่ถูกต้อง');
  const dir=path.join(fs.realpathSync(root),id);
  assert(fs.lstatSync(dir).isDirectory() && fs.realpathSync(dir)===dir,'โฟลเดอร์งานไม่ถูกต้อง');
  return dir;
}
function read(root,id){
  const dir=directory(root,id);
  const file=path.join(dir,'status.json'), stat=fs.lstatSync(file);
  assert(stat.isFile() && stat.nlink===1 && stat.size<4096);
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  const {suite,platform,engine,createdAt,updatedAt,state,total,completed,passed,detected,failed}=data;
  assert(data.id===id && [...flows,'custom'].includes(suite) && ['ios','android','both'].includes(platform));
  assert(['chrome','webkit'].includes(engine) && typeof state==='string' && Object.hasOwn(labels,state));
  assert([createdAt,updatedAt].every(s=>typeof s==='string' && new Date(s).toISOString()===s));
  assert([total,completed,passed,detected,failed].every(n=>Number.isSafeInteger(n) && n>=0) &&
    total>=completed && completed===passed+detected+failed);
  const job={id,suite,platform,engine,createdAt,updatedAt,state,total,completed,passed,detected,failed};
  if(live.includes(state)){
    if(Date.now()-stat.mtimeMs>60000) job.state='interrupted';
    else if(fs.existsSync(path.join(dir,marker))) job.state='cancelling';
  }
  return job;
}
function list(root){
  return fs.readdirSync(root).filter(id=>ids.test(id)).flatMap(id=>{
    try{return [read(root,id)];}catch{return [];}
  }).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
}
function cancel(root,id){
  const job=read(root,id);
  if(live.includes(job.state)){
    try{fs.writeFileSync(path.join(directory(root,id),marker),'',{flag:'wx',mode:0o600});}
    catch(e){if(e.code!=='EEXIST')throw e;}
  }
  return read(root,id);
}
function evidence(dir,kind){
  const file=path.join(dir,'reports','report.'+kind);
  const stat=fs.lstatSync(file);
  assert(fs.realpathSync(file)===file && stat.isFile() && stat.nlink===1 && stat.size>0,'รายงานไม่สมบูรณ์');
  return file;
}
function reportPath(root,id,kind){
  assert(['html','pdf'].includes(kind) && finished(read(root,id)),'รายงานยังไม่พร้อม');
  return evidence(directory(root,id),kind);
}
function atomic(dir,name,body){
  const tmp=path.join(dir,'.'+randomBytes(12).toString('hex'));
  fs.writeFileSync(tmp,body,{flag:'wx',mode:0o600});
  fs.renameSync(tmp,path.join(dir,name));
}
// Only generated identifiers, validated enum values and counts are rendered.
function save(dir,job,state){
  job.state=state;
  job.updatedAt=now();
  const {id,total,completed,passed,detected,failed}=job;
  const next=live.includes(state)?'<meta http-equiv="refresh" content="3">':'';
  const links=finished(job)?'<nav><a href="reports/report.html">ดูรายงานพร้อมภาพ</a><a href="reports/report.pdf">เปิด PDF</a></nav>':'';
  const note=live.includes(state)?'อัปเดตทุก 3 วินาที ปิดหน้านี้ได้ งานจะทำต่อในเครื่อง':'';
  atomic(dir,'status.html',`<!doctype html><html lang="th"><meta charset="utf-8">${next}
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none'">
<title>OA Lab · ${labels[state]}</title>
<style>*{box-sizing:border-box}body{font:16px/1.6 system-ui,sans-serif;color:#183741;background:#f3f7f7;margin:auto;max-width:680px;padding:6vh 16px}header{display:flex;justify-content:space-between;color:#11634d}main{background:white;border:1px solid #d2e3e0;border-radius:20px;padding:clamp(16px,5vw,36px);margin:20px 0}h1{font-size:26px;line-height:1.35;margin:8px 0 16px}small,footer{font-size:14px;color:#506675;overflow-wrap:anywhere}progress{width:100%;accent-color:#05785c}section,nav{display:flex;flex-wrap:wrap;gap:12px 24px;margin:16px 0}strong{display:block;font-size:24px}a{padding:10px 16px;border:1px solid #05785c;border-radius:10px;text-decoration:none;color:#05785c;font-weight:bold}a:first-child{background:#05785c;color:white}</style>
<header><b>OA Lab</b><span>ทดสอบเบื้องหลัง</span></header>
<main><small>${job.suite} · ${job.engine} · ${job.platform}</small><h1>${labels[state]}</h1>
<b>ตรวจแล้ว ${completed} / ${total} กรณี</b><progress aria-label="ความคืบหน้า" max="${total}" value="${completed}"></progress>
<section><span>ผ่าน<strong>${passed}</strong></span><span>ตรวจพบตามคาด<strong>${detected}</strong></span><span>ไม่ผ่าน<strong>${failed}</strong></span></section>
${links}<small>${note}</small></main>
<footer>จำลอง LIFF แบบออฟไลน์ · ยังไม่ได้ยืนยันบน LINE หรือมือถือจริง<br>${id}<br>อัปเดต ${new Date(job.updatedAt).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'})} น. กรุงเทพฯ</footer></html>`);
  atomic(dir,'status.json',JSON.stringify(job,null,2)+'\n');
}

function plan(options){
  const {suite='sample',file,engine='chrome',timeoutMs=30*60*1000,platform,role,branch}=options;
  assert(flows.includes(suite) && (!file || suite==='sample'),'เลือกชื่อชุดทดสอบหรือไฟล์ JSON อย่างเดียว');
  assert(['chrome','webkit'].includes(engine) && Number.isSafeInteger(timeoutMs) && timeoutMs>0 && timeoutMs<=86400000,
    'เลือก chrome หรือ webkit และกำหนดเวลารวม 1–86400000 ms');
  const source=file?fs.realpathSync(file):path.join(__dirname,suite+'.json');
  assert(fs.statSync(source).isFile());
  const bytes=fs.readFileSync(source);
  const digest=createHash('sha256').update(bytes).digest('hex');
  const manifest=filterSuite(JSON.parse(bytes.toString('utf8')),{platform,role,branch});
  const screens=new Set(manifest.projects.flatMap(p=>p.platforms));
  assert(screens.size && [...screens].every(s=>s==='ios'||s==='android') && !(engine==='webkit' && screens.has('android')),
    'WebKit รองรับโปรไฟล์ ios เท่านั้น');
  const total=manifest.projects.reduce((n,p)=>n+p.users.length*p.platforms.length,0);
  assert(total>0,'ไม่พบกรณีทดสอบ');
  return {source,digest,manifest,total,timeoutMs,suite:file?'custom':suite,engine,platform:screens.size>1?'both':[...screens][0]};
}

function start(root,options={}){
  const {suite,engine,platform,total,source,digest}=plan(options);
  const id='oa-run-bg-'+randomBytes(12).toString('hex');
  root=fs.realpathSync(root);
  const dir=path.join(root,id);
  fs.mkdirSync(dir,{mode:0o700});
  const job={id,suite,engine,platform,createdAt:now(),total,completed:0,passed:0,detected:0,failed:0};
  save(dir,job,'queued');
  // No fixture contents in command arguments, public job state, or logs.
  const env={...process.env,OA_BACKGROUND_PLAN:JSON.stringify({...options,digest,file:options.file?source:undefined})};
  for(const key of ['PWDEBUG','PLAYWRIGHT_INSPECTOR','NODE_INSPECT_RESUME_ON_START'])delete env[key];
  const child=spawn(process.execPath,[__filename,'_work',id],{cwd:root,env,detached:true,stdio:'ignore',windowsHide:true});
  child.once('error',()=>save(dir,job,'error'));
  child.unref();
  return job;
}

async function work(id){
  const root=process.cwd(),dir=directory(root,id),job=read(root,id);
  assert(['queued','cancelling'].includes(job.state));
  const options=JSON.parse(process.env.OA_BACKGROUND_PLAN);
  delete process.env.OA_BACKGROUND_PLAN;
  process.umask(0o077);
  const controller=new AbortController();
  const {signal}=controller;
  let heartbeat,watch,timer;
  const stop=reason=>controller.abort(reason);
  const check=()=>{if(fs.existsSync(path.join(dir,marker)))stop('cancelled');};
  try{
    check();signal.throwIfAborted();
    const {manifest,source,engine,total,timeoutMs,digest}=plan(options);
    assert(digest===options.digest && total===job.total && engine===job.engine);
    save(dir,job,'running');
    watch=setInterval(check,200);
    heartbeat=setInterval(()=>{
      const t=new Date();
      try{fs.lutimesSync(path.join(dir,'status.json'),t,t);}catch{stop('error');}
    },5000);
    timer=setTimeout(()=>stop('timeout'),timeoutMs);
    const {runSuite}=require('./run.cjs');
    check();signal.throwIfAborted();
    const result=await runSuite(manifest,path.dirname(source),path.join(dir,'reports'),{
      baseline:null,engine,signal,
      onProgress({completed,passed,detected}){
        job.completed=completed; job.passed=passed;
        if(detected)job.detected++;
        job.failed=completed-passed-job.detected;
        save(dir,job,completed===total?'reporting':'running');
      }
    });
    check();signal.throwIfAborted();
    assert(result.total===total && result.results.length===total && job.completed===total &&
      result.unexpectedFailures===job.failed && result.controls.detected===job.detected);
    for(const kind of ['json','html','csv','pdf'])evidence(dir,kind);
    save(dir,job,job.failed?'failed':'passed');
  }catch{
    save(dir,job,signal.aborted?signal.reason:'error');
  }finally{
    clearInterval(heartbeat);clearInterval(watch);clearTimeout(timer);
  }
}

function main(){
  const [action='start',...args]=process.argv.slice(2);
  if(action==='_work' && process.env.OA_BACKGROUND_PLAN)return work(args[0]);
  if(action==='--help'||action==='help')return console.log([
    'OA Lab · ทดสอบเว็บจำลองเบื้องหลัง',
    '  start [--flow '+flows.join('|')+' | --suite FILE.json]',
    '        [--engine chrome|webkit] [--platform ios|android|both] [--branch NAME] [--role NAME]',
    '        [--timeout-ms 1800000] [--root DIR]',
    '  list | status ID | cancel ID   [--root DIR]',
    'ใช้โฟลเดอร์ผลเดิมกับทุกคำสั่ง ดู docs/background.md'
  ].join('\n'));
  const flags=['root','flow','suite','platform','engine','branch','role','timeout-ms'];
  const {values,positionals}=parseArgs({args,allowPositionals:true,options:Object.fromEntries(flags.map(k=>[k,{type:'string'}]))});
  const root=path.resolve(values.root||'.');
  assert(action==='start'||Object.keys(values).every(k=>k==='root'));
  let result;
  if(action==='start' && !positionals.length){
    assert(!(values.suite!==undefined && values.flow!==undefined) && values.suite!=='');
    const timeoutMs=values['timeout-ms']===undefined?undefined:Number(values['timeout-ms']);
    result=start(root,{suite:values.flow,file:values.suite,engine:values.engine,platform:values.platform,
      role:values.role,branch:values.branch,timeoutMs});
  }else if(action==='list' && !positionals.length) result=list(root);
  else if(positionals.length===1 && ['status','cancel'].includes(action))
    result=(action==='cancel'?cancel:read)(root,positionals[0]);
  else throw Error('ใช้ start, list, status ID หรือ cancel ID');
  if(!Array.isArray(result)){
    result.statusPage=path.join(root,result.id,'status.html');
    if(finished(result))result.report=reportPath(root,result.id,'html');
  }
  console.log(JSON.stringify(result,null,2));
}
module.exports={start,list,read,cancel,reportPath};
if(require.main===module)Promise.resolve().then(main).catch(()=>{
  console.error('ตรวจคำสั่ง ชุดทดสอบ รหัสงาน และโฟลเดอร์ผล ดู docs/background.md');
  process.exitCode=2;
});
