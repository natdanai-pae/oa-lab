'use strict';
// Run on a development machine with Node >=22, npm ci and Chrome.
// This test intercepts all external navigation. It never invokes OpenBot or LINE.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {pathToFileURL}=require('node:url');
const {spawnSync}=require('node:child_process');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const skill=path.join(root,'skills/oa-lab');
const dir=process.argv[2] ? path.resolve(process.argv[2]) : fs.mkdtempSync(path.join(os.tmpdir(),'oa-check-'));
if (process.argv[2]) fs.mkdirSync(dir);
function run(folder,values,ok=true) {
  const input=values===undefined ? '' : JSON.stringify(values);
  const r=spawnSync(process.execPath,[path.join(skill,'scripts/prepare.cjs'),input?'--stdin':'--demo',folder],
    {cwd:dir,input,encoding:'utf8',timeout:10000});
  if (!ok) {
    assert.equal(r.status,1);
    assert(!r.stderr.includes('never-print-this'));
    return;
  }
  assert.equal(r.status,0,r.stderr);
  const result=JSON.parse(r.stdout);
  assert.equal(result.opened,false);
  assert.deepEqual(fs.readdirSync(path.join(dir,folder)).sort(),result.files.sort());
  return result;
}
async function check() {
  const bundled=fs.readFileSync(path.join(skill,'assets/OA-Links.html'),'utf8');
  const runtime=fs.readFileSync(path.join(skill,'scripts/runtime.cjs'),'utf8');
  const qr=bundled.split('<script>')[2].split('</script>')[0].trim();
  assert(runtime.includes(qr.replace('globalThis.drawLinkQr = function','module.exports.drawLinkQr = function')));
  const parser=bundled.slice(bundled.indexOf('  function parse(kind, input) {'),bundled.indexOf("  const qr=byId('linkQR');"));
  assert(parser && runtime.includes(parser.trim()));
  const liff='https://liff.line.me/1656508316-k7jNojXm';
  const profile='https://line.me/R/ti/p/%40linedevelopers';
  const example={oa:'@linedevelopers',liff};
  const demo=run('demo');
  assert.equal(demo.files.length,3);
  run('demo',example,false);
  run('custom',example);
  for(const file of demo.files) assert.deepEqual(fs.readFileSync(path.join(dir,'custom',file)),fs.readFileSync(path.join(dir,'demo',file)));
  assert.equal(run('oa',{oa:example.oa}).files.length,2);
  const suffix='/ทดสอบ?item=1&item=2&branch=A%2FB#test';
  assert.equal(run('liff',{liff:liff+suffix}).files.length,2);
  const long=run('long',{liff:liff+'?note='+'a'.repeat(530)});
  assert.deepEqual(long.skippedQr,['liff']);
  assert.deepEqual(long.files,['OA-Links.html']);
  for (const invalid of [
    {}, {liff:42}, {oa:'@example',extra:'fail'}, {oa:'javascript:alert(1)'},
    {oa:'https://lin.ee.external.invalid/example'}, {oa:'@demo',liff:'https://example.invalid'},
    {liff:liff+'?access_token=never-print-this'}, {liff:liff+'#id_token=never-print-this'},
    {liff:liff+'?next=%253Fclient_secret%253Dnever-print-this'}, {liff:liff+'?code=never-print-this'},
    {liff:'https://user@liff.line.me/123-abc'}, {liff:liff+'?value=%0D%0A'}
  ]) {
    run('invalid',invalid,false);
    assert(!fs.existsSync(path.join(dir,'invalid')));
  }
  run('../escape',example,false);
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const ctx=await browser.newContext({serviceWorkers:'block'});
    const requests=[],errors=[];
    await ctx.route(/^https?:/,route=>{requests.push(route.request().url());return route.fulfill({body:'intercepted',contentType:'text/html'});});
    const p=await ctx.newPage();
    p.setDefaultTimeout(5000);
    p.on('pageerror',err=>errors.push(err.message));
    await p.goto(pathToFileURL(path.join(skill,'assets/OA-Links.html')).href);
    for(const id of ['goOa','goLiff']) assert.equal(await p.getAttribute('#'+id,'href'),null);
    await p.fill('#liveOa',example.oa);
    await p.fill('#liveLiff',example.liff);
    const urls=()=>p.evaluate(()=>['goOa','goLiff'].map(id=>document.getElementById(id).getAttribute('href')));
    assert.deepEqual(await urls(),[profile,liff]);
    for(const [folder,expected] of [['oa',[profile,null]],['liff',[null,new URL(liff+suffix).href]],['custom',[profile,liff]]]) {
      await p.goto(pathToFileURL(path.join(dir,folder,'OA-Links.html')).href);
      assert(await p.isVisible('#links') && await p.isVisible('#linkQR'));
      assert.deepEqual(await urls(),expected);
    }
    assert.deepEqual(requests,[]);
    for(const id of ['goOa','goLiff','narrow']) {
      const [tab]=await Promise.all([ctx.waitForEvent('page',{timeout:6500}),p.click('#'+id)]);
      await tab.waitForLoadState('domcontentloaded');
      assert.equal(tab.url(),id==='goOa'?profile:liff);
      await tab.close();
    }
    assert.deepEqual(requests,[profile,liff,liff]);
    assert.deepEqual(errors,[]);
    console.log('PASS · same destinations as manual entry · PNG and HTML produced · OA, LIFF, pair, long URL · 12 invalid inputs rejected · no overwrite · 3 intercepted clicks · no network before click');
  } finally { await browser.close(); }
}
check().then(()=>{if(!process.argv[2]) fs.rmSync(dir,{recursive:true});}).catch(e=>{console.error(e);process.exitCode=1;});
