#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const assert = require('node:assert/strict');
const {chromium, devices} = require('playwright');
const {APP,args,profiles,assets,identity,launchTarget,installMock,fixtures,intercept} = require('../runner/offline.cjs');
const DESK = 'https://desk.invalid/';
const mime = {
  html:'text/html; charset=utf-8',htm:'text/html; charset=utf-8',js:'text/javascript',mjs:'text/javascript',
  css:'text/css',json:'application/json',webmanifest:'application/manifest+json',wasm:'application/wasm',
  svg:'image/svg+xml',ico:'image/x-icon',jpg:'image/jpeg',jpeg:'image/jpeg',mp3:'audio/mpeg',
  mp4:'video/mp4',ogg:'audio/ogg',webm:'video/webm',woff:'font/woff',woff2:'font/woff2',otf:'font/otf',ttf:'font/ttf'
};

// Only the bytes explicitly picked by the user. No filesystem access from the test page.
function readFolder(files) {
  assert(Array.isArray(files) && files.length,'เลือกโฟลเดอร์เว็บที่มี index.html');
  const map = new Map();
  let bytes = 0;
  for (const {name,base64} of files) {
    assert(typeof name==='string' && assets.test(name) && !/[\\:\0]/.test(name) &&
      name.split('/').every(p=>p && !p.startsWith('.') && p!=='node_modules'),'พบชื่อไฟล์ที่ไม่รองรับในโฟลเดอร์');
    assert(!map.has(name) && typeof base64==='string','ตรวจไฟล์ซ้ำหรือไฟล์ไม่สมบูรณ์');
    const body = Buffer.from(base64,'base64');
    bytes += body.length;
    assert(bytes<=90*1024*1024,'เลือกเฉพาะโฟลเดอร์เว็บที่ build แล้ว ขนาดรวมไม่เกิน 90 MB');
    const ext=path.extname(name).slice(1).toLowerCase();
    map.set(name,{body,contentType:mime[ext]||'image/'+ext});
  }
  assert(map.has('index.html'),'ไม่พบ index.html ที่รากของโฟลเดอร์');
  return pathname=>map.get(decodeURIComponent(pathname).slice(1));
}
// Only this fixed file can be launched outside the isolated QA browser.
function openInBrowser(url) {
  const [tool, ...args] = process.platform==='darwin' ? ['/usr/bin/open'] :
    process.platform==='win32' ? ['rundll32.exe','url.dll,FileProtocolHandler'] : ['xdg-open'];
  return promisify(execFile)(tool,[...args,url],{windowsHide:true,timeout:15000});
}
async function openDesk({headless=false, openLinkPage=openInBrowser}={}) {
  const browser = await chromium.launch({channel:'chrome', headless,args});
  const closed = new Promise(resolve=>browser.once('disconnected',resolve));
  const offline = {offline:true,serviceWorkers:'block',acceptDownloads:false,locale:'th-TH',timezoneId:'Asia/Bangkok'};
  const context=await browser.newContext({...offline,viewport:headless?{width:1366,height:875}:null});
  const desk=await context.newPage();
  const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
  await context.route('**/*',r=>r.request().url()===DESK && r.request().isNavigationRequest()
    ? r.fulfill({body:html,contentType:'text/html; charset=utf-8'}) : r.abort());
  let active, busy=false;
  async function open(input) {
    const {files,uri,endpointPath,platform,loggedIn=true,displayName,expectedText=''}=input;
    assert(Object.hasOwn(profiles,platform) && typeof loggedIn==='boolean','ตรวจโปรไฟล์และสถานะเข้าระบบ');
    assert(typeof displayName==='string' && displayName.trim(),'ระบุชื่อบัญชีทดสอบ');
    const {liffId,target}=launchTarget(uri,endpointPath||'/');
    const {profile,expand}=identity(liffId,{id:displayName.trim(),displayName:displayName.trim()},platform);
    const file=readFolder(files);
    const lookup=fixtures(input.fixtures,expand);
    const expected=expand(expectedText.trim());
    if (active) await active.close().catch(()=>{});
    const {defaultBrowserType,...device}=devices[profiles[platform]];
    const ctx=await browser.newContext({...device,...offline,reducedMotion:'reduce'});
    active=ctx;
    const page=await ctx.newPage();
    page.setDefaultTimeout(5500);
    const gaps=new Map(), errors=new Set();
    let ready=false, matched=false, complete=false, screenshot, timer;
    const summary=()=>{
      const missing=[...gaps.values()];
      const ok=ready && !missing.length && !errors.size && (!expected || matched);
      const lines=[];
      if (missing.length) lines.push('ยังขาดคำตอบ API '+missing.length+' รายการ เติมข้อมูลจำลองแล้วลองใหม่');
      if (!ready) lines.push('ยังไม่พบ liff.init() ที่สำเร็จ ถ้าใช้ @line/liff ให้สร้างเว็บ QA ด้วยคำสั่ง Vite ในคู่มือ');
      if (expected && !matched) lines.push('ยังไม่พบข้อความที่คาดบนหน้าเว็บ');
      if (errors.size) lines.push(...[...errors].slice(0,3));
      if (ok) lines.push(expected?'พบข้อความที่คาดและเริ่ม LIFF จำลองสำเร็จ':'เปิด LIFF จำลองแล้ว ยังไม่ได้กำหนดข้อความเพื่อตรวจผล');
      return {ok,missing,message:lines.join('\n'),screenshot};
    };
    // Continue reporting unknown requests after the operator interacts with the mobile tab.
    function update() {
      if (!complete || active!==ctx || page.isClosed()) return;
      clearTimeout(timer);
      timer=setTimeout(async()=>{
        if (active!==ctx || page.isClosed()) return;
        try {
          screenshot='data:image/png;base64,'+(await page.screenshot({scale:'css',timeout:1800})).toString('base64');
          if (active===ctx && desk.url()===DESK) await desk.evaluate(result=>window.oaStatus?.(result),summary());
        } catch { /* the operator may have closed a tab */ }
      },240);
    }
    const blocked=reason=>{errors.add(String(reason).slice(0,260));update();};
    page.on('pageerror',e=>blocked(e.message));
    page.on('close',()=>clearTimeout(timer));
    ctx.on('page',p=>{blocked('ปิดกั้นหน้าต่างใหม่');void p.close().catch(()=>{});});
    await ctx.routeWebSocket('**/*',ws=>{blocked('ปิดกั้น WebSocket');void ws.close().catch(()=>{});});
    await ctx.route('**/*',async route=>{
      try {
        await intercept(route,{file,lookup,blocked,onFixture:update,missing:r=>{gaps.set(r.method+' '+r.path,r);update();}});
      } catch(e) {blocked(e.message);await route.abort().catch(()=>{});}
    });
    await page.exposeBinding('recordMock',({frame},event)=>{
      if (frame!==page.mainFrame() || new URL(frame.url()).origin!==APP) return;
      if(event.type==='init' && event.value===liffId) ready=true;
      if(event.type==='wrongId') blocked('LIFF ID ในเว็บกับปุ่มไม่ตรงกัน');
      update();
    });
    await page.addInitScript(installMock,{app:APP,liffId,profile,platform,loggedIn});
    try {
      await page.goto(target,{waitUntil:'domcontentloaded',timeout:12000});
      const until=Date.now()+5000;
      do {
        if (ready && expected) matched=await page.getByText(expected,{exact:false}).first().isVisible();
        if (errors.size || gaps.size || (ready && (!expected || matched))) break;
        await new Promise(resolve=>setTimeout(resolve,80));
      } while (Date.now()<until && !page.isClosed());
      await page.waitForLoadState('networkidle',{timeout:1300}).catch(()=>{});
      if (expected) matched=await page.getByText(expected,{exact:false}).first().isVisible();
      screenshot='data:image/png;base64,'+(await page.screenshot({scale:'css'})).toString('base64');
      if (!summary().ok) await desk.bringToFront();
    } catch(e) { blocked(e.message); }
    complete=true;
    return summary();
  }
  await desk.exposeBinding('oaOpenLinks',async ({frame})=>{
    assert(frame===desk.mainFrame() && frame.url()===DESK, 'เปิดจากหน้าตั้งค่าเท่านั้น');
    await openLinkPage(pathToFileURL(path.resolve(__dirname,'../OA-Lab.html')).href+'#links');
  });
  await desk.exposeBinding('oaSave',({frame},values)=>{
    assert(frame===desk.mainFrame() && frame.url()===DESK, 'เปิดจากหน้าตั้งค่าเท่านั้น');
    const allowed=['uri','endpointPath','displayName','loggedIn','platform','fixtures','expectedText'];
    const json=JSON.stringify(Object.fromEntries(allowed.map(k=>[k,values[k]])),null,2);
    assert(Buffer.byteLength(json)<=5*1024*1024,'การตั้งค่าต้องไม่เกิน 5 MB');
    const dir=path.resolve(__dirname,'../local');
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    assert(!fs.lstatSync(dir).isSymbolicLink(),'เลือกโฟลเดอร์ local ที่ไม่ใช่ลิงก์');
    const name='settings-'+Date.now()+'.json';
    fs.writeFileSync(path.join(dir,name),json,{flag:'wx',mode:0o600});
    return 'local/'+name;
  });
  await desk.exposeBinding('oaRun',async ({frame},input)=>{
    if (frame!==desk.mainFrame() || frame.url()!==DESK || busy) return {ok:false,missing:[],message:'กรุณารอการทดสอบรอบปัจจุบัน'};
    busy=true;
    try { return await open(input); }
    catch (e) {return {ok:false,missing:[],message:e.message};}
    finally {busy=false;}
  });
  desk.once('close',()=>void browser.close().catch(()=>{}));
  await desk.goto(DESK);
  return {desk,browser,closed,live:()=>active?.pages()[0]};
}
if (require.main===module) openDesk().then(app=>app.closed).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={openDesk,readFolder};
