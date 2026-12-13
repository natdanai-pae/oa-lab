#!/usr/bin/env node
// Offline browser tests for trusted static builds. Never use production identities.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {APP,args,profiles,assets,identity,launchTarget,installMock,fixtures,intercept} = require('./offline.cjs');
const {chromium, devices} = require('playwright');
const render = require('./report.cjs');
const {MODE,readBaseline,compare} = require('./compare.cjs');
const MENU = 'https://menu.invalid';

function localFile(root, name) {
  const parts = decodeURIComponent(name).split('/').filter(Boolean);
  if (parts.some(s => s.startsWith('.') || s.includes('\\') || s.includes('\0'))) return;
  const location = path.join(root, ...parts);
  if (!fs.existsSync(location)) return;
  const file = fs.realpathSync(location);
  if (!file.startsWith(root + path.sep) || !fs.statSync(file).isFile()) return;
  if (assets.test(file)) return file;
}

async function runCase(browser, project, user, platform, number, sourceDir, output) {
  const {id, liffId, menu, steps} = project;
  const {profile,expand} = identity(project.identityId ?? id,user,platform);
  const loggedIn = project.loggedIn ?? user.loggedIn ?? true;
  const device = profiles[platform];
  const {defaultBrowserType, ...options} = devices[device];
  const result = {project:id, user:user.id, platform, device, profile, menu, passed:false, steps:[], events:[], errors:[]};
  const context = await browser.newContext({...options, locale:'th-TH',
    timezoneId:'Asia/Bangkok', serviceWorkers:'block', offline:true,
    acceptDownloads:false, reducedMotion:'reduce'});
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  page.on('pageerror', e => result.errors.push(e.message));
  context.on('page', popup => { result.errors.push('เปิดหน้าต่างใหม่'); void popup.close().catch(()=>{}); });
  const failed = reason => result.errors.push(reason);
  let activeStep = {action:'open',passed:false};
  result.steps.push(activeStep);
  const saveImage = async (key, suffix, destination=result) => {
    const image = 'case-' + String(number).padStart(3,'0') + '-' + platform + suffix + '.png';
    await page.screenshot({path:path.join(output,image), fullPage:true, animations:'disabled', scale:'css',
      mask:[page.locator('input[type="password"],[autocomplete="one-time-code"],[data-oa-private],[data-oa-lab-private]')]});
    destination[key] = image;
  };
  try {
    const root = fs.realpathSync(path.resolve(sourceDir, project.dir));
    assert(root.startsWith(fs.realpathSync(sourceDir) + path.sep), 'โฟลเดอร์เว็บต้องอยู่ใต้โฟลเดอร์ชุดทดสอบ');
    assert(localFile(root, 'index.html'), 'ไม่พบ index.html');
    assert(typeof liffId==='string' && typeof loggedIn==='boolean','ตรวจ liffId และ loggedIn');
    const {target} = launchTarget(menu.uri,project.endpointPath,liffId);
    const lookup = fixtures(project.fixtures, expand);
    await context.routeWebSocket('**/*', ws => {
      failed('ปิดกั้น WebSocket'); void ws.close().catch(()=>{});
    });
    await context.route('**/*', async route => {
      const req = route.request();
      try {
        const u = new URL(req.url());
        if (req.method() === 'GET') {
          if (u.href === MENU + '/' && req.resourceType()==='document') {
            return await route.fulfill({contentType:'text/html', body:'<!doctype html><meta name="viewport" content="width=device-width"><meta charset="utf-8"><style>body{background:#a4bbd6;font:16px system-ui;padding:22px}a{display:block;padding:40px 16px;text-align:center;color:white;background:#087454;border-radius:12px}</style><b>Rich Menu จำลอง</b><p></p><a></a>'});
          }
        }
        await intercept(route, {
          lookup, blocked:failed,
          file:name=>{const disk=localFile(root,name); return disk ? {path:disk} : null;},
          onFixture:value=>result.events.push({type:'fixture',value}),
          missing:({method,path})=>failed('ยังไม่ได้จำลอง API '+method+' '+path)
        });
      } catch (e) { failed(e.message); await route.abort().catch(()=>{}); }
    });
    await page.exposeBinding('recordMock', ({frame}, event) => {
      if (frame === page.mainFrame()) result.events.push(event);
    });
    await page.addInitScript(installMock, {app:APP, liffId, profile, platform, loggedIn});
    await page.goto(MENU + '/');
    await page.evaluate(({menu, target, name}) => {
      document.querySelector('p').textContent = name;
      const link = document.querySelector('a');
      link.textContent = menu.label;
      link.href = menu.uri;
      link.onclick = e => { e.preventDefault(); location.assign(target); };
    }, {menu, target, name:id + ' · ' + profile.displayName});
    result.current = 'กด Rich Menu';
    await Promise.all([page.waitForURL(href => href.href === target), page.getByRole('link',{name:menu.label,exact:true}).tap()]);
    activeStep.target = target;
    result.current = 'ตรวจโปรไฟล์และบันทึกภาพเมื่อเปิด LIFF';
    result.emulation = await page.evaluate(() => ({
      os:window.liff?.getOS(), userAgent:navigator.userAgent, touchPoints:navigator.maxTouchPoints,
      viewport:{width:innerWidth,height:innerHeight}, scale:devicePixelRatio
    }));
    await saveImage('openingScreenshot','-open');
    assert.equal(result.emulation.os, platform, 'ค่า LIFF OS ไม่ตรงกับโปรไฟล์');
    assert(result.emulation.touchPoints>0 && result.emulation.userAgent===options.userAgent, 'โปรไฟล์เบราว์เซอร์ไม่ตรง');
    activeStep.screenshot = result.openingScreenshot;
    if (result.errors.length) throw Error('พบข้อผิดพลาดขณะเปิด LIFF');
    activeStep.passed = true;
    for (const step of steps) {
      const {action, selector, value} = step;
      activeStep = {action,selector,passed:false};
      if (action!=='fill') activeStep.value = value;
      result.steps.push(activeStep);
      result.current = action + ' ' + (selector || '');
      const element = selector ? page.locator(selector) : null;
      if (project.recorded && ['click','fill'].includes(action)) {
        await require('../connect/record.cjs').playStep(page,step,expand);
      } else if (action === 'click') await element.tap();
      else if (action === 'fill') await element.fill(expand(value));
      else if (action === 'expectURL') {
        const expected = expand(value);
        assert(/^\/(?![\/\\])/.test(expected), 'ระบุเส้นทางที่ขึ้นต้นด้วย /');
        const href = new URL(expected, APP).href;
        assert(new URL(href).origin === APP, 'ต้องเป็นเส้นทางในเว็บทดสอบ');
        await page.waitForURL(url => url.href === href, {timeout:4000}).catch(() => {
          throw Error('เส้นทางไม่ตรง · คาดว่า ' + expected + ' · พบ ' + page.url().replace(APP,''));
        });
      }
      else if (action === 'expectContainsText') {
        const expected=expand(value).trim();
        assert(expected, 'ระบุข้อความที่ต้องการตรวจ');
        await page.getByText(expected,{exact:false}).first().waitFor({state:'visible'});
      }
      else if (action === 'expectVisible') await element.waitFor({state:'visible'});
      else if (action === 'expectText') {
        await element.waitFor({state:'visible'});
        const expected = expand(value);
        await page.waitForFunction(({selector, expected}) => document.querySelector(selector)?.textContent.trim() === expected, {selector,expected})
          .catch(async () => { throw Error('คาดว่า “' + expected + '” พบ “' + (await element.textContent()).trim() + '”'); });
      } else if (action === 'expectSent' || action === 'expectClosed') {
        const expected = action === 'expectSent' ? expand(value) : null;
        const observed = () => result.events.some(e => action==='expectClosed' ? e.type==='close' :
          e.type==='sent' && e.value.some(m => m.type==='text' && m.text===expected));
        const deadline = Date.now()+4000;
        while (!observed() && Date.now()<deadline) await new Promise(r=>setTimeout(r,40));
        assert(observed(), expected===null ? 'เว็บไม่ได้เรียก closeWindow' : 'ไม่พบข้อความ “' + expected + '”');
      } else throw Error('ไม่รู้จักขั้นตอน ' + action);
      await saveImage('screenshot','-step-'+String(result.steps.length).padStart(3,'0'),activeStep);
      if (result.errors.length) throw Error('พบข้อผิดพลาดระหว่างขั้นตอน');
      activeStep.passed = true;
    }
    if (!result.events.some(e=>e.type==='init') || result.events.some(e=>e.type==='wrongId')) {
      result.current = 'ตรวจ liff.init()';
      activeStep = {action:'checkLiffInit',passed:false};
      result.steps.push(activeStep);
      throw Error('ตรวจ liff.init() ไม่ผ่าน');
    }
    delete result.current;
  } catch (e) { failed(e.message); }
  finally {
    await saveImage('screenshot','').catch(e=>failed(e.message));
    await context.close();
  }
  result.passed = result.errors.length===0;
  if (!result.passed) {
    result.failedStep = result.steps.length;
    activeStep.passed = false;
    activeStep.error = result.errors[0];
    activeStep.screenshot ??= result.screenshot;
  }
  return result;
}

