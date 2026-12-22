'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {setTimeout:delay}=require('node:timers/promises');
const {openDesk}=require('../connect/open.cjs');
const background=require('../runner/background.cjs');

async function test(){
  const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'oa-bg-desk-')));
  const launches=[],errors=[];
  let app;
  async function open(){
    app=await openDesk({headless:true,flowOutputDir:dir,openLinkPage:url=>launches.push(url)});
    const {desk}=app;
    desk.setDefaultTimeout(30000);
    desk.on('pageerror',err=>errors.push(err.message));
    await desk.click('#flows summary');
    await desk.waitForSelector('#flowBackground:enabled');
    return desk;
  }
  async function launch(page,suite,previous=''){
    await page.selectOption('#flowSuite',suite);
    await page.waitForFunction(()=>document.querySelector('#flowCount').textContent==='1 กรณี' &&
      !document.querySelector('#flowOptions').disabled);
    await page.click('#flowBackground');
    await page.waitForFunction(id=>{
      const current=document.querySelector('#jobPicker').value;
      return current && current!==id;
    },previous);
    return page.inputValue('#jobPicker');
  }
  try{
    let desk=await open();
    const valid={suite:'tracking',platform:'ios',role:'',branch:''};
    for(const bad of [{output:'tmp'},{file:'example.json'},{role:'guardian'},{suite:'../tracking'},
      {suite:'sample'},{branch:'B'},{platform:'test'},{branch:'C'},{timeoutMs:1},{engine:'chrome'}]){
      const result=await desk.evaluate(request=>window.oaStartBackground(request),{...valid,...bad});
      assert(result.error && !result.id);
    }
    assert.deepEqual(await desk.evaluate(()=>window.oaBackgroundJobs()),[]);
    assert.deepEqual(fs.readdirSync(dir),[]);
    await assert.rejects(desk.evaluate(()=>window.oaCancelBackground('../secret')));
    await assert.rejects(desk.evaluate(()=>window.oaViewBackgroundReport('../secret','html')));
    const id=await launch(desk,'tracking');
    await desk.waitForSelector('#jobCancel:visible');
    await assert.rejects(desk.evaluate(job=>window.oaViewBackgroundReport(job,'html'),id));
    await desk.close();
    await app.closed;
    assert(['queued','running'].includes(background.read(dir,id).state));
    desk=await open();
    await desk.waitForFunction(id=>document.querySelector('#jobPicker').value===id,id);
    await desk.waitForSelector('#jobStatus[data-state=passed]');
    assert.equal(await desk.innerText('#jobCounts'),'ผ่าน 1');
    assert.deepEqual(launches,[]);
    for(const kind of ['json','../private',null])
      await assert.rejects(desk.evaluate(({id,kind})=>window.oaViewBackgroundReport(id,kind),{id,kind}));
    await desk.click('#jobHtml');
    await desk.waitForSelector('#jobHtml:enabled');
    await desk.click('#jobPdf');
    await desk.waitForSelector('#jobPdf:enabled');
    assert.deepEqual(launches,['html','pdf'].map(kind=>pathToFileURL(background.reportPath(dir,id,kind)).href));
    const again=await launch(desk,'tracking',id);
    for(const width of [320,390,1366]){
      await desk.setViewportSize({width,height:875});
      assert(await desk.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await desk.click('#jobCancel');
    await desk.waitForSelector('#jobStatus[data-state=cancelled]');
    assert.equal(background.read(dir,again).state,'cancelled');
    assert(await desk.isHidden('#jobReports'));
    await desk.selectOption('#jobPicker',id);
    await desk.waitForSelector('#jobReports:visible');
    assert.equal(background.read(dir,id).state,'passed');
    await desk.selectOption('#flowPlatform','android');
    const duplicate=await launch(desk,'duplicate',id);
    await desk.waitForSelector('#jobStatus[data-state=passed]');
    assert.equal(background.read(dir,duplicate).platform,'android');
    assert.equal(await desk.innerText('#jobCounts'),'ตรวจพบตามคาด 1');
    assert.equal(launches.length,2);
    assert.deepEqual(errors,[]);
    console.log('PASS · desk background jobs survive desk closure, explicit reports, cancellation, controls, mobile layout and input restrictions');
  } finally {
    await app?.browser.close();
    const active=()=>background.list(dir).filter(job=>['queued','running','reporting','cancelling'].includes(job.state));
    for(const job of active())background.cancel(dir,job.id);
    for(let i=0;i<50 && active().length;i++)await delay(100);
    if(!active().length)fs.rmSync(dir,{recursive:true,force:true});
    else console.error('Retained an active test directory',dir);
  }
}
test().catch(e=>{console.error(e);process.exitCode=1;});
