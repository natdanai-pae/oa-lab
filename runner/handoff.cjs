'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

const visits = {current:'ครั้งล่าสุด', previous:'ครั้งก่อน'};
const items = {summary:'สรุปผล', advice:'คำแนะนำ'};
const channels = {email:'อีเมล', line:'LINE'};

// The simulated link stays in the Node process. Only the harness can transfer it.
function createService() {
  let stage = 'ready', active = null, time = 0;
  const events = [], rows = new Map();
  function record(event) {
    time = Math.max(time + 1, Date.now());
    const at = new Date(time).toISOString();
    events.push({at, event});
    return at;
  }
  // Both signer accounts have the same role. Only one is assigned to this work.
  const actors = new Map([
    ['staff',{role:'staff',assigned:true}],
    ['signer',{role:'signer',assigned:true}],
    ['other',{role:'signer',assigned:false}]
  ]);
  function assignedRole(account) {
    const actor = actors.get(account);
    return actor?.assigned ? actor.role : null;
  }
  function read(account) {
    const role = assignedRole(account);
    if (role !== 'staff' && role !== 'signer') return {role:'other', rows:[], events:[]};
    if (role === 'signer' && ['ready','waiting'].includes(stage)) {
      return {role, stage:'locked', rows:[], events:[]};
    }
    return structuredClone({role, stage, rows:[...rows.values()], events});
  }
  function act(account, op, input, reference) {
    const role = assignedRole(account);
    if (op === 'issue') {
      if (role !== 'staff' || !['ready','waiting'].includes(stage)) return 'denied';
      active = Symbol();
      stage = 'waiting';
      record('ออกสิทธิ์ลงนามครั้งเดียว');
      return 'issued';
    }
    if (op === 'claim') {
      if (role !== 'signer') return 'denied';
      if (!active || reference !== active) return 'invalid';
      active = null;
      stage = 'claimed';
      record('เปิดงานลงนาม');
      return 'claimed';
    }
    if (op === 'attach') {
      if (role !== 'signer' || stage !== 'claimed') return 'denied';
      if (input !== true) return 'badProof';
      stage = 'attached';
      record('แนบหลักฐานจำลอง');
      return 'attached';
    }
    if (op === 'sign') {
      if (role !== 'signer' || stage !== 'attached') return 'denied';
      stage = 'signed';
      record('ลงนามเรียบร้อย');
      return 'signed';
    }
    if (stage !== 'signed' || !['send','resend','open'].includes(op) ||
        role !== (op === 'open' ? 'signer' : 'staff')) return 'denied';
    const {visit, item, channel} = input || {};
    if (![visit,item,channel].every(x => typeof x === 'string') ||
        !Object.hasOwn(visits,visit) || !Object.hasOwn(items,item) ||
        !Object.hasOwn(channels,channel)) return 'denied';
    const key = [visit,item,channel].join('/');
    const label = [visits[visit],items[item],channels[channel]].join(' · ');
    const row = rows.get(key);
    if (op === 'send') {
      if (row) return 'duplicate';
      rows.set(key, {label,sends:1,opens:0,first:null,last:null});
      record('ส่ง ' + label);
      return 'sent';
    }
    if (!row) return 'missing';
    if (op === 'resend') {
      row.sends++;
      record('ส่งซ้ำ ' + label);
      return 'resent';
    }
    row.opens++;
    row.last = record('เปิด ' + label);
    row.first ||= row.last;
    return 'opened';
  }
  return {read,act,transfer:() => active};
}

