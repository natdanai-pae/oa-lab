'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {openDesk}=require('../connect/open.cjs');
const {runSuite}=require('../runner/run.cjs');

async function test(){
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oa-lab-desk-'));
  const dir=fs.realpathSync(temp);
  const launches=[],errors=[];
  let app;
  try {
    // The default runner produces real screenshots and reports in the isolated output folder.
    app=await openDesk({headless:true,flowOutputDir:dir,openLinkPage:url=>launches.push(url)});
    const {desk}=app;
    desk.setDefaultTimeout(15000);
    desk.on('pageerror',err=>errors.push(err.message));
    const text=selector=>desk.innerText(selector);
    const choose=async (suite,number)=>{
      await desk.selectOption('#flowSuite',suite);
      await desk.waitForFunction(n=>document.querySelector('#flowCount').textContent===n+' กรณี',number);
    };
    await desk.click('#flows summary');
    await desk.waitForSelector('#flowRun:enabled');
    assert.equal(await text('#flowCount'),'11 กรณี');
    await desk.selectOption('#flowBranch','B');
    await desk.selectOption('#flowPlatform','both');
    assert.equal(await text('#flowCount'),'8 กรณี');
    await desk.selectOption('#flowPlatform','android');
    await choose('consent',7);
    await desk.selectOption('#flowRole','guardian');
    await desk.selectOption('#flowBranch','B');
    assert(await desk.isDisabled('#flowRun'));
    await desk.selectOption('#flowRole','reviewer');
    assert.equal(await text('#flowCount'),'1 กรณี');
    for(const width of [390,1366]) {
      await desk.setViewportSize({width,height:875});
      assert(await desk.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await desk.click('#flowRun');
    await desk.waitForSelector('#flowReports:visible',{timeout:30000});
    assert.match(await text('#flowStatus'),/ครบ 1 กรณี · ผ่าน 1 · ไม่ผ่าน 0/);
    const folder=await text('#flowFolder');
    assert.match(folder,/^oa-run-consent-\d+-[a-f0-9]{8}$/);
    const saved=JSON.parse(fs.readFileSync(path.join(dir,folder,'report.json'),'utf8'));
    assert.equal(saved.results[0].platform,'android');
    assert.equal(saved.results[0].project,'consent-wrong-branch');
    assert.equal(saved.comparison,null);
    assert.deepEqual(launches,[]);
    await desk.click('#flowHtml');
    await desk.waitForSelector('#flowHtml:enabled');
    await desk.click('#flowPdf');
    await desk.waitForSelector('#flowPdf:enabled');
    assert.deepEqual(launches,['html','pdf'].map(kind=>pathToFileURL(path.join(dir,folder,'report.'+kind)).href));
    await assert.rejects(desk.evaluate(()=>window.oaViewReport('../../private')));
    await assert.rejects(desk.evaluate(()=>window.oaFlowCases('../runner/sample')));
    const runExample=async (count)=>{
      await desk.click('#flowRun');
      await desk.waitForSelector('#flowReports:visible',{timeout:60000});
      assert.equal(await text('#flowScore'),'ผ่าน '+count+'/'+count);
      const run=path.join(dir,await text('#flowFolder'));
      assert(fs.existsSync(path.join(run,'review.html')));
      assert(fs.existsSync(path.join(run,'report.pdf')));
    };
    await desk.selectOption('#flowSuite','duplicate');
    await desk.waitForFunction(()=>document.querySelector('#flowCount').textContent==='1 กรณี' &&
      !document.querySelector('#flowOptions').disabled && document.querySelector('#flowReports').hidden);
    await desk.click('#flowRun');
    await desk.waitForSelector('#flowReports:visible',{timeout:30000});
    assert.equal(await text('#flowScore'),'ตรวจพบตามคาด 1/1');
    assert.match(await text('#flowStatus'),/ต้องตรวจแก้ 0/);
    assert.equal(await desk.locator('#flowLevels').getAttribute('data-fail'),null);
    await choose('tracking',1);
    await runExample(1);
    await desk.selectOption('#flowRole','recipient');
    assert.equal(await text('#flowCount'),'1 กรณี');
    await choose('dialogue',4);
    await runExample(4);
    await desk.selectOption('#flowBranch','B');
    assert.equal(await text('#flowCount'),'1 กรณี');
    await choose('notifications',2);
    assert(!await desk.isVisible('#flowReports'));
    const valid={suite:'notifications',role:'employee',branch:'A',platform:'ios'};
    for (const blocked of [{suite:'../sample'},{branch:'C'},{role:'guardian'},{platform:'unsafe'},{output:'../ignored'}]) {
      const result=await desk.evaluate(row=>window.oaRunFlow(row),{...valid,...blocked});
      assert(result.error && !result.folder);
    }
    assert.equal(fs.readdirSync(dir).length,4);
    assert.deepEqual(errors,[]);
    await app.browser.close();

    // Deliberate failure, no live calls. A runner timeout must release the desk.
    let aborted=false;
    app=await openDesk({headless:true,flowOutputDir:dir,flowTimeoutMs:12000,
      flowRunner:(manifest,source,output,options)=>{
        assert.equal(options.baseline,null);
        assert.equal(manifest.projects.length,1);
        manifest.projects[0].steps=[{action:'expectLoggedIn',value:false}];
        return runSuite(manifest,source,output,options);
      }});
    const failure=await app.desk.evaluate(input=>window.oaRunFlow(input),valid);
    assert.equal(failure.failed,1);
    assert.equal(failure.passed,0);
    assert.notEqual(failure.folder,folder);
    await app.browser.close();
    app=await openDesk({headless:true,flowOutputDir:dir,flowTimeoutMs:80,
      flowRunner:(_m,_s,_o,{signal})=>new Promise((_resolve,reject)=>{
        signal.addEventListener('abort',()=>{aborted=true;reject(Error('aborted'));},{once:true});
      })});
    const stopped=await app.desk.evaluate(input=>window.oaRunFlow(input),valid);
    assert(aborted && !stopped.folder);
    assert.match(stopped.error,/หมดเวลา/);
    assert.match((await app.desk.evaluate(input=>window.oaRunFlow(input),valid)).error,/หมดเวลา/);
    console.log('PASS · QA desk selection, role/branch filters, mobile profiles, offline Android consent, tracking and dialogue reports, explicit HTML/PDF only, denial, failure and timeout');
  } finally {
    await app?.browser.close();
    fs.rmSync(temp,{recursive:true,force:true});
  }
}
test().catch(error=>{console.error(error);process.exitCode=1;});
