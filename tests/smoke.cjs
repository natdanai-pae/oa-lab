'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const { actions, reply } = require('../starter/chat.cjs');
const menu = require('../examples/menu.json');

async function check() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ offline: true, viewport: {width: 1366, height: 820} });
    const errors = [];
    page.on('request', req => { if (/^https?:/.test(req.url())) errors.push(req.url()); });
    page.on('pageerror', err => errors.push(err.message));
    await page.goto(pathToFileURL(path.join(root, 'OA-Lab.html')).href);
    const run = async () => {
      await page.click('#run');
      await page.waitForFunction(() => !document.querySelector('#project').disabled);
    };
    const importMenu = async (uri) => {
      await page.click('#configure');
      await page.setInputFiles('#picture', path.join(root, 'examples/menu.png'));
      await page.fill('#raw', JSON.stringify(menu));
      await page.fill('#expected', uri);
      await page.click('#apply');
      await page.locator('#config').waitFor({state:'hidden'});
    };
    const url = menu.areas[0].action.uri;
    await importMenu(url);
    await page.click('#launchLIFF');
    assert.equal(await page.innerText('#profileName'), 'มะลิ');
    await page.selectOption('#choice', {index:1});
    await page.click('#confirm');
    assert.match(await page.innerText('#chat'), /คิว A01/);
    await page.locator('#menu .area').nth(1).click();
    await page.locator('#menu .area').nth(2).click();
    await page.click('#keys');
    await page.fill('#typed','ขอยืมหนังสือ');
    await page.press('#typed','Enter');
    const [download] = await Promise.all([page.waitForEvent('download'),page.click('#download')]);
    const report = JSON.parse(require('node:fs').readFileSync(await download.path(),'utf8'));
    const events = [...actions(report)];
    assert.deepEqual(events.map(e => e.type), ['postback','message','message']);
    assert.equal(events[0].postback.data, 'action=status');
    assert.equal(events[1].message.text, 'เวลาทำการ');
    assert.equal(events[2].message.text, 'ขอยืมหนังสือ');
    assert.equal(new Set(events.map(e => e.source.userId)).size, 1);
    assert.deepEqual(events.map(reply),['ยังไม่มีรายการจองหนังสือ','ห้องสมุดเปิด 9–17 น.','สอบถามเวลาทำการหรือดูสถานะการจองได้ที่เมนู']);
    await page.selectOption('#user','1');
    assert.doesNotMatch(await page.innerText('#chat'), /คิว A01/);
    await page.selectOption('#user','2');
    await page.click('#launchLIFF');
    assert.equal(await page.locator('#confirm').count(),0);
    assert.ok(await page.locator('#denied').isVisible());
    await page.click('#return');
    await run();
    assert.equal(await page.locator('.case .pass').count(),6);
    await importMenu(url.replace('branch=A','branch=B'));
    await run();
    assert.equal(await page.locator('.case .fail').count(),3);
    assert.equal(await page.locator('.case .pass').count(),3);
    assert.match(await page.innerText('#detail'), /ลิงก์ไม่ตรง/);
    assert.deepEqual(errors,[]);
    console.log('PASS · chat replay 3/3 · valid menu 6/6 · incorrect URL caught 3/3 · controls 3/3 · no HTTP requests');
  } finally { await browser.close(); }
}
check().catch(err => { console.error(err); process.exitCode=1; });