function reportHTML(report) {
  const checks = report.checks.map(c =>
    '<li class="' + (c.passed ? 'ok' : 'bad') + '">' + (c.passed ? 'ผ่าน ' : 'ไม่ผ่าน ') + c.label + '</li>').join('');
  const shots = report.images.map(({file,title}) =>
    '<figure><figcaption>' + title + '</figcaption><img alt="' + title + '" src="' + file + '"></figure>').join('');
  // Contents come exclusively from fixed local labels and aggregate counts.
  return '<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src \'self\' file:">' +
    '<title>OA Lab | ส่งต่องานลงนาม</title><style>body{max-width:980px;margin:auto;padding:24px;font:16px/1.65 system-ui;color:#15384b;background:#eef3f5}' +
    'section,figure{background:white;margin:16px 0;padding:20px;border-radius:16px}h1,h2{line-height:1.3}img{max-width:100%;display:block;margin:16px auto 0}' +
    '.ok{color:#00684f}.bad{color:#9d2424}li{padding:5px 0}figcaption,b{font-weight:700}ol{padding-left:1.6em}</style>' +
    '<main><b>OA LAB / OFFLINE</b><h1>ส่งต่องานลงนามและติดตามการเปิดผล</h1>' +
    '<p>จำลองใน Chrome สองเซสชันบนเครื่องเดียว ใช้ข้อมูลตัวอย่างทั้งหมด ไม่มีการส่งอีเมลหรือ LINE จริง</p>' +
    '<section><h2 class="' + (report.failed ? 'bad' : 'ok') + '">ผลจำลอง ' + report.levels.mock.toUpperCase() +
    ' · ผ่าน ' + report.passed + '/' + report.total + '</h2><p>QA API จริง · รอทดสอบ</p><p>LINE และ LIFF บนอุปกรณ์จริง · รอทดสอบ</p></section>' +
    '<section><h2>รายการตรวจสอบ</h2><ol>' + checks + '</ol></section>' + shots + '</main></html>';
}

