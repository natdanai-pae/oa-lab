'use strict';
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {chromium}=require('playwright');
const M=require('../extension/menus.js');
const {build}=require('../tools/build-chrome.cjs');
const demo='https://liff.line.me/0000-demo/branch?page=register#details';
const make=()=>M.quick('Example','Guest','@demo',demo,'เปิด LIFF');
test('Manifest asks only for the side panel and local storage',()=>{
  const manifest=require('../extension/manifest.json');
  assert.deepEqual(manifest.permissions.sort(),['sidePanel','storage']);
  for(const field of ['host_permissions','content_scripts','externally_connectable'])assert(!manifest[field]);
});
test('LIFF target preserves path, query and fragment. Reject non-LIFF shortcuts and sensitive URLs',()=>{
  assert.equal(M.target(demo,true).href,demo);
  for(const u of ['http://liff.line.me/id','https://liff.line.me','https://liff.line.me/../id','https://liff.line.me.attacker.org/id',
    'https://liff.line.me@other.com/abc','https://other.com/a','javascript:alert(1)','https://localhost/abcd',
    demo+'?code=value',demo+'?redirect=%253Faccess_token%253DFOO',demo+'?patientId=5',demo+'?phone=5',
    demo+'?signature=value','https://liff.line.me/a?msg=%0d%0a'])assert.throws(()=>M.target(u,true),u);
  assert.equal(M.target('https://example.org/app').liff,false);
  assert.throws(()=>M.account('@id?next=x'));
});
test('Strip postback content and unknown fields, disable bad destinations, preserve import restrictions',()=>{
  const row=make(),a=row.menu.areas[0];
  row.password='REMOVE';
  a.action={type:'postback',label:'ส่ง',data:'REMOVE',displayText:'REMOVE'};
  assert(!JSON.stringify(M.record(row)).includes('REMOVE'));
  a.action={type:'uri',uri:'https://example.org/p?otp=REMOVE'};
  const result=M.record(row);
  assert(result.menu.areas[0].action.blocked);
  assert(!JSON.stringify(result).includes('REMOVE'));
  assert.throws(()=>M.record({...row,image:'https://example.org/track.png'}));
  assert.throws(()=>M.record({...row,overrides:{1:demo}}));
  assert.throws(()=>M.record({...row,overrides:{0:'https://other.com/'}}));
  assert.throws(()=>M.bundle({format:'oa-lab-menus/1',menus:[row,row]}));
  row.menu.areas.push(structuredClone(a));
  assert.throws(()=>M.record(row));
  row.menu.areas.pop();a.bounds.x=2;
  assert.throws(()=>M.record(row));
});
test('Portable page, shortcuts, image editor, menu pack, persistence, reset and trusted destination clicks',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'oa-lab-panel-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const out=path.join(dir,'plain'), seeded=path.join(dir,'seeded'), pack=path.join(dir,'set.json');
  const row=make();row.project='</script><script>globalThis.tampered=true</script>';
  fs.writeFileSync(pack,JSON.stringify({format:'oa-lab-menus/1',menus:[row]}));
  build({out});build({out:seeded,pack});assert.throws(()=>build({out}));
  const browser=await chromium.launch({channel:'chrome',args:['--host-resolver-rules=MAP * ~NOTFOUND',
    '--proxy-server=http://offline.invalid:443','--proxy-bypass-list=<-loopback>']});
  t.after(()=>browser.close());
  const c=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width:360,height:760}});
  const errors=[],requests=[];
  c.on('weberror',()=>errors.push('error'));
  // A native modified click may issue the first GET before the page route attaches.
  const session=await browser.newBrowserCDPSession();
  session.on('Fetch.requestPaused',async ({requestId,request})=>{
    requests.push(request.url);
    await session.send('Fetch.fulfillRequest',{requestId,responseCode:200,
      responseHeaders:[{name:'Content-Type',value:'text/html'},{name:'Cache-Control',value:'no-store'}],
      body:Buffer.from('<link rel="icon" href="data:,"><h1>Offline OK</h1>').toString('base64')});
  });
  await session.send('Fetch.enable',{patterns:[{urlPattern:'http*',requestStage:'Request'}]});
  const page=await c.newPage();
  page.setDefaultTimeout(3500);
  const go=folder=>page.goto(pathToFileURL(path.join(folder,'OA-Lab-Chrome.html')).href);
  const $=s=>page.locator(s);
  const rendered=()=>$('body[data-ready=true]').waitFor();
  async function launch(){
    const [popup]=await Promise.all([c.waitForEvent('page',{timeout:4000}),$('#map .zone').first().click()]);
    await popup.getByText('Offline OK').waitFor({timeout:4000});
    assert.equal(popup.url(),demo);assert(await popup.evaluate(()=>opener===null));
    await popup.close();
    assert.equal(await $('#status').getAttribute('data-state'),'open');
  }
  await go(seeded);await rendered();assert.equal(await $('#project').inputValue(),row.project);
  assert.equal(await page.evaluate(()=>globalThis.tampered),undefined);
  assert(await $('#backgroundMode').isHidden());
  assert(await $('#shortcutHint').isVisible());
  for(const s of ['#map a.zone','#actions a']){
    const anchor=$(s);
    assert.equal(await anchor.getAttribute('href'),demo);
    assert.equal(await anchor.getAttribute('rel'),'noopener noreferrer');
    assert.equal(await anchor.getAttribute('target'),'_blank');
  }
  const [secondary]=await Promise.all([c.waitForEvent('page',{timeout:4000}),
    $('#map a.zone').click({modifiers:['ControlOrMeta']})]);
  await secondary.getByText('Offline OK').waitFor({timeout:4000});
  assert.equal(secondary.url(),demo);
  assert(await secondary.evaluate(()=>opener===null));
  assert.equal(await $('#status').getAttribute('data-state'),'requested');
  await secondary.close();
  await go(out);await rendered();
  await $('#start').click();await $('#title').fill('Shortcuts');await $('#oa').fill('@demo');
  await $('#uri').fill('https://example.org');await $('#save').click();
  await $('#error').waitFor();assert.equal(requests.length,1);
  await $('#uri').fill(demo);await $('#save').click();
  await launch();
  const image=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=300;canvas.height=90;
    return canvas.toDataURL().split(',')[1];
  });
  const png={name:'menu.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')};
  const json={name:'menu.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(make().menu))};
  for(const order of [['image','json'],['json','image'],['image']]){
    await $('#add').click();await $('#title').fill(order.join('+'));await $('#importMenu').click();
    for(const field of order){
      await $('#'+field).setInputFiles(field==='image'?png:json);
      await $(field==='image'?'#preview img':'#preview span').waitFor();
    }
    if(order.length===1){
      const r=await $('#preview').boundingBox();
      await page.mouse.move(r.x+3,r.y+3);await page.mouse.down();
      await page.mouse.move(r.x+r.width-3,r.y+r.height-3,{steps:6});await page.mouse.up();
      await $('#zoneLink').fill(demo);await $('#saveZone').click();
    }
    await $('#save').click();await $('#setup').waitFor({state:'hidden'});
    assert.equal(await $('#map img').count(),1);
    await launch();
  }
  await $('#project').selectOption('Shortcuts');
  await page.reload();await rendered();assert.equal(await $('#project').inputValue(),'Shortcuts');
  await $('#library summary').click();await $('#bundle').setInputFiles(pack);
  await $('#acceptBundle').click();assert.equal(await $('#project option').count(),5);
  assert.equal(await page.evaluate(()=>globalThis.tampered),undefined);
  await $('#mapping summary').click();await $('#override').fill(demo);await $('#setOverride').click();
  await $('#map .marked').waitFor();await page.reload();await rendered();await $('#map .marked').waitFor();
  await $('#mapping summary').click();await $('#clearOverride').click();await $('#map .marked').waitFor({state:'detached'});
  for(const width of [320,360,402,1200]){
    await page.setViewportSize({width,height:760});
    assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),'horizontal overflow at '+width);
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,Array(5).fill(demo.split('#')[0]));
});
for(const background of [false,true])test('Offline extension checks tab focus and URL with background='+background,()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'oa-lab-clicks-'));
  try{
    const pack=path.join(dir,'pack.json'),out=path.join(dir,'report');
    const row=make();
    row.menu.size={width:1500,height:150};
    for(const [i,action] of [
      {type:'postback',data:'do-not-export'},
      {type:'uri',uri:'https://example.org/erp'},
      {type:'uri',uri:'javascript:doNotOpen()'},
      {type:'message',text:'not-a-live-LIFF'}
    ].entries())row.menu.areas.push({bounds:{x:(i+1)*300,y:0,width:300,height:90},action});
    row.overrides={4:demo};
    fs.writeFileSync(pack,JSON.stringify({format:'oa-lab-menus/1',menus:[row]}));
    const result=require('node:child_process').spawnSync(process.execPath,[
      path.resolve(__dirname,'../tools/test-chrome.cjs'),'--pack',pack,'--out',out,...(background?['--background']:[])
    ],{encoding:'utf8',timeout:60000});
    assert.equal(result.status,0,result.stdout);
    const bytes=fs.readFileSync(path.join(out,'report.json'),'utf8');
    assert.doesNotMatch(bytes+result.stdout,/Example|Guest|do-not-export|register|https:|@demo/);
    const report=JSON.parse(bytes);
    assert.equal(report.passed,5);
    assert.deepEqual(report.counts,{liff:2,web:1,simulated:1,blocked:1});
    assert.deepEqual(report.liffSources,{menu:1,testBinding:1});
    const cases=report.menus[0].cases;
    assert.equal(cases[0].source,'menu');
    assert.equal(cases[4].source,'test-binding');
    assert.equal(report.background,background);
    assert.equal(cases[2].confirmed,true);
    for(const i of [0,2,4]){
      assert.equal(cases[i].priorTabActive,background && i!==2);
      assert.equal(cases[i].newTabActive,!background || i===2);
    }
    for(const i of [0,2,4])assert.deepEqual(cases[i].checks,{urlMatched:true,contentReady:true,
      topLevel:true,noOpener:true,offline:true,stillOffline:true});
    assert.equal(report.liveLiffTested,false);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
