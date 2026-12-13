'use strict';
// Exercise the real browser navigation without contacting LINE or a project.
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const context = await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'});
    const requests = [], errors = [];
    await context.route(/^https?:/, async route => {
      const req = route.request();
      requests.push([req.method(), req.url(), req.headers().referer]);
      await route.fulfill({contentType:'text/html', body:'<title>Test receiver</title><p>Received</p>'});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    const file = pathToFileURL(path.resolve(__dirname,'../OA-Lab.html')).href;
    await page.goto(file);
    assert.equal(await page.isVisible('#links'),false);
    await page.click('#toggleLinks');
    assert.equal(await page.isVisible('main'),false);
    assert.equal(await page.isVisible('#links'),true);
    const check = async (field, input, expected) => {
      await page.fill('#live'+field,input);
      assert.equal(await page.getAttribute('#go'+field,'href'),expected,input);
      assert.equal(await page.getAttribute('#go'+field,'aria-disabled'),String(!expected));
      if (field==='Liff') assert.equal(await page.isDisabled('#narrow'),!expected);
      assert.equal(await page.isVisible('#linkQR'),!!expected && expected.length<=512);
    };
    const base = 'https://liff.line.me/1234567890-Test';
    const dest = base+'/order/ไทย?branch=A%2FB&x=1&x=2#item';
    const url = new URL(dest).href;
    await check('Liff',dest,url);
    for (const text of [
      '', 'http://liff.line.me/123', 'https://liff.line.me/', 'https://liff.line.me.evil.invalid/x',
      'https://liff.line.me@other.invalid/x', 'https://user@liff.line.me/x', 'javascript:alert(1)',
      base+'/../other',base+'/%2e%2e/other',base+'?access_token=private',base+'#id_token=x',
      base+'?liff.state=%3Fclient_secret%3Dx',base+'?q=a b',base+'?q=%ff'
    ]) await check('Liff',text,null);
    await check('Liff',base+'?q='+'a'.repeat(520),base+'?q='+'a'.repeat(520));
    assert.match(await page.innerText('#qrMsg'),/สั้นลง/);
    await check('Liff',dest,url);
    const profile = 'https://line.me/R/ti/p/%40example';
    for (const value of ['@example',profile,'https://line.me/ti/p/@example',
      'https://line.me/R/home/public/profile?id=example','https://line.me/R/oaMessage/@example']) {
      await check('Oa',value,profile);
    }
    for (const link of ['https://lin.ee/AbC123','https://page.line.me/example']) await check('Oa',link,link);
    for (const value of ['@','https://lin.ee.evil.invalid/a','http://lin.ee/a',
      'https://line.me/R/oaMessage/@example/?send','https://lin.ee/@user/other',base]) {
      await check('Oa',value,null);
    }
    await page.click('#qrLiff');
    assert.equal(await page.isVisible('#linkQR'),true);
    assert.match(await page.innerText('#linkHost'),/liff.line.me/);
    await check('Oa','@example',profile);
    await page.click('#qrOa');
    assert.match(await page.innerText('#linkHost'),/@example/);
    assert.deepEqual(requests,[]);
    const click = async (selector, expected) => {
      const count = requests.length;
      const [tab] = await Promise.all([context.waitForEvent('page',{timeout:6000}),page.click(selector)]);
      await tab.waitForLoadState('domcontentloaded');
      assert.equal(await tab.title(),'Test receiver');
      assert.equal(tab.url(),expected);
      assert.equal(await tab.evaluate(()=>window.opener===null && !document.referrer),true);
      assert.deepEqual(requests.slice(count),[['GET',expected.split('#')[0],undefined]]);
      await tab.close();
    };
    await click('#goOa',profile);
    await click('#goLiff',url);
    await click('#narrow',url);
    assert.doesNotMatch(await page.innerText('#outcome'),/ผ่าน/);
    await page.click('#resetLinks');
    assert.equal(await page.inputValue('#liveOa'),'');
    assert.equal(await page.inputValue('#liveLiff'),'');
    assert.equal(await page.isVisible('#linkQR'),false);
    await page.click('#sampleLink');
    await click('#goLiff','https://liff.line.me/1656508316-k7jNojXm');
    for (const width of [1280,860,768,390,320]) {
      await page.setViewportSize({width,height:825});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'layout '+width);
    }
    await page.click('#toggleLinks');
    assert.equal(await page.isVisible('main'),true);
    assert.equal(await page.locator('.case .pass').count(),0);
    await page.goto(file+'#links');
    await page.reload();
    assert.equal(await page.isVisible('#links'),true);
    assert.equal(await page.inputValue('#liveLiff'),'');
    assert.deepEqual(errors,[]);
    console.log('PASS · 4 intercepted navigations · no link requests before click · QR reset · URL validation · 5 viewport widths · offline results unchanged');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
