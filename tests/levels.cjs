'use strict';
// Synthetic observations only. No live LINE account or service is involved.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {pathToFileURL}=require('node:url');
const {spawnSync}=require('node:child_process');
const {chromium}=require('playwright');
const {runSuite}=require('../runner/run.cjs');
const levels=require('../runner/levels.cjs');
const render=require('../runner/report.cjs');
const source=path.resolve(__dirname,'../runner');
const base=process.argv[2]?path.resolve(process.argv[2]):fs.mkdtempSync(path.join(os.tmpdir(),'oa-levels-'));
if(process.argv[2])fs.mkdirSync(base);
const out=file=>path.join(base,file);
const read=file=>fs.readFileSync(out(file),'utf8');
const json=file=>JSON.parse(read(file));
const run=(code,...args)=>{
  const r=spawnSync(process.execPath,[path.join(source,'device.cjs'),...args],{cwd:base,timeout:45000,encoding:'utf8'});
  assert.equal(r.status,code,r.stdout+' '+r.stderr);
};
async function test(){
  const sample=require('../runner/sample.json');
  const report=await runSuite({projects:[sample.projects[0]],users:[{id:'qa',displayName:'SecretTestName'}],platforms:['ios']},
    source,out('run'),{baseline:null});
  assert.equal(report.passed,1);
  assert.deepEqual(Object.values(report.levels).map(r=>r.verified),[1,0,0,0]);
  const raw=read('run/report.json');
  run(0,'levels','run','blank.json');
  const blank=json('blank.json');
  const started='2025-01-01T00:00:00.000Z';
  const row=blank.cases[0];
  for(const k of levels.keys)assert.equal(row[k].status,'pending');
  for(const changes of [{status:'verified'},{status:'bad'},{checkedAt:started},{extra:1},
    {status:'verified',checkedAt:started,reference:'https://x.invalid'}, {status:'verified',reference:'QA-1',checkedAt:'2999-01-01T01:00:00Z'}]){
    const bad=structuredClone(blank);
    Object.assign(bad.cases[0].read,changes);
    fs.writeFileSync(out('bad.json'),JSON.stringify(bad));
    run(2,'record','run','bad.json','rejected');
    assert(!fs.existsSync(out('rejected')));
  }
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const ctx=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1024,height:900}});
    const page=await ctx.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('external request');});
    await page.goto(pathToFileURL(out('run/report.html')).href);
    assert.equal(await page.locator('.dashboard tbody tr').count(),4);
    await page.click('a[href="review.html"]');
    const field=k=>page.locator('[data-key="'+k+'"]');
    assert(await field('read').locator('input').isDisabled());
    for(const k of ['qaApi','pressed','accepted','device']){
      await field(k).locator('select').selectOption(k==='device'?'failed':'verified');
      await field(k).locator('input').fill('QA-700');
    }
    if(process.argv[2])await page.screenshot({path:out('editor.png'),fullPage:true});
    const [download]=await Promise.all([page.waitForEvent('download',{timeout:5000}),page.click('button')]);
    await download.saveAs(out('edited.json'));
    const edited=json('edited.json');
    assert.equal(edited.reportSha256,blank.reportSha256);
    assert(!read('edited.json').includes('SecretTestName'));
    assert(!read('run/review.html').includes('SecretTestName'));
    run(0,'record','run','edited.json','new');
    const copy=json('new/report.json');
    assert.equal(copy.results[0].acceptance,'pending');
    assert.equal(copy.passed,1);
    assert.equal(copy.levels.device.failed,1);
    assert.equal(copy.levels.qaApi.verified,1);
    assert.equal(copy.levels.line.pending,1);
    assert(!render.shareable(copy).includes('QA-700'));
    assert(read('new/report.csv').includes('QA-700'));
    assert.equal(read('run/report.json'),raw);
    const item=copy.results[0];
    for(const k of ['visible','read','unique'])item.observations[k]=structuredClone(item.observations.accepted);
    assert.equal(levels.status(item).line,'verified');
    item.observations.unique.status='failed';
    assert.equal(levels.status(item).line,'failed');
    run(2,'record','new','edited.json','wrong');
    for(const file of ['new/report.html','new/review.html']){
      await page.goto(pathToFileURL(out(file)).href);
      for(const width of [320,440,1100]){
        await page.setViewportSize({width,height:880});
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),file+' '+width);
        if(process.argv[2] && width!==320)await page.screenshot({path:out(path.basename(file,'.html')+width+'.png')});
      }
    }
    assert.deepEqual(errors,[]);
    console.log('PASS · dashboard, LINE stage independence, local form, failed mobile, API evidence, privacy and SHA binding');
  }finally{await browser.close();}
}
test().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  if(!process.argv[2])fs.rmSync(base,{recursive:true,force:true});
});
