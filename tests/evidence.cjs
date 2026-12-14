// All evidence in this test is synthetic, including the typed mobile observation.
'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const path=require('node:path');
const os=require('node:os');
const {chromium}=require('playwright');
const render=require('../runner/report.cjs');
const {MODE,compare,readBaseline}=require('../runner/compare.cjs');

async function check(dir) {
  const started='2026-01-01T02:30:00.000Z';
  const secret='PRIVATE-RAW';
  const actors=[{id:'staff',role:'staff',branch:'B'},{id:'parent',role:'guest',branch:'A'}];
  const base={project:secret,user:'alice',role:'patient',branch:'A',actors,platform:'ios',passed:true,
    profile:{displayName:'<script>'+secret+'</script>'},menu:{label:'@demo'},device:'iPhone',
    events:[],steps:[{action:'open',at:started,actor:'alice',role:'patient',branch:'A',passed:true},
      {action:'switchUser',at:started,actor:'staff',role:'staff',branch:'B',passed:true}],errors:[]};
  const report=results=>({mode:MODE,started,total:results.length,passed:results.filter(r=>r.passed).length,results});
  const baseline=path.join(dir,'previous.json');
  function previous(row) {
    fs.writeFileSync(baseline,JSON.stringify(report([row])));
    return readBaseline(baseline);
  }
  const before=previous(base);
  const reordered={...base,actors:actors.slice().reverse()};
  assert.equal(compare(before,[reordered]).unchanged,1);
  for (const patch of [{branch:'B'},{role:'other'},{actors:actors.slice(0,1)},
    {actors:[actors[0],{...actors[1],branch:'C'}]}]) {
    const comparison=compare(before,[{...base,...patch}]);
    assert.equal(comparison.unchanged,0);
    assert.equal(comparison.new,1);
    assert.equal(comparison.missing,1);
    assert.equal(comparison.changes[1].role,'patient');
  }
  const legacy={...base,branch:undefined,role:undefined,actors:undefined};
  assert.equal(compare(previous(legacy),[{...legacy,actors:[]}]).unchanged,1);
  assert.throws(()=>previous({...base,role:[]}));
  assert.throws(()=>previous({...base,actors:[actors[0],actors[0]]}));
  const verification={device:'verified',reference:'=PRIVATE-RAW()',checkedAt:started};
  const failed={...base,passed:false,failedStep:3,errors:[secret],
    steps:[...base.steps,{action:'expectSentCount',actor:'staff',at:started,passed:false,
      role:'staff',branch:'B',expected:'1 ครั้ง',actual:'<img src=x>'+secret}],
    verification:{...verification,device:'failed'}};
  const version=report([failed,{...base,branch:'B',verification},
    {...base,role:'+PRIVATE-RAW',verification:{device:'verified'}},
    {...base,role:'reviewer',verification:{...verification,checkedAt:'bad-time'}}]);
  version.comparison=compare(before,version.results);
  assert.equal(version.comparison.regression,1);
  const html=render(version);
  assert.doesNotMatch(html,/<script>|<img src=x>/);
  assert.match(html,/&lt;img src=x&gt;/);
  assert.match(html,/สลับผู้ใช้/);
  assert.match(html,/ผลที่คาด/);
  assert.match(html,/1 ครั้ง/);
  assert.match(html,/ตรวจจำนวนข้อความ/);
  assert.match(html,/จำลองไม่ผ่าน/);
  assert.match(html,/จำลองผ่าน/);
  assert.equal((html.match(/ยืนยันบนมือถือแล้ว/g)||[]).length,1);
  assert.equal((html.match(/รอตรวจบนมือถือ/g)||[]).length,2);
  const csv=render.csv(version);
  assert.equal(csv.trim().split('\r\n').length,5);
  assert(csv.includes('"\'=PRIVATE-RAW()"'));
  assert(csv.includes('"\'+PRIVATE-RAW"'));
  assert(csv.includes('ขั้นที่ผิดพลาด'));
  for (const text of ['ผลที่พบ','รอตรวจรับ','มือถือไม่ผ่าน','สาขา B','บทบาท staff','09:30']) {
    assert(html.includes(text),text);
    assert(csv.includes(text),text);
  }
  const summary=render.shareable(version);
  assert.doesNotMatch(summary,/PRIVATE-RAW|alice|staff|parent|patient|reviewer|<script>|<img/);
  for(const text of ['รอตรวจรับ','มือถือไม่ผ่าน','ยืนยันบนมือถือแล้ว','รอตรวจบนมือถือ','R1','B1','R2','B2']) {
    assert(summary.includes(text),text);
  }
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const file=path.join(dir,'summary.pdf');
    await render.pdf(browser,version,file);
    assert.equal(fs.readFileSync(file).subarray(0,5).toString(),'%PDF-');
    const ctx=await browser.newContext({offline:true,serviceWorkers:'block'});
    const page=await ctx.newPage();
    await page.setContent(html);
    assert((await page.locator('.timeline li').first().textContent()).includes('09:30'));
    assert.equal(await page.locator('.problem dd').last().textContent(),'<img src=x>'+secret);
    if(process.argv[2]) await page.screenshot({path:path.join(dir,'local.png'),fullPage:true});
  } finally {await browser.close();}
  console.log('PASS · identity and actor comparisons · mobile evidence separated from mock · anonymized PDF and safe CSV/HTML');
}
const temp=process.argv[2]?path.resolve(process.argv[2]):fs.mkdtempSync(path.join(os.tmpdir(),'oa-evidence-'));
if(process.argv[2]) fs.mkdirSync(temp);
check(temp).catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  if(!process.argv[2]) fs.rmSync(temp,{recursive:true,force:true});
});
