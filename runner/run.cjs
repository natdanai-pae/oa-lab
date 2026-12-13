#!/usr/bin/env node
// Offline browser tests for trusted static builds. Never use production identities.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {chromium, devices} = require('playwright');
const render = require('./report.cjs');
const profiles = {ios:'iPhone 13', android:'Pixel 7'};
const APP = 'https://app.invalid';
const MENU = 'https://menu.invalid';
const manifest = path.resolve(process.argv[2] || path.join(__dirname,'sample.json'));
const output = path.resolve(process.argv[3] || 'oa-run-' + Date.now());

function localFile(root, name) {
  const parts = decodeURIComponent(name).split('/').filter(Boolean);
  if (parts.some(s => s.startsWith('.') || s.includes('\\') || s.includes('\0'))) return;
  const location = path.join(root, ...parts);
  if (!fs.existsSync(location)) return;
  const file = fs.realpathSync(location);
  if (!file.startsWith(root + path.sep) || !fs.statSync(file).isFile()) return;
  if (/\.(html?|m?js|css|png|jpe?g|ico|webp|avif|gif|svg|woff2?|ttf|json|wasm|mp3|webmanifest)$/i.test(file)) return file;
}

function installMock({app, liffId, profile, platform}) {
  if (location.origin !== app || self !== top) return;
  const log = (type, value) => window.recordMock({type, value});
  let ready = false;
  const requireReady = () => { if (!ready) throw Error('เรียก liff.init() ก่อน'); };
  window.liff = {
    async init(options) {
      if (options?.liffId !== liffId) {
        await log('wrongId', options?.liffId);
        throw Error('LIFF ID ของเว็บไม่ตรงกับโครงการ');
      }
      ready = true;
      await log('init', liffId);
    },
    async getProfile() { requireReady(); await log('profile', profile.userId); return {...profile}; },
    getContext() { requireReady(); return {type:'utou', userId:profile.userId}; },
    isInClient: () => true, isLoggedIn: () => true,
    getOS: () => platform, getLanguage: () => 'th', getVersion: () => '2.99.0-mock',
    async sendMessages(messages) {
      requireReady();
      if (!Array.isArray(messages) || !messages.length) throw Error('ต้องระบุข้อความทดสอบ');
      await log('sent', messages);
    },
    closeWindow() { requireReady(); void log('close'); }
  };
}

