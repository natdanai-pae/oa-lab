#!/usr/bin/env node
// Offline browser tests for trusted static builds. Never use production identities.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {resolveDisplay,sdkProbe,APP,args,profiles,assets,identity,launchTarget,intercept} = require('./offline.cjs');
const {chromium, webkit, devices} = require('playwright');
const render = require('./report.cjs');
const control=require('./control.cjs');
const {MODE,WEBKIT_MODE,readBaseline,compare} = require('./compare.cjs');
const {scenario,validateActors}=require('./scenario.cjs');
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
  const {profile} = identity(project.identityId ?? id,user,platform);
  const loggedIn = project.loggedIn ?? user.loggedIn ?? true;
  const {name:device,device:options,mode,screen,viewport,inset}=resolveDisplay(devices,platform,project);
  const result = {project:id, user:user.id, platform, device, display:{mode,screen,viewport,inset},
    profile, menu, passed:false, steps:[], events:[], errors:[]};
  const context = await browser.newContext({...options, locale:'th-TH',
    timezoneId:'Asia/Bangkok', serviceWorkers:'block', offline:true,
    acceptDownloads:false, reducedMotion:'reduce'});
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  page.on('pageerror', e => result.errors.push(e.message));
  context.on('page', popup => { result.errors.push('เปิดหน้าต่างใหม่'); void popup.close().catch(()=>{}); });
  const failed = (reason,code) => {
    if(code && !result.errors.length) activeStep.failureCode=code;
    result.errors.push(reason);
  };
  let activeStep = {action:'open',passed:false,actor:user.id,role:user.role,branch:user.branch,at:new Date().toISOString()};
  result.steps.push(activeStep);
  const saveImage = async (key, suffix, destination=result) => {
    const image = 'case-' + String(number).padStart(3,'0') + '-' + platform + suffix + '.png';
    const capture=()=>page.screenshot({path:path.join(output,image), fullPage:true, animations:'disabled', scale:'css',
      mask:[page.locator('input[type="password"],[autocomplete="one-time-code"],[data-oa-private],[data-oa-lab-private]'),
        ...(project.guard ? [page.locator(require('../connect/guard.cjs').validateGuard(project.guard).field)] : [])]});
    // WebKit may commit a login redirect while taking a screenshot. Repeat the
    // observation once after navigation, never repeat the action or assertion.
    try { await capture(); }
    catch(error) {
      if(!/Execution context was destroyed.*navigation/.test(error.message)) throw error;
      await page.waitForLoadState('load',{timeout:4000});
      await capture();
    }
    destination[key] = image;
  };
  let flow,tracking;
  const probe=sdkProbe();
  try {
    const root = fs.realpathSync(path.resolve(sourceDir, project.dir));
    assert(root.startsWith(fs.realpathSync(sourceDir) + path.sep), 'โฟลเดอร์เว็บต้องอยู่ใต้โฟลเดอร์ชุดทดสอบ');
    assert(localFile(root, 'index.html'), 'ไม่พบ index.html');
    assert(typeof liffId==='string' && typeof loggedIn==='boolean','ตรวจ liffId และ loggedIn');
    const {target} = launchTarget(menu.uri,project.endpointPath,liffId);
    flow=scenario(page,project,user,platform,result);
    const {lookup}=flow;
    if(project.tracking) {
      tracking=await require('./tracking.cjs').tracking({browser,page,project,flow,platform,options,failed,output,number,result,
        file:name=>{const disk=localFile(root,name);return disk ? {path:disk} : null;}});
    }
    await context.routeWebSocket('**/*', ws => {
      failed('ปิดกั้น WebSocket'); void ws.close().catch(()=>{});
    });
    await context.route('**/*', async route => {
      const req = route.request();
      try {
        const u = new URL(req.url());
        flow.request(req);
        if (req.method() === 'GET') {
          if (u.href === MENU + '/' && req.resourceType()==='document') {
            return await route.fulfill({contentType:'text/html', body:'<!doctype html><meta name="viewport" content="width=device-width"><meta charset="utf-8"><style>body{background:#a4bbd6;font:16px system-ui;padding:22px}a{display:block;padding:40px 16px;text-align:center;color:white;background:#087454;border-radius:12px}</style><b>Rich Menu จำลอง</b><p></p><a></a>'});
          }
        }
        await intercept(route, {
          lookup:(...args)=>tracking?.lookup(...args) ?? lookup(...args), blocked:failed,
          file:name=>{
            const disk=localFile(root,name);
            if(!disk) return null;
            if(fs.statSync(disk).size<=16*1024*1024) probe.inspect(disk,()=>fs.readFileSync(disk));
            return {path:disk};
          },
          onFixture:value=>flow.event({type:'fixture',value}),
          missing:({method,path})=>failed('ยังไม่ได้จำลอง API '+method+' '+path)
        });
      } catch (e) { failed(e.message); await route.abort().catch(()=>{}); }
    });
    await page.exposeBinding('recordMock', ({frame}, event) => {
      if (frame === page.mainFrame() && frame.url().startsWith(APP+"/")) flow.event(event);
    });
    await flow.install();
    let menuTouched=false;
    await page.exposeBinding('oaMenuTouch',({frame})=>{
      if(frame===page.mainFrame() && frame.url()===MENU+'/') menuTouched=true;
    });
    await page.goto(MENU + '/');
    await page.evaluate(({menu, target, name}) => {
      document.querySelector('p').textContent = name;
      const link = document.querySelector('a');
      link.textContent = menu.label;
      link.href = menu.uri;
      link.addEventListener('touchstart',e=>{if(e.isTrusted) void window.oaMenuTouch();},{once:true});
      link.onclick = e => { e.preventDefault(); location.assign(target); };
    }, {menu, target, name:id + ' · ' + profile.displayName});
    result.current = 'กด Rich Menu';
    await Promise.all([page.waitForURL(href => href.href === target), page.getByRole('link',{name:menu.label,exact:true}).tap()]);
    activeStep.target = target;
    result.current = 'ตรวจโปรไฟล์และบันทึกภาพเมื่อเปิด LIFF';
    result.emulation = await page.evaluate(() => ({
      os:window.liff?.getOS(), userAgent:navigator.userAgent, touchPoints:navigator.maxTouchPoints,
      screen:{width:window.screen.width,height:window.screen.height},
      viewport:{width:innerWidth,height:innerHeight}, scale:devicePixelRatio
    }));
    await saveImage('openingScreenshot','-open');
    assert.equal(result.emulation.os, platform, 'ค่า LIFF OS ไม่ตรงกับโปรไฟล์');
    // Desktop WebKit can report maxTouchPoints=0 despite dispatching a trusted touch.
    // Require the observed menu gesture for either engine and retain the raw value.
    result.emulation.menuTouched=menuTouched;
    assert(menuTouched && result.emulation.userAgent===options.userAgent, 'โปรไฟล์หรือการแตะเมนูไม่ตรง');
    activeStep.screenshot = result.openingScreenshot;
    if (result.errors.length) throw Error('พบข้อผิดพลาดขณะเปิด LIFF');
    activeStep.passed = true;
    for (const step of steps) {
      const {action, selector, value} = step;
      const {expand}=flow.current;
      activeStep = {action,selector,passed:false,...flow.stamp()};
      if (action!=='fill') activeStep.value = value;
      result.steps.push(activeStep);
      result.current = action + ' ' + (selector || '');
      const element = selector ? page.locator(selector) : null;
      if (await tracking?.handle(step,activeStep) || await flow.handle(step,activeStep)) {
        // Stateful operations record their evidence in the current step.
      } else if(action==='expectRetained') {
        await require('../connect/guard.cjs').checkRetention(page,project.guard);
      } else if (project.recorded && ['click','fill'].includes(action)) {
        await require('../connect/record.cjs').playStep(page,step,expand);
      } else if (action === 'click') await element.tap();
      else if (action === 'fill') await element.fill(expand(value));
      else if (action === 'expectURL') {
        const expected = expand(value);
        activeStep.expected=expected;
        assert(/^\/(?![\/\\])/.test(expected), 'ระบุเส้นทางที่ขึ้นต้นด้วย /');
        const href = new URL(expected, APP).href;
        assert(new URL(href).origin === APP, 'ต้องเป็นเส้นทางในเว็บทดสอบ');
        await page.waitForURL(url => url.href === href, {timeout:4000}).catch(() => {
          activeStep.actual=page.url().replace(APP,'');
          throw Error('เส้นทางไม่ตรง · คาดว่า ' + expected + ' · พบ ' + page.url().replace(APP,''));
        });
      }
      else if (action === 'expectContainsText') {
        const expected=expand(value).trim();
        activeStep.expected=expected;
        assert(expected, 'ระบุข้อความที่ต้องการตรวจ');
        await page.getByText(expected,{exact:false}).first().waitFor({state:'visible'});
      }
      else if (action === 'expectVisible') await element.waitFor({state:'visible'});
      else if (action === 'expectText') {
        await element.waitFor({state:'visible'});
        const expected = expand(value);
        activeStep.expected=expected;
        await page.waitForFunction(({selector, expected}) => document.querySelector(selector)?.textContent.trim() === expected, {selector,expected})
          .catch(async () => { activeStep.actual=(await element.textContent()).trim(); throw Error('คาดว่า “' + expected + '” พบ “' + (await element.textContent()).trim() + '”'); });
      } else if (action === 'expectClosed') {
        const observed=()=>result.events.some(e=>e.type==='close' && e.actor===flow.current.person.id);
        const deadline=Date.now()+4000;
        while (!observed() && Date.now()<deadline) await new Promise(r=>setTimeout(r,40));
        assert(observed(),'เว็บไม่ได้เรียก closeWindow');
      } else throw Error('ไม่รู้จักขั้นตอน ' + action);
      if(activeStep.expected!==undefined) activeStep.actual??=activeStep.expected;
      await saveImage('screenshot','-step-'+String(result.steps.length).padStart(3,'0'),activeStep);
      if (result.errors.length) throw Error('พบข้อผิดพลาดระหว่างขั้นตอน');
      activeStep.passed = true;
    }
    if (!result.events.some(e=>e.type==='init' && e.value===liffId)) {
      // Successful text assertions alone do not prove that the mock initialized.
      await page.waitForFunction(id=>window.liff?.id===id,liffId,{timeout:2400}).catch(()=>{});
    }
    if (!result.events.some(e=>e.type==='init' && e.value===liffId) || result.events.some(e=>e.type==='wrongId')) {
      result.current = 'ตรวจ liff.init()';
      activeStep = {action:'checkLiffInit',passed:false,...flow.stamp()};
      result.steps.push(activeStep);
      throw Error('ตรวจ liff.init() ไม่ผ่าน');
    }
    delete result.current;
  } catch (e) { failed(e.message,e.oaFailureCode); }
  finally {
    await saveImage('screenshot','').catch(e=>failed(e.message));
    await tracking?.close();
    await context.close();
    // Include events produced while capturing the final screenshot.
    if (!result.errors.length) {
      const late=flow.finish();
      if (late) {
        activeStep=late.record;
        result.current='ตรวจยอดซ้ำหลังจบเคส';
        failed(late.error.message,late.error.oaFailureCode);
      }
    }
  }
  result.liffStartup=probe.status(result.events.some(e=>e.type==='init' && e.value===liffId),
    result.events.some(e=>e.type==='wrongId'));
  if(result.failureKind==='configuration') result.liffStartup={state:'not-tested',hint:'ตรวจการตั้งค่าก่อนทดสอบ'};
  if (result.liffStartup.state!=='ready' && flow && !result.failureKind) {
    result.failureKind='liff-startup';
    failed(result.liffStartup.hint);
  }
  result.passed = result.errors.length===0;
  if (!result.passed) {
    result.failedStep = result.steps.indexOf(activeStep)+1;
    activeStep.passed = false;
    activeStep.error = result.errors[0];
    activeStep.screenshot ??= result.screenshot;
  }
  control.classify(result,project.expectFailure);
  return result;
}