async function runSuite({projects,users,platforms=['ios']}, sourceDir, output, {baseline=process.env.OA_LAB_BASELINE}={}) {
  assert(Array.isArray(projects) && projects.length, 'ระบุ projects');
  assert(new Set(projects.map(p=>p.id)).size===projects.length, 'id โครงการซ้ำ');
  let total=0;
  const allPlatforms=new Set();
  for (const project of projects) {
    const people=project.users ?? users;
    const screens=project.platforms ?? platforms;
    assert(typeof project.id==='string' && project.id.trim() && project.menu?.label &&
      project.steps?.some(s=>s.action?.startsWith('expect')), 'แต่ละโครงการต้องมี id ปุ่มและขั้นตรวจผล');
    assert(Array.isArray(people) && people.length && people.every(x=>typeof x.id==='string' && x.id.trim() &&
      typeof x.displayName==='string' && x.displayName.trim()),'ระบุผู้ใช้พร้อม id และ displayName');
    assert(new Set(people.map(x=>x.id)).size===people.length, 'id บัญชีซ้ำ');
    assert(Array.isArray(screens) && screens.length && new Set(screens).size===screens.length &&
      screens.every(p=>typeof p==='string' && Object.hasOwn(profiles,p)), 'ระบุ platforms เป็น ios หรือ android และห้ามซ้ำ');
    for(const screen of screens) allPlatforms.add(screen);
    total+=people.length*screens.length;
  }
  const previous = baseline ? readBaseline(baseline) : null;
  fs.mkdirSync(output,{mode:0o700});
  const browser = await chromium.launch({channel:'chrome',args});
  const report = {mode:MODE, chrome:browser.version(),
    platforms:[...allPlatforms], started:new Date().toISOString(), total, passed:0, results:[]};
  try {
    for (const project of projects) for (const user of (project.users ?? users)) for (const platform of (project.platforms ?? platforms)) {
      const item = await runCase(browser, project, user, platform, report.results.length+1, sourceDir, output);
      report.results.push(item);
      if (item.passed) report.passed++;
      console.log(item.passed?'PASS':'FAIL','case',report.results.length,platform,item.failedStep ? 'step '+item.failedStep : '');
    }
    report.comparison = compare(previous,report.results);
    fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
    fs.writeFileSync(path.join(output,'report.csv'),render.csv(report));
    fs.writeFileSync(path.join(output,'report.html'),render(report));
    await render.pdf(browser,report,path.join(output,'report.pdf'));
  } finally { await browser.close(); }
  console.log('LIFF mock', report.passed + '/' + report.total, output);
  return report;
}
async function main() {
  const options = process.argv.slice(4);
  assert(!options.length || (options.length===2 && options[0]==='--baseline' && options[1].trim()),
    'node runner/run.cjs SUITE OUTPUT [--baseline OLD/report.json]');
  const manifest=path.resolve(process.argv[2] || path.join(__dirname,'sample.json'));
  const output=path.resolve(process.argv[3] || 'oa-run-'+Date.now());
  const report=await runSuite(JSON.parse(fs.readFileSync(manifest,'utf8')),path.dirname(manifest),output,{baseline:options[1]});
  if (report.passed!==report.total || report.comparison?.missing) process.exitCode=1;
}
module.exports = {runSuite};
if (require.main === module) main().catch(e=>{ console.error(e.message); process.exitCode=2; });
