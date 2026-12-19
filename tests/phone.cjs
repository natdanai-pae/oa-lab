'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {test}=require('node:test');
const {chromium}=require('playwright');
const {build,scopeOf}=require('../tools/build-phone.cjs');
const scope='https://example.org/liff/';

function destination(t){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'oa-lab-phone-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  return path.join(tmp,'phone');
}

test('Only an explicit HTTPS application directory and single root ID are accepted',t=>{
  assert.equal(scopeOf(scope+'qa-1/'),scope+'qa-1/*');
  for(const url of ['http://example.org/liff/','https://*.example.org/liff/','https://example.org/',
    'https://example.org/liff',scope+'*',scope+'../other/',scope+'?x=1',scope+'#frag',
    'https://access.line.me/login/','https://liff.line.me/demo/','https://example.org:8443/site/',
    'https://user@example.org/site/','https://127.0.0.1/app/'])assert.throws(()=>scopeOf(url),url);
  const out=destination(t);
  for(const root of ['','app','.app','#a,#b','#a > div','#a{}','#1','#a\n*'])
    assert.throws(()=>build({scope,out,root}),root);
  assert(!fs.existsSync(out));
});

test('Build writes a top-level CSS-only extension and refuses to replace it',t=>{
  const out=destination(t);
  build({scope,out,root:'#app'});
  assert.throws(()=>build({scope,out}),{code:'EEXIST'});
  assert.deepEqual(fs.readdirSync(out).sort(),['manifest.json','phone.css']);
  const manifest=JSON.parse(fs.readFileSync(path.join(out,'manifest.json'),'utf8'));
  assert.equal(manifest.manifest_version,3);
  assert.deepEqual(Object.keys(manifest).sort(),
    ['content_scripts','description','manifest_version','minimum_chrome_version','name','version']);
  assert.deepEqual(manifest.content_scripts,[{matches:[scope+'*'],css:['phone.css'],run_at:'document_start',all_frames:false}]);
  const css=fs.readFileSync(path.join(out,'phone.css'),'utf8');
  assert.match(css,/#app\b/);
  assert.doesNotMatch(css,/#root\b|@import|(?:url|image-set)\s*\(/i);
});

test('Offline Chrome loads the extension, scrolls and clicks inside the frame only on matching pages',async t=>{
  const out=destination(t);
  build({scope,out});
  const executablePath=process.env.OA_LAB_TEST_CHROME;
  const context=await chromium.launchPersistentContext('',{
    ...(executablePath?{executablePath}:{channel:'chrome'}),
    headless:true,offline:true,serviceWorkers:'block',ignoreDefaultArgs:['--disable-extensions'],
    args:['--enable-unsafe-extension-debugging','--host-resolver-rules=MAP * ~NOTFOUND',
      '--proxy-server=http://offline.invalid:443','--proxy-bypass-list=<-loopback>']
  });
  try{
    t.diagnostic('Chrome '+context.browser().version()+' · offline fixture');
    const session=await context.browser().newBrowserCDPSession();
    await session.send('Extensions.loadUnpacked',{path:out});
    const unexpected=[];
    const app=scope+'registration?view=menu';
    const controls=['https://example.org/liff-other/page','https://other.example.org/liff/page'];
    await context.route('**/*',route=>{
      const req=route.request();
      if(!req.isNavigationRequest()||![app,...controls].includes(req.url())){
        unexpected.push(req.resourceType());
        return route.abort();
      }
      return route.fulfill({contentType:'text/html',body:'<!doctype html><link rel="icon" href="data:,">'+
        '<main id="root"><div style="height:875px"></div><label><input type="checkbox">Select</label></main>'});
    });
    const page=await context.newPage();
    page.setDefaultTimeout(4000);
    const root=page.locator('#root');
    for(const [width,height] of [[1440,1080],[390,844]]){
      await page.setViewportSize({width,height});
      await page.goto(app);
      assert.deepEqual(await root.evaluate(el=>[el.clientWidth,el.clientHeight,document.body.offsetWidth,
        document.body.offsetHeight,el.scrollTop]),[402,681,402,874,0]);
      const box=await page.locator('body').boundingBox();
      assert(box.x>0&&box.y>0&&box.x+box.width<width&&box.y+box.height<height);
      await root.hover();
      await page.mouse.wheel(0,500);
      await page.waitForFunction(()=>document.querySelector('#root').scrollTop>0);
      const control=page.getByRole('checkbox');
      await control.click();
      assert(await control.isChecked());
      assert.equal(await page.evaluate(()=>window.scrollY),0);
    }
    for(const url of controls){
      await page.goto(url);
      assert.equal(await root.evaluate(el=>el.clientHeight),await root.evaluate(el=>el.scrollHeight));
      assert.equal(await page.evaluate(()=>getComputedStyle(document.body,'::before').content),'none');
    }
    assert.deepEqual(unexpected,[]);
  }finally{await context.close()}
});