async function run(output) {
  assert(typeof output === 'string' && output.trim());
  fs.mkdirSync(output, {mode:0o700});
  const service = createService(), checks = [], images = [];
  const source = fs.readFileSync(path.join(__dirname,'handoff','index.html'),'utf8');
  let browser, reference, attempts = 0, current = 'เปิด Chrome แบบออฟไลน์';
  async function check(label, fn) {
    current = label;
    await fn();
    checks.push({label,passed:true});
  }
  async function session(account, width) {
    const context = await browser.newContext({serviceWorkers:'block',offline:true,acceptDownloads:false,
      viewport:{width,height:844},locale:'th-TH',timezoneId:'Asia/Bangkok'});
    await context.route('**/*', route => { attempts++; return route.abort(); });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    let navigations = 0;
    page.on('framenavigated', () => navigations++);
    await page.exposeBinding('deskEvent', ({frame}, op, input) => {
      if (frame !== page.mainFrame()) return 'denied';
      if (op === 'read') return service.read(account);
      return service.act(account,op,input,reference);
    });
    await page.setContent(source);
    const waitStage = stage => page.waitForFunction(value => document.body.dataset.stage === value, stage);
    async function action(op, expected, file) {
      const before = await page.locator('#notice').getAttribute('data-count');
      if (op === 'attach') {
        await page.setInputFiles('#proof',{name:'sample.txt',mimeType:'text/plain',buffer:Buffer.from(file)});
      } else await page.click('#' + op);
      await page.waitForFunction(n => document.querySelector('#notice').dataset.count !== n, before);
      assert.equal(await page.locator('#notice').getAttribute('data-result'),expected);
    }
    async function choose(visit,item,channel) {
      for (const [id,value] of Object.entries({visit,item,channel})) await page.selectOption('#'+id,value);
    }
    async function shot(file,title) {
      const png = await page.screenshot({fullPage:true,timeout:5000});
      fs.writeFileSync(path.join(output,file),png,{mode:0o600,flag:'wx'});
      images.push({file,title});
    }
    return {page,waitStage,action,choose,shot,navigations:() => navigations,
      switchToOther:() => { account = 'other'; }};
  }

  try {
    browser = await chromium.launch({channel:'chrome',timeout:20000,args:[
      '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND',
      '--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=<-loopback>',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'
    ]});
    const staff = await session('staff',780), signer = await session('signer',390);
    await check('เปิดหน้าจอเจ้าหน้าที่และผู้ลงนามพร้อมกัน แยกพื้นที่เบราว์เซอร์',async () => {
      assert.notEqual(staff.page.context(),signer.page.context());
      await staff.waitStage('ready');
      await signer.waitStage('locked');
    });
    await check('สิทธิ์ใหม่แทนที่สิทธิ์เก่า ผู้ลงนามยังไม่เห็นประวัติ',async () => {
      await staff.action('issue','issued');
      reference = service.transfer();
      await staff.action('issue','issued');
      assert(reference && service.transfer() && reference !== service.transfer());
      await signer.action('claim','invalid');
      assert.equal(await signer.page.locator('#timeline li').count(),0);
    });
    await check('บัญชีอื่นใช้สิทธิ์ไม่ได้ ผู้ลงนามที่ถูกต้องรับงานได้ครั้งเดียว',async () => {
      reference = service.transfer();
      assert.equal(service.act('other','claim',null,reference),'denied');
      await signer.action('claim','claimed');
      await signer.action('claim','invalid');
      await staff.waitStage('claimed');
    });
    await check('ปฏิเสธการลงนามก่อนแนบหลักฐานและไฟล์ผิดตัวอย่าง',async () => {
      await signer.action('sign','denied');
      await signer.action('attach','badProof','invalid');
      assert.equal(service.read('staff').stage,'claimed');
    });
    await check('แนบไฟล์ตัวอย่างและลงนาม หน้าจอเจ้าหน้าที่เปลี่ยนเองโดยไม่โหลดหน้าใหม่',async () => {
      await signer.action('attach','attached','synthetic-only');
      await staff.waitStage('attached');
      await signer.action('sign','signed');
      await staff.waitStage('signed');
      assert.equal(staff.navigations(),0);
      assert.equal(await staff.page.locator('#state').textContent(),'ลงนามเรียบร้อย');
    });
    await check('หลังลงนาม ปฏิเสธการเปิดสิทธิ์เดิมและลงนามซ้ำ',async () => {
      await signer.action('claim','invalid');
      reference = null;
      await signer.action('sign','denied');
    });
    const rows = () => service.read('staff').rows;
    await check('รายการที่ยังไม่ส่งเปิดไม่ได้ การกดส่งครั้งแรกซ้ำไม่เพิ่มรายการ',async () => {
      await signer.action('open','missing');
      await staff.action('send','sent');
      await staff.action('send','duplicate');
      assert.deepEqual(rows(),[{label:'ครั้งล่าสุด · สรุปผล · อีเมล',sends:1,opens:0,first:null,last:null}]);
    });
    await check('อีเมลเก็บเวลาเปิดครั้งแรก ส่งซ้ำและเปิดซ้ำแล้วปรับเฉพาะเวลาล่าสุด',async () => {
      await signer.action('open','opened');
      const original = rows()[0];
      assert(original.first && original.first === original.last);
      await staff.action('resend','resent');
      assert.deepEqual(rows()[0],{...original,sends:2});
      await signer.action('open','opened');
      const later = rows()[0];
      assert(later.first === original.first && later.last > original.last && later.sends === 2 && later.opens === 2);
    });
    async function sendAndOpen(visit,item,channel,label) {
      const before = rows();
      await staff.choose(visit,item,channel);
      await signer.choose(visit,item,channel);
      await staff.action('send','sent');
      assert.equal(rows().at(-1).first,null);
      await signer.action('open','opened');
      const after = rows(), row = after.at(-1);
      assert.deepEqual(after.slice(0,-1),before);
      assert.equal(row.label,label);
      assert(row.first === row.last && row.first > before.at(-1).last && row.opens === 1);
    }
    await check('การเปิด LINE แยกเวลาจากอีเมลของผลเดียวกัน', () =>
      sendAndOpen('current','summary','line','ครั้งล่าสุด · สรุปผล · LINE'));
    await check('รายการต่างกันในการเข้ารับบริการครั้งเดียวกันบันทึกเวลาแยกกัน', () =>
      sendAndOpen('current','advice','email','ครั้งล่าสุด · คำแนะนำ · อีเมล'));
    await check('รายการชื่อเดียวกันต่างครั้งเข้ารับบริการไม่ปะปนกัน', () =>
      sendAndOpen('previous','summary','email','ครั้งก่อน · สรุปผล · อีเมล'));
    await check('ทั้งสองบทบาทแสดงรายการ เวลาเปิด และลำดับเหตุการณ์ตรงกัน',async () => {
      const state = service.read('staff');
      assert.deepEqual(service.read('signer').events,state.events);
      for (const view of [staff,signer]) {
        await view.page.waitForFunction(n => document.querySelectorAll('#timeline li').length === n,state.events.length);
        assert.deepEqual(await view.page.locator('#timeline li').allTextContents(),
          state.events.map(e => e.at + ' · ' + e.event));
        assert.deepEqual(await view.page.locator('#rows article').allTextContents(),
          state.rows.map(r => r.label + 'ส่ง ' + r.sends + ' · เปิด ' + r.opens +
            'ครั้งแรก ' + r.first + 'ล่าสุด ' + r.last));
      }
      await staff.shot('staff.png','เจ้าหน้าที่ · ติดตามผลแบบอัตโนมัติ');
      await signer.shot('signer.png','ผู้ลงนาม · ประวัติการเปิดผล');
    });
    await check('สลับบัญชีในแท็บเดิมแล้วไม่เห็นข้อมูลเดิมและเปิดผลไม่ได้',async () => {
      const before = service.read('staff');
      signer.switchToOther();
      await signer.waitStage('blocked');
      assert.equal(await signer.page.locator('#timeline li, #rows article').count(),0);
      assert.equal(await signer.page.locator('#notice').textContent(),'');
      assert.equal(await signer.page.locator('#notice').getAttribute('data-count'),'0');
      assert.equal(await signer.page.locator('#visit').inputValue(),'current');
      assert.equal(await signer.page.locator('#proof').inputValue(),'');
      assert.equal(await signer.page.locator('#records').isVisible(),false);
      assert.equal(await signer.page.evaluate(() => window.deskEvent('open',
        {visit:'current',item:'summary',channel:'email'})),'denied');
      assert.deepEqual(service.read('staff'),before);
      assert.equal(signer.navigations(),0);
      await signer.shot('blocked.png','บัญชีอื่น · ไม่แสดงประวัติ');
    });
    await check('ไม่มีคำขอเชื่อมต่อเครือข่ายจากหน้าทดสอบ',async () => assert.equal(attempts,0));
  } catch {
    checks.push({label:current,passed:false});
  } finally {
    if (browser) await browser.close();
  }
  const failed = checks.filter(c => !c.passed).length;
  const report = {mode:'offline-synthetic',levels:{mock:failed?'fail':'pass',qaApi:'pending',device:'pending'},
    total:checks.length, passed:checks.length-failed, failed, checks, images,
    rows:service.read('staff').rows,events:service.read('staff').events};
  for (const [file,body] of [['report.json',JSON.stringify(report,null,2)+'\n'],['report.html',reportHTML(report)]]) {
    fs.writeFileSync(path.join(output,file),body,{mode:0o600,flag:'wx'});
  }
  return report;
}

module.exports = {run,createService};
if (require.main === module) {
  if (process.argv.length !== 3) {
    console.error('Usage: node runner/handoff.cjs NEW_FOLDER');
    process.exitCode = 2;
  } else run(process.argv[2]).then(report => {
    console.log('Offline synthetic ' + report.levels.mock + ' ' + report.passed + '/' + report.total);
    if (report.failed) {
      console.error(report.checks.at(-1).label);
      process.exitCode = 1;
    }
  }).catch(() => {
    console.error('Cannot create the report. Use a fresh writable output folder.');
    process.exitCode = 2;
  });
}
