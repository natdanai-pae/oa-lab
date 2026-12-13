'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const assert=require('node:assert/strict');
const {openDesk}=require('../connect/open.cjs');
const {readSuite}=require('../connect/replay.cjs');
const {playStep,validateSteps}=require('../connect/record.cjs');
const html=`<!doctype html><meta charset="utf-8">
  <input id="customer"><input type="password" id="private"><input name="token">
  <input id="code" autocomplete="one-time-code"><input type="file" id="upload">
  <button data-testid="confirm"><span>ยืนยัน</span></button><output></output>
  <script>
    liff.init({liffId:'demo-record'})
    document.querySelector('button').onclick=()=>document.querySelector('output').textContent='สวัสดี '+document.getElementById('customer').value
  </script>`;
(async()=>{
  let saved;
  const {desk,browser,live}=await openDesk({headless:true,savePreset:data=>{saved=data;return 'local/mock.json';}});
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'oa-recorder-'));
  const dir=path.join(tmp,'web'), preset=path.join(tmp,'mock.json');
  const issues=[];
  desk.on('pageerror',err=>issues.push(err.message));
  desk.setDefaultTimeout(10000);
  const launch=async button=>{
    await desk.click(button);
    await desk.waitForSelector('#run:enabled');
  };
  try {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir,'index.html'),html);
    await desk.setInputFiles('#files',dir);
    await desk.fill('#uri','https://liff.line.me/demo-record');
    await launch('#run');
    assert.equal(await live().evaluate(()=>typeof window.oaCapture),'undefined');
    await launch('#record');
    const tab=live();
    await tab.evaluate(()=>window.oaCapture('invalid',{action:'click',selector:'#customer'}));
    await tab.fill('#private','example-password');
    await tab.fill('input[name=token]','unused-test');
    await tab.fill('#code','123456');
    await tab.setInputFiles('#upload',{name:'unused.txt',mimeType:'text/plain',buffer:Buffer.from('test')});
    await tab.fill('#customer','ม');
    await tab.locator('#customer').blur();
    await tab.fill('#customer','มะลิ');
    await tab.tap('button span');
    await tab.getByText('สวัสดี มะลิ').waitFor();
    await desk.waitForSelector('#steps li:nth-child(2)');
    await desk.click('#stop');
    await desk.waitForSelector('#replay:enabled');
    await tab.fill('#customer','ignored');
    await tab.tap('button span');
    assert.equal(await desk.locator('#steps li').count(),2);
    await desk.fill('#expectedText','สวัสดี มะลิ');
    await desk.click('#export');
    await desk.waitForFunction(()=>document.querySelector('#presetStatus').innerText.includes('mock.json'));
    const expected=[{action:'fill',selector:'#customer',value:'มะลิ'},{action:'click',selector:'[data-testid="confirm"]'}];
    assert.deepEqual(JSON.parse(saved).steps,expected);
    assert.doesNotMatch(saved,/example-password|unused-test|unused.txt|123456|ignored/);
    fs.writeFileSync(preset,saved);
    await desk.click('#clearSteps');
    await desk.setInputFiles('#import',preset);
    await desk.waitForSelector('#replay:enabled');
    await launch('#replay');
    assert(tab.isClosed());
    assert.equal(await desk.innerText('#headline'),'พบข้อความที่คาดไว้');
    assert.equal(await live().innerText('output'),'สวัสดี มะลิ');
    assert(await desk.isVisible('#screenshot'));
    await assert.rejects(playStep(live(),{action:'fill',selector:'#private',value:'blocked'},String),/ปลอดภัย/);
    assert.throws(()=>validateSteps([{action:'click',selector:'xpath=//button'}]));
    assert.throws(()=>validateSteps([{action:'fill',selector:'#customer',value:'Bearer x'}]));
    assert.throws(()=>validateSteps([{action:'evaluate',selector:'#customer'}]));
    const {manifest}=readSuite(dir,[preset]);
    assert.deepEqual(manifest.projects[0].steps,[...expected,{action:'expectContainsText',value:'สวัสดี มะลิ'}]);
    assert.throws(()=>readSuite(dir,[preset,preset]),/ซ้ำ/);
    fs.writeFileSync(preset,JSON.stringify({...JSON.parse(saved),steps:[{action:'fill',selector:'#private',value:'blocked'}]}));
    await desk.setInputFiles('#import',preset);
    await desk.waitForFunction(()=>document.querySelector('#steps').textContent.includes('#private'));
    await launch('#replay');
    assert.match(await desk.innerText('#status'),/เล่นซ้ำไม่ได้/);
    assert.equal(await live().inputValue('#private'),'');
    assert.deepEqual(issues,[]);
    console.log('PASS · opt-in recording, sensitive fields excluded, stop, saved steps, import, fresh replay, assertion and CLI suite');
  } finally {
    await browser.close();
    fs.rmSync(tmp,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
