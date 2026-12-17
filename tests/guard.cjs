'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {openDesk}=require('../connect/open.cjs');
const {readSuite}=require('../connect/replay.cjs');
const {validateGuard}=require('../connect/guard.cjs');
const {runSuite}=require('../runner/run.cjs');
const guard={form:'#signer',choice:'input[value="joint"]',field:'#invitation',hint:'คำสั่งศาล'};
const fixture=fault=>`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
  <style>body{font:18px system-ui}label,input{display:block;padding:10px}</style>
  <h1>ลงทะเบียน</h1>
  <form id="signer"><input id="invitation" ${fault==='mask'?'type="password"':''}><label><input type="radio" name="sign" checked>ผู้ปกครอง</label>
  <label><input type="radio" name="sign" value="joint"><span>ผู้พิทักษ์</span></label>
  <output>สูติบัตร</output></form>
  <script>
    liff.init({liffId:'demo-guard'});
    const field=document.querySelector('#invitation'),box=document.querySelector('#signer')
    document.querySelector('[value=joint]').onclick=()=>{
      document.querySelector('output').textContent='คำสั่งศาล'
      if('${fault}'==='close')box.remove()
      if('${fault}'==='reset')setTimeout(()=>field.value='',450)
      if('${fault}'==='replace')box.replaceWith(box.cloneNode(true))
    }
    if('${fault}'==='resume')document.addEventListener('resume',()=>setTimeout(()=>box.hidden=true,60))
    if('${fault}'==='blur')field.onblur=()=>box.remove()
  </script>`;
async function run(){
  for(const choice of ['xpath=//div','*','button,script','#a >> text=b','[value="https://example.invalid"]','input:checked',''])
    assert.throws(()=>validateGuard({...guard,choice}));
  assert.throws(()=>validateGuard({...guard,value:'anything'}));
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'oa-guard-'));
  const web=path.join(tmp,'web'),preset=path.join(tmp,'saved.json');
  fs.mkdirSync(web);
  const {desk,browser,live}=await openDesk({headless:true,projectDir:path.join(tmp,'local'),
    savePreset:s=>{fs.writeFileSync(preset,s);return 'saved.json';}});
  const errors=[];
  desk.on('pageerror',err=>errors.push(err.message));
  desk.setDefaultTimeout(12000);
  const launch=async(fault,button='#run')=>{
    fs.writeFileSync(path.join(web,'index.html'),fixture(fault));
    await desk.setInputFiles('#files',web);
    await desk.click(button);
    await desk.waitForSelector('#run:enabled');
  };
  const headline=async text=>{
    try{ await desk.waitForFunction(text=>document.querySelector('#headline').textContent===text,text,{timeout:5000}); }
    catch{throw Error('Expected '+text+' got '+await desk.innerText('#result'));}
  };
  const privateInput='https://example.invalid/DO-NOT-STORE';
  async function tap(byLabel=false){
    const p=live();
    await p.fill(guard.field,privateInput);
    await p.tap(byLabel?'span':guard.choice);
  }
  try{
    await desk.fill('#uri','https://liff.line.me/demo-guard');
    await desk.fill('#expectedText','ลงทะเบียน');
    await desk.click('#guardPanel summary');
    await desk.check('#guardEnabled');
    for(const [k,v] of Object.entries(guard))await desk.fill('#guard'+k[0].toUpperCase()+k.slice(1),v);
    for(const width of [320,390,1190]){
      await desk.setViewportSize({width,height:815});
      await desk.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth);
    }
    await launch('ok');
    await headline('รอแตะตัวเลือก');
    assert.notEqual(await desk.getAttribute('#result','data-tone'),'ok');
    await tap(true);
    await headline('ตรวจฟอร์มผ่าน');
    assert.equal(await desk.getAttribute('#result','data-tone'),'ok');
    await live().evaluate(()=>document.querySelector('form').remove());
    await live().evaluate(()=>window.dispatchEvent(new Event('resume')));
    await headline('ตรวจฟอร์มไม่ผ่าน');
    assert.equal(await desk.getAttribute('#result','data-tone'),'error');
    for(const fault of ['close','reset','replace','blur']){
      await launch(fault);
      await headline('รอแตะตัวเลือก');
      await tap();
      await headline('ตรวจฟอร์มไม่ผ่าน');
      const result=await desk.innerText('#result');
      assert.doesNotMatch(result,/DO-NOT-STORE/);
      console.log('Detected',fault,result.split('\n').at(-1));
    }
    await launch('mask');
    await tap();
    await headline('ตรวจฟอร์มไม่ผ่าน');
    await desk.check('#guardMasked');
    await launch('mask');
    await tap();
    await headline('ตรวจฟอร์มไม่ผ่าน');
    assert.doesNotMatch(await desk.innerText('#result'),/DO-NOT-STORE/);
    await launch('mask','#replay');
    await headline('ตรวจฟอร์มผ่าน');
    await desk.uncheck('#guardMasked');
    await launch('ok','#record');
    await tap();
    await desk.click('#stop');
    await desk.waitForSelector('#export:enabled');
    await desk.click('#export');
    await desk.waitForFunction(()=>document.querySelector('#presetStatus').innerText.includes('saved.json'));
    const saved=fs.readFileSync(preset,'utf8');
    assert.deepEqual(JSON.parse(saved).guard,guard);
    assert.deepEqual(JSON.parse(saved).steps,[]);
    assert.doesNotMatch(saved,/DO-NOT-STORE|example\.invalid/);
    await desk.uncheck('#guardEnabled');
    await desk.setInputFiles('#import',preset);
    await desk.waitForSelector('#replay:enabled');
    assert(await desk.isChecked('#guardEnabled'));
    await launch('ok','#replay');
    await headline('ตรวจฟอร์มผ่าน');
    assert.equal(await live().inputValue(guard.field),'OA-LAB-DEMO');
    assert.match(await desk.innerText('#status'),/หลังกลับสู่หน้าเว็บ/);
    await launch('resume','#replay');
    await headline('ตรวจฟอร์มไม่ผ่าน');
    await desk.fill('#guardHint','แก้เกณฑ์');
    await headline('เปลี่ยนเกณฑ์ตรวจแล้ว');
    assert.deepEqual(errors,[]);
    for(const fault of ['ok','reset']){
      fs.writeFileSync(path.join(web,'index.html'),fixture(fault));
      const {manifest,sourceDir}=readSuite(web,[preset]);
      const report=await runSuite(manifest,sourceDir,path.join(tmp,'run-'+fault),{baseline:null});
      assert.equal(report.passed,fault==='ok'?1:0);
      assert.doesNotMatch(JSON.stringify(report),/DO-NOT-STORE|OA-LAB-DEMO/);
    }
    console.log('PASS · guard, saved preset, replay, lost form after tap/blur/resume, delayed reset, private value omitted');
  }finally{
    await browser.close();
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
