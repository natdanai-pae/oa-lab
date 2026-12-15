'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const assert=require('node:assert/strict');
const {openDesk,projectStore}=require('../connect/open.cjs');
const {readSuite}=require('../connect/replay.cjs');
const html=`<!doctype html><meta charset="utf-8">
  <button id="tap">ทดสอบ</button><output>พร้อม</output>
  <script>
    liff.init({liffId:'test-project'})
    document.querySelector('button').onclick=()=>document.querySelector('output').textContent='สำเร็จ'
  </script>`;
(async()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'oa-projects-'));
  const web=path.join(tmp,'web'),local=path.join(tmp,'local');
  const store=projectStore(local), issues=[];
  let app, desk;
  async function restart() {
    if (app) await app.browser.close();
    app=await openDesk({headless:true,projectDir:local});
    desk=app.desk;
    desk.on('pageerror',e=>issues.push(e.message));
    desk.setDefaultTimeout(10000);
    await desk.click('#projects summary');
  }
  async function launch(id) {
    await desk.click(id);
    await desk.waitForSelector('#run:enabled');
  }
  try {
    fs.mkdirSync(web);
    fs.writeFileSync(path.join(web,'index.html'),html);
    await restart();
    await desk.setInputFiles('#files',web);
    await desk.fill('#uri','https://liff.line.me/test-project');
    await desk.fill('#expectedText','พร้อม');
    await desk.fill('#projectName','กาแฟ-qa');
    await launch('#run');
    assert(!fs.existsSync(local));
    assert.equal(await app.live().evaluate(()=>typeof window.oaLoadProject),'undefined');
    await desk.check('#autosave');
    await launch('#run');
    const [first]=store.list();
    assert.equal(first.name,'กาแฟ-qa');
    const data=store.load(first.version);
    assert.deepEqual(Object.keys(data).sort(),['displayName','endpointPath','expectedText','fixtures','iosDevice','liffInset','loggedIn','platform','steps','uri','viewportMode']);
    assert.equal(data.viewportMode,'liff');
    assert.equal(data.liffInset,106);
    assert.equal(data.iosDevice,'iPhone 16 Pro Max');
    assert(!JSON.stringify(data).includes(tmp));
    assert(!JSON.stringify(data).includes('<script>'));
    await restart();
    await desk.waitForSelector('#projectList option[value]:not([value=""])',{state:'attached'});
    await desk.click('#loadProject');
    await desk.waitForSelector('#run:enabled');
    assert.equal(await desk.inputValue('#uri'),data.uri);
    assert.equal(await desk.inputValue('#platform'),data.iosDevice);
    assert.equal(await desk.inputValue('#viewportMode'),data.viewportMode);
    assert.equal(await desk.inputValue('#files'),'');
    assert(!await desk.isChecked('#autosave'));
    await desk.setInputFiles('#files',web);
    await desk.check('#autosave');
    await launch('#record');
    await app.live().tap('#tap');
    await desk.waitForSelector('#steps li');
    await desk.click('#stop');
    await desk.waitForSelector('#replay:enabled');
    await desk.fill('#expectedText','สำเร็จ');
    await launch('#replay');
    const [latest]=store.list();
    assert.notEqual(latest.version,first.version);
    assert.equal(store.list().length,1);
    assert.equal(store.load(latest.version).steps[0].selector,'#tap');
    const {manifest}=readSuite(web,[path.join(local,latest.version)]);
    assert.equal(manifest.projects[0].steps[1].value,'สำเร็จ');
    const previous=app.live();
    await desk.click('#loadProject');
    await desk.waitForSelector('#run:enabled');
    assert(previous.isClosed());
    assert(await desk.isHidden('#screenshot'));
    assert(!await desk.isChecked('#autosave'));
    assert.throws(()=>store.save(first.name,first.version,data),/รุ่นใหม่/);
    assert.throws(()=>store.save(first.name,'',data),/รุ่นใหม่/);
    assert.throws(()=>store.save('../bad','',data));
    assert.throws(()=>store.load('../bad'));
    assert.throws(()=>store.save('sensitive','',{...data,fixtures:[{path:'/api',json:{accessToken:'dummy'}}]}));
    assert.throws(()=>store.save('query','',{...data,uri:data.uri+'?test=abc'}));
    assert.equal(fs.readdirSync(local).length,2);
    const linkedDir=path.join(tmp,'linked');
    fs.symlinkSync(local,linkedDir,'dir');
    assert.throws(()=>projectStore(linkedDir).save('linked','',data));
    const alias=latest.version.replace(first.name,'linked');
    fs.symlinkSync(path.join(local,latest.version),path.join(local,alias));
    assert.throws(()=>store.load(alias));
    assert.equal(store.list().length,1);
    const demo=projectStore(path.join(tmp,'examples'));
    for (const route of ['booking','card']) {
      const uri='https://liff.line.me/0000000000-demoA/'+route+'?branch=A';
      const saved=demo.save(route,'',{...data,uri});
      assert.equal(demo.load(saved.version).uri,uri);
      assert.throws(()=>demo.save('unknown','',{...data,uri:uri+'&code=dummy'}));
      assert.throws(()=>demo.save('fragment','',{...data,uri:uri+'#dummy'}));
    }
    assert.deepEqual(issues,[]);
    console.log('PASS · opt-in, restart, project replay, JSON preset, stale/collision, sensitive data, demo branch URLs and symlink checks');
  } finally {
    if (app) await app.browser.close();
    fs.rmSync(tmp,{recursive:true,force:true});
  }
})().catch(err=>{console.error(err);process.exitCode=1;});
