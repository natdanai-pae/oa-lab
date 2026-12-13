'use strict';
const {openDesk}=require('../connect/open.cjs');
const path=require('node:path');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const examples=path.resolve(__dirname,'../examples');
const head=async (desk,text)=>desk.waitForFunction(t=>document.getElementById('headline').innerText===t,text);
(async()=>{
  const {desk,browser,live}=await openDesk({headless:true});
  const errors=[];
  desk.on('pageerror',e=>errors.push(e.message));
  desk.setDefaultTimeout(16000);
  const run=async()=>{
    await desk.click('#run');
    await desk.waitForSelector('#run:enabled');
    console.log(await desk.innerText('#headline'), await desk.innerText('#status'));
  };
  try {
    await desk.setInputFiles('#files',path.join(examples,'coffee'));
    await desk.click('#menuPanel summary');
    await desk.setInputFiles('#menuJson',path.join(examples,'menu.json'));
    await desk.setInputFiles('#menuImage',path.join(examples,'menu.png'));
    await desk.click('#map button');
    assert.equal(await desk.inputValue('#uri'),require('../examples/menu.json').areas[0].action.uri);
    await desk.fill('#expectedText','120 คะแนน');
    await run();
    await head(desk,'ยังขาดคำตอบ API');
    assert.equal(await desk.innerText('#missing'),'GET /api/points');
    await desk.click('#addMissing');
    const rows=JSON.parse(await desk.inputValue('#fixtures'));
    assert.equal(rows.length,1);
    rows[0].json={points:120};
    await desk.fill('#fixtures',JSON.stringify(rows));
    await run();
    await head(desk,'พบข้อความที่คาดไว้');
    assert.equal(await live().innerText('#name'),'สวัสดี มะลิ');
    await live().click('button');
    await live().getByText('เรียกคำสั่งส่งข้อความแล้ว').waitFor();
    assert(await desk.locator('#screenshot').isVisible());
    if (process.env.OA_LAB_TEST_DIR) {
      const dest=process.env.OA_LAB_TEST_DIR;
      await live().screenshot({path:path.join(dest,'coffee.png'),scale:'css'});
      await desk.evaluate(()=>window.scrollTo(0,0));
      await desk.screenshot({path:path.join(dest,'desk.png'),fullPage:true});
    }
    await desk.fill('#displayName','ต้น');
    await desk.selectOption('#platform','android');
    await desk.uncheck('#loggedIn');
    await desk.fill('#expectedText','กรุณาเข้าสู่ระบบก่อนดูคะแนน');
    await run();
    await head(desk,'พบข้อความที่คาดไว้');
    assert.equal(await live().innerText('#points'),'—');
    assert.equal(await live().evaluate(()=>window.liff.getAccessToken()),null);
    await desk.check('#loggedIn');
    await desk.fill('#expectedText','999 คะแนน');
    await run();
    await head(desk,'ตรวจสอบผลการเปิดเว็บ');
    assert.equal(await live().innerText('#name'),'สวัสดี ต้น');
    await desk.fill('#uri','https://liff.line.me/wrong-id');
    await run();
    await head(desk,'ตรวจสอบผลการเปิดเว็บ');
    assert.match(await desk.innerText('#status'),/ID/);
    assert.deepEqual(errors,[]);
    console.log('PASS · menu tap, missing API, JSON reply, profile, signed out, wrong text and wrong ID');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
