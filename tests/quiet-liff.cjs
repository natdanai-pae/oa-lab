'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const q=require('../tools/quiet-liff.cjs');

function fixture(t) {
  const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'oa-config-')));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'job.json'), pack=path.join(dir,'menus.json');
  const link='https://liff.line.me/0000-demo?page=reserve';
  const item=require('../extension/menus.js').quick('Store','Visitor','',link,'Reserve');
  const job={project:item.project,role:item.role,zone:1,pack:'menus.json',repeat:2,
    expect:{url:'https://example.org/reserve',labels:['Choose a service','Start']}};
  const save=()=>{
    fs.writeFileSync(pack, JSON.stringify({format:'oa-lab-menus/1',menus:[item]}));
    fs.writeFileSync(file, JSON.stringify(job));
  };
  save();
  return {dir,file,pack,link,item,job,save};
}
test('preflight is local and does not expose menu contents', t=>{
  const f=fixture(t);
  assert.equal(q.readJob(f.file).link,f.link);
  const cli=spawnSync(process.execPath,[require.resolve('../tools/quiet-liff.cjs'),'--config',f.file],{encoding:'utf8'});
  assert.equal(cli.status,0);
  assert.deepEqual(JSON.parse(cli.stdout),{mode:'configuration_only',zone:1,repeat:2,labels:2});
  for(const edit of [{zone:0},{zone:2},{repeat:4},{role:'Owner'},{live:true},{expect:{}},
    {expect:{url:'https://example.org/?code=a',labels:['x']}},{expect:{url:'http://example.org/',labels:['x']}}]){
    fs.writeFileSync(f.file,JSON.stringify({...f.job,...edit}));
    assert.throws(()=>q.readJob(f.file));
  }
  f.item.overrides[0]=f.link;f.save();assert.throws(()=>q.readJob(f.file));
  f.item.overrides={};f.item.menu.areas[0].action.uri='https://example.org/';f.save();assert.throws(()=>q.readJob(f.file));
  fs.unlinkSync(f.pack);fs.symlinkSync(f.file,f.pack);assert.throws(()=>q.readJob(f.file));
});
test('no profile creation or lock removal; no partial success',t=>{
  const {dir}=fixture(t);
  assert.throws(()=>q.existingProfile(dir));
  fs.mkdirSync(path.join(dir,'Default'));fs.writeFileSync(path.join(dir,'Default','Preferences'),'{}');
  q.existingProfile(dir);assert.ok(q.unlocked(dir));
  const lock=path.join(dir,'SingletonLock');
  fs.symlinkSync('missing',lock);assert.ok(!q.unlocked(dir));assert.ok(fs.lstatSync(lock).isSymbolicLink());
  const pass={state:'matched',exactRequest:true,menuReported:true,stableMs:3000};
  assert.ok(q.passed([pass,pass],2));
  assert.ok(!q.passed([pass],2));
  for(const change of [{state:'login_required'},{exactRequest:false},{stableMs:2900},{menuReported:false}])
    assert.ok(!q.passed([{...pass,...change},pass],2));
  const focus={complete:true,samples:1,activationEvents:0,frontSamples:0};
  assert.ok(q.quiet(focus));
  for(const bad of [{complete:false},{samples:0},{activationEvents:1},{frontSamples:1}])assert.ok(!q.quiet({...focus,...bad}));
});
test('destination must be visible in its own tab with no auth or overlay',()=>{
  const ok={topLevel:true,noOpener:true,matchedRoute:true,matchedLabels:2};
  assert.equal(q.classify(ok,2),'matched');
  for(const bad of [{overlay:true},{error:true},{topLevel:false},{noOpener:false},{matchedRoute:false},{matchedLabels:1}])
    assert.notEqual(q.classify({...ok,...bad},2),'matched');
  assert.equal(q.classify({...ok,login:true},2),'login_required');
  assert.equal(q.classify({...ok,permission:true},2),'permission_required');
  assert.equal(q.classify({...ok,matchedLabels:0},0),'unconfirmed');
});
// A new off-network profile, blocked DNS/proxy and browser-wide interception even for new tabs.
test('real headless browser repeats success then stops at login in a separate run',async t=>{
  const f=fixture(t),job=q.readJob(f.file);
  const {chromium}=require('playwright');
  const build=process.env.OA_TEST_CFT_BUILD;
  const stop=process.platform==='darwin'?await q.monitor():null;
  let context;
  try {
    for(const gate of [false,true]) {
      context=await chromium.launchPersistentContext('',{
        ...(build?{executablePath:q.executable(build)}:{channel:'chrome'}),
        headless:true,chromiumSandbox:true,offline:true,serviceWorkers:'block',args:require('../runner/offline.cjs').args});
      const cdp=await context.browser().newBrowserCDPSession();
      let calls=0;
      const held=new Map();
      const proxy={
        on(event,fn){cdp.on(event,p=>{held.set(p.requestId,p.request.url);fn(p)})},
        off(){},
        send(name,args){
          if(name==='Fetch.enable')return cdp.send(name,{patterns:[{urlPattern:'http*'}]});
          if(name!=='Fetch.continueRequest')return cdp.send(name,args);
          const {requestId}=args, url=held.get(requestId);
          let html;
          if(url===f.link){calls++;html='<script>location.replace("https://example.org/reserve")</script>'}
          else if(url===job.url)html='<body><h1>Choose a service</h1><b>Start</b>'+(gate?'<input type="password">':'');
          else return cdp.send('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'});
          return cdp.send('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'text/html'}],
            body:Buffer.from('<!doctype html><link rel="icon" href="data:,">'+html).toString('base64')});
        }
      };
      const rows=await q.clicks(context,job,proxy);
      assert.equal(calls,gate?1:2);assert.equal(rows.length,calls);
      assert.equal(q.passed(rows,2),!gate);
      assert.equal(rows.at(-1).state,gate?'login_required':'matched');
      assert.doesNotMatch(JSON.stringify(rows),/https:|example\.org|Visitor|service|0000-demo/);
      await context.close();context=null;
    }
  } finally {
    if(context)await context.close();
    if(stop)assert.ok(q.quiet(await stop()));
  }
});