async function runSuite({projects,users,platforms=['ios']}, sourceDir, output, {baseline=process.env.OA_LAB_BASELINE,signal,engine='chrome',onProgress}={}) {
  signal?.throwIfAborted();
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
    assert(project.actors===undefined||Array.isArray(project.actors),'ตรวจรายชื่อผู้ร่วมทดสอบ');
    control.validate(project);
    for(const person of people) validateActors(project,person);
    assert(new Set(people.map(x=>x.id)).size===people.length, 'id บัญชีซ้ำ');
    assert(Array.isArray(screens) && screens.length && new Set(screens).size===screens.length &&
      screens.every(p=>typeof p==='string' && Object.hasOwn(profiles,p)), 'ระบุ platforms เป็น ios หรือ android และห้ามซ้ำ');
    for(const screen of screens) {
      resolveDisplay(devices,screen,project);
      allPlatforms.add(screen);
    }
    total+=people.length*screens.length;
  }
  assert(['chrome','webkit'].includes(engine),'ระบุ engine เป็น chrome หรือ webkit');
  const web=engine==='webkit';
  assert(!web || !allPlatforms.has('android'),'WebKit ใช้โปรไฟล์ ios เท่านั้น');
  const mode=web ? WEBKIT_MODE : MODE;
  const previous = baseline ? readBaseline(baseline) : null;
  assert(!previous || previous.mode===mode,'ใช้ baseline จากเบราว์เซอร์เดียวกัน');
  fs.mkdirSync(output,{mode:0o700});
  const browser = web ? await webkit.launch({headless:true}) : await chromium.launch({channel:'chrome',args,headless:true});
  const cancel=()=>{ void browser.close().catch(()=>{}); };
  signal?.addEventListener("abort",cancel,{once:true});
  const report = {mode,engine,[engine]:browser.version(),
    platforms:[...allPlatforms], started:new Date().toISOString(), total, passed:0, results:[]};
  try {
    for (const project of projects) for (const user of (project.users ?? users)) for (const platform of (project.platforms ?? platforms)) {
      signal?.throwIfAborted();
      const item = await runCase(browser, project, user, platform, report.results.length+1, sourceDir, output);
      signal?.throwIfAborted();
      report.results.push(item);
      if (item.passed) report.passed++;
      onProgress?.({completed:report.results.length,total,passed:report.passed,detected:control.detected(item)});
      console.log(control.detected(item)?'DETECTED':item.passed?'PASS':'FAIL','case',report.results.length,platform,item.failedStep ? 'step '+item.failedStep : '');
    }
    report.controls=control.summary(report);
    report.unexpectedFailures=total-report.passed-report.controls.detected;
    report.comparison = compare(previous,report.results);
    report.levels=require('./levels.cjs').summary(report);
    const json=JSON.stringify(report,null,2);
    fs.writeFileSync(path.join(output,'report.json'),json);
    fs.writeFileSync(path.join(output,'review.html'),require('./review.cjs')(report,json));
    fs.writeFileSync(path.join(output,'report.csv'),render.csv(report));
    fs.writeFileSync(path.join(output,'report.html'),render(report));
    signal?.throwIfAborted();
    const printer=web ? await chromium.launch({channel:'chrome',args,headless:true}) : browser;
    const stopPrint=()=>{ void printer.close().catch(()=>{}); };
    if(web) signal?.addEventListener('abort',stopPrint,{once:true});
    try { signal?.throwIfAborted(); await render.pdf(printer,report,path.join(output,'report.pdf')); }
    finally { if(web) { signal?.removeEventListener('abort',stopPrint); await printer.close(); } }
    signal?.throwIfAborted();
  } finally { signal?.removeEventListener('abort',cancel); await browser.close(); }
  console.log('LIFF mock',report.controls.total
    ? 'passed '+report.passed+' · detected '+report.controls.detected+'/'+report.controls.total+' · unexpected '+report.unexpectedFailures
    : report.passed + '/' + report.total, output);
  return report;
}
async function main() {
  const {values:options}=require('node:util').parseArgs({args:process.argv.slice(4),
    options:{baseline:{type:'string'},engine:{type:'string'}}});
  assert(options.baseline===undefined||options.baseline.trim(),'ระบุไฟล์ baseline');
  const manifest=path.resolve(process.argv[2] || path.join(__dirname,'sample.json'));
  const output=path.resolve(process.argv[3] || 'oa-run-'+Date.now());
  const report=await runSuite(JSON.parse(fs.readFileSync(manifest,'utf8')),path.dirname(manifest),output,options);
  if (report.passed!==report.total || report.comparison?.missing) process.exitCode=1;
}
module.exports = {runSuite};
if (require.main === module) main().catch(e=>{ console.error(e.message); process.exitCode=2; });
