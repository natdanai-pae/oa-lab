'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const menu = require('../examples/menu.json');

async function checkViewport(browser, viewport) {
  const size = viewport.width + '×' + viewport.height;
  const page = await browser.newPage({ offline: true, viewport });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('request', req => { if (/^https?:/.test(req.url())) errors.push(req.url()); });
  try {
    await page.goto(pathToFileURL(path.join(root, 'OA-Lab.html')).href);
    const blocked = structuredClone(menu);
    // The later postback area covers the LIFF link without changing its URL.
    blocked.areas[1].bounds = { ...blocked.areas[0].bounds };
    for (const sample of [blocked, menu]) {
      const covered = sample === blocked;
      await page.click('#configure');
      await page.setInputFiles('#picture', path.join(root, 'examples/menu.png'));
      await page.fill('#raw', JSON.stringify(sample));
      await page.fill('#expected', menu.areas[0].action.uri);
      await page.click('#apply');
      await page.locator('#config').waitFor({ state: 'hidden' });

      // Check real pointer behavior independently of the built-in simulated click.
      const link = page.locator('#launchLIFF');
      await link.scrollIntoViewIfNeeded();
      const box = await link.boundingBox();
      assert.ok(box, size + ' missing menu button');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      if (covered) {
        assert.ok(await page.isHidden('#web'), size);
        assert.match(await page.innerText('#chat'), /ยังไม่มีรายการ/, size);
      } else {
        assert.equal(await page.innerText('#profileName'), 'มะลิ', size);
        await page.click('#closeWeb');
      }

      // Start with the link outside the viewport on short screens.
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.click('#run');
      await page.locator('#project:enabled').waitFor();
      const results = await page.locator('.case .state').allTextContents();
      const expected = covered
        ? ['ไม่ผ่าน', 'ไม่ผ่าน', 'ไม่ผ่าน', 'ผ่าน', 'ผ่าน', 'ผ่าน']
        : Array(6).fill('ผ่าน');
      assert.deepEqual(results, expected, size + (covered ? ' covered' : ' unobstructed'));
      if (covered) assert.match(await page.innerText('#detail'), /ถูกบัง/, size);
    }
    assert.deepEqual(errors, [], size);
    console.log('PASS · ' + size + ' · blocked taps caught 3/3 · controls 3/3 · valid menu 6/6');
  } finally { await page.close(); }
}

async function check() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    await Promise.all([
      { width: 1280, height: 480 },
      { width: 810, height: 420 },
      { width: 1440, height: 900 }
    ].map(viewport => checkViewport(browser, viewport)));
  } finally { await browser.close(); }
}
check().catch(err => { console.error(err); process.exitCode = 1; });