async function runCase(browser, project, user, platform, number) {
  const {id, liffId, menu, steps} = project;
  const userId = 'U' + createHash('sha256').update(JSON.stringify([id,user.id])).digest('hex').slice(0,32);
  const profile = {userId, displayName:user.displayName};
  const data = {...profile, id:user.id, platform};
  const expand = value => value.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    assert(Object.hasOwn(data, key), 'ตัวแปรไม่ถูกต้อง ' + key);
    return data[key];
  });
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
  const saveImage = async (key, suffix) => {
    const image = 'case-' + String(number).padStart(3,'0') + '-' + platform + suffix + '.png';
    await page.screenshot({path:path.join(output,image), fullPage:true, animations:'disabled', scale:'css'});
    result[key] = image;
  };
  try {
    const root = fs.realpathSync(path.resolve(path.dirname(manifest), project.dir));
    assert(root.startsWith(fs.realpathSync(path.dirname(manifest)) + path.sep), 'โฟลเดอร์เว็บต้องอยู่ใต้โฟลเดอร์ชุดทดสอบ');
    assert(localFile(root, 'index.html'), 'ไม่พบ index.html');
    const url = new URL(menu.uri);
    const [, actualId, ...routeParts] = url.pathname.split('/');
    assert(url.origin === 'https://liff.line.me' && !url.username && !url.password &&
      actualId === liffId && /^[a-zA-Z0-9_-]+$/.test(liffId), 'ปุ่มเปิดผิด LIFF ID หรือ URL ไม่ถูกต้อง');
    // An endpoint lives under the local test origin, never at a remote host.
    const base = project.endpointPath ?? '/';
    assert(typeof base === 'string' && /^\/(?:[a-zA-Z0-9_~-]+\/)*[a-zA-Z0-9_~-]*$/.test(base),
      'endpointPath ต้องเป็น path ในเว็บ เช่น /entry');
    const entry = routeParts.length ? base.replace(/\/$/, '') + '/' + routeParts.join('/') : base;
    const target = APP + entry + url.search + url.hash;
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
          if (u.origin==='https://static.line-scdn.net' && /^\/liff\/edge\/[^/]+\/sdk\.js$/.test(u.pathname) && req.resourceType()==='script') {
            return await route.fulfill({contentType:'application/javascript', body:'/* LIFF mock installed by runner */'});
          }
          if (u.origin===APP) {
            const file = localFile(root, u.pathname) || (req.resourceType()==='document' && localFile(root,'index.html'));
            if (file) return await route.fulfill({path:file});
            if (u.pathname==='/favicon.ico') return await route.fulfill({status:204});
          }
        }
        failed('ปิดกั้น ' + req.method() + ' ' + u.origin + u.pathname);
        await route.abort();
      } catch (e) { failed(e.message); await route.abort().catch(()=>{}); }
    });
    await page.exposeBinding('recordMock', ({frame}, event) => {
      if (frame === page.mainFrame()) result.events.push(event);
    });
    await page.addInitScript(installMock, {app:APP, liffId, profile, platform});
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
    result.steps.push({action:'open', target});
    result.current = 'ตรวจโปรไฟล์และบันทึกภาพเมื่อเปิด LIFF';
    result.emulation = await page.evaluate(() => ({
      os:window.liff?.getOS(), userAgent:navigator.userAgent, touchPoints:navigator.maxTouchPoints,
      viewport:{width:innerWidth,height:innerHeight}, scale:devicePixelRatio
    }));
    await saveImage('openingScreenshot','-open');
    assert.equal(result.emulation.os, platform, 'ค่า LIFF OS ไม่ตรงกับโปรไฟล์');
    assert(result.emulation.touchPoints>0 && result.emulation.userAgent===options.userAgent, 'โปรไฟล์เบราว์เซอร์ไม่ตรง');
    for (const step of steps) {
      const {action, selector, value} = step;
      result.current = action + ' ' + (selector || '');
      const element = selector ? page.locator(selector) : null;
      if (action === 'click') await element.tap();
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
      result.steps.push(step);
    }
    assert(result.events.some(e=>e.type==='init') && !result.events.some(e=>e.type==='wrongId'), 'ตรวจ liff.init() ไม่ผ่าน');
    delete result.current;
  } catch (e) { failed(e.message); }
  finally {
    await saveImage('screenshot','').catch(e=>failed(e.message));
    await context.close();
  }
  result.passed = result.errors.length===0;
  return result;
}

async function main() {
  const {projects, users, platforms=['ios']} = JSON.parse(fs.readFileSync(manifest,'utf8'));
  assert(Array.isArray(platforms) && platforms.length && new Set(platforms).size===platforms.length &&
    platforms.every(p=>typeof p==='string' && Object.hasOwn(profiles,p)), 'ระบุ platforms เป็น ios หรือ android และห้ามซ้ำ');
  for (const list of [projects,users]) {
    assert(Array.isArray(list) && list.length && list.every(x=>typeof x.id==='string' && x.id.trim()), 'ต้องมีโครงการและผู้ใช้พร้อม id');
    assert(new Set(list.map(x=>x.id)).size===list.length, 'id ซ้ำ');
  }
  assert(users.every(x=>typeof x.displayName==='string' && x.displayName.trim()), 'ระบุชื่อบัญชีจำลอง');
  assert(projects.every(x=>x.menu?.label && x.steps?.some(s=>s.action?.startsWith('expect'))), 'แต่ละโครงการต้องมีปุ่มและขั้นตรวจผล');
  fs.mkdirSync(output);
  const browser = await chromium.launch({channel:'chrome', args:['--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=<-loopback>',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp']});
  const report = {mode:'Offline LIFF mock / desktop Chromium mobile profiles only', chrome:browser.version(),
    platforms, started:new Date().toISOString(), total:projects.length*users.length*platforms.length, passed:0, results:[]};
  try {
    for (const project of projects) for (const user of users) for (const platform of platforms) {
      const item = await runCase(browser, project, user, platform, report.results.length+1);
      report.results.push(item);
      if (item.passed) report.passed++;
      else process.exitCode=1;
      console.log(item.passed?'PASS':'FAIL', item.project, item.user, platform, item.current || '', item.errors.join(' · '));
      fs.writeFileSync(path.join(output,'report.json'), JSON.stringify(report,null,2));
      fs.writeFileSync(path.join(output,'report.html'), render(report));
    }
  } finally { await browser.close(); }
  console.log('LIFF mock', report.passed + '/' + report.total, output);
}
main().catch(e=>{ console.error(e.message); process.exitCode=1; });
