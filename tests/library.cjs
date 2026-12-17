'use strict';
// Run from the source tree, offline. No real projects or user profiles.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const context = await browser.newContext({offline:true, serviceWorkers:'block'});
    const errors = [], requests = [];
    context.on('request',req=>{ if(/^https?:/.test(req.url()))requests.push(req.url()); });
    const p = await context.newPage();
    p.setDefaultTimeout(5000);
    p.on('dialog',dialog=>dialog.accept());
    p.on('pageerror',e=>errors.push(e.message));
    const file = pathToFileURL(path.resolve(__dirname,'../OA-Lab.html')).href;
    const download = async trigger => {
      const [item] = await Promise.all([p.waitForEvent('download'), trigger()]);
      return fs.readFile(await item.path(),'utf8');
    };
    const upload = async (obj,id='intake') => {
      await p.setInputFiles('#'+id,{name:'cases.json',mimeType:'application/json',
        buffer:Buffer.from(typeof obj==='string'?obj:JSON.stringify(obj))});
      await p.waitForFunction(id=>document.getElementById(id).value==='',id);
    };
    const record = async (state,value) => {
      await p.locator('.writeResult').first().click();
      await p.selectOption('#verdict',state);
      await p.fill('#observed',value);
      await p.click('#recordIt');
    };
    const count = async n=>assert.equal(await p.textContent('#libCount'),String(n));
    await p.goto(file);
    assert.equal(await p.isVisible('#links'),false);
    await p.goto(file+'#links');await p.reload();
    assert(await p.isVisible('#catalog'));
    await p.fill('#liveLiff','https://liff.line.me/123-demo');
    assert.equal(await p.evaluate(()=>localStorage.length),0);
    await p.fill('#liveOa','@demo');
    await p.click('#capture');
    for(const [id,text] of Object.entries({projName:'ร้านกาแฟ',roleName:'สมาชิก',caseName:'คะแนน',want:'ปรากฏคะแนน'}))await p.fill('#'+id,text);
    await p.click('#keep');
    await p.click('#demoCases');await p.click('#demoCases');await count(3);
    await p.fill('#findCase','ร้านกาแฟ');assert.equal(await p.locator('.kitItem').count(),1);
    await p.fill('#findCase','');
    const template = JSON.parse(await download(()=>p.click('#give')));
    await record('pass','');
    assert(await p.isVisible('#resultCase'));
    await p.fill('#observed','Bearer fake-value');await p.click('#recordIt');
    assert(await p.isVisible('#resultCase'));
    await p.fill('#observed','รอบแรก');await p.click('#recordIt');
    await record('fail','=4+4, "จอแคบ"');
    await p.reload();await count(3);
    assert.match(await p.innerText('#libList'),/ถดถอย/);
    const latest = await download(()=>p.click('#toExcel'));
    assert(latest.includes('ถดถอย')&&latest.includes("'=4+4")&&latest.includes('""จอแคบ""')&&!latest.includes('https://'));
    const all = await download(()=>p.click('#historyCsv'));
    assert(all.includes('รอบแรก')&&all.trim().split('\n').length===3&&!all.includes('@demo'));
    await p.locator('.kitItem summary').first().click();
    await p.locator('.useBase').first().click();
    await record('pass','เห็นคะแนน');
    await p.reload();
    assert.match(await p.innerText('#libList'),/แก้ไขแล้ว/);
    assert.deepEqual(JSON.parse(await download(()=>p.click('#give'))),template);
    await p.evaluate(()=>{window.print=()=>{window.printRequested=true;};});
    await p.click('#printBank');assert(await p.evaluate(()=>window.printRequested));
    await p.emulateMedia({media:'print'});
    assert(await p.isVisible('#paper'));assert(!await p.isVisible('#links'));
    const report=await p.innerText('#paper');
    assert(report.includes('แก้ไขแล้ว')&&report.includes('รอบแรก')&&!report.includes('https://'));
    const pdf=await p.pdf({format:'A4'});
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
    await p.emulateMedia({media:'screen'});
    console.log('PASS manual history persists, selectable baseline, CSV formula quoting, print PDF, neutral plans');
    await p.click('#clearBank');await p.reload();await count(0);
    await upload(template);await count(3);
    assert.equal(await p.locator('#libList .pending').count(),3);
    await p.locator('.useCase').first().click();assert.equal(await p.inputValue('#liveOa'),'@demo');
    assert(await p.isVisible('#linkQR'));
    const sample=template.examples[0];
    for(const patch of [{state:'pass'},{liff:'https://liff.line.me.evil.invalid/demo'},
      {liff:'https://liff.line.me/123?x=%253Faccess_token%253Dprivate'},{menu:'password=private'}]){
      await upload({...template,examples:[{...sample,role:'new'},{...sample,...patch}]});
      await count(3);assert(await p.isVisible('#notice.bad'));
    }
    await upload('{');assert(await p.isVisible('#notice.bad'));
    const chat={mode:'offline mock only',exported:new Date().toISOString(),cases:[{project:'Cafe',account:'Test',menu:'Points',state:'pass'}]};
    const runner={mode:'Offline LIFF mock / desktop Chromium mobile profiles only',started:chat.exported,total:1,passed:1,
      results:[{project:'Cafe',user:'Test',menu:{label:'Points'},passed:true,platform:'ios'}]};
    for(const obj of [chat,runner]){
      const output=await download(()=>upload(obj,'priorFile'));
      assert(output.includes('ผ่าน')&&output.includes('Cafe')&&output.trim().split('\n').length===2);
    }
    const negative={...runner.results[0],passed:false,errors:['fault'],failedStep:2,
      liffStartup:{state:'ready'},control:{status:'detected',action:'expectSent',step:2,code:'extra_send'},
      steps:[{passed:true,action:'open'},{passed:false,action:'expectSent',failureCode:'extra_send'}]};
    for(const mode of [runner.mode,'Offline LIFF mock / desktop WebKit iOS profile only']){
      const data={...runner,mode,passed:0,total:3,results:[negative,
        {...negative,control:{...negative.control,code:'other'}},{...negative,liffStartup:{state:'failed'}}]};
      const csv=await download(()=>upload(data,'priorFile'));
      assert.equal(csv.match(/ตรวจพบตามคาด/g)?.length,1);
      assert.equal(csv.match(/ไม่ผ่าน/g)?.length,2);
    }
    await upload({...runner,passed:0},'priorFile');assert(await p.isVisible('#notice.bad'));
    for(const width of [1280,860,390,320]){
      await p.setViewportSize({width,height:900});
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow at '+width);
    }
    await p.uncheck('#remember');await count(3);await p.reload();await count(0);
    assert(!(await p.isChecked('#remember')));
    await p.click('#demoCases');await p.reload();await count(0);
    await p.check('#remember');
    await p.evaluate(()=>{Storage.prototype.setItem=()=>{throw new Error('quota');};});
    await p.click('#demoCases');await count(2);
    assert(await p.isVisible('#persistence.bad'));
    await p.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new Error('blocked');}}));
    await p.reload();assert(await p.isVisible('#persistence.bad'));
    await p.click('#demoCases');await count(2);
    assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
    console.log('PASS offline JSON reuse, atomic rejection, both legacy CSV paths, mobile widths, erase, opt-out, storage failure');
  } finally {
    await browser.close();
  }
})().catch(err=>{console.error(err);process.exitCode=1;});
