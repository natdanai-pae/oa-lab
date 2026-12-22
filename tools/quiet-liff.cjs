'use strict';
// One operator-selected LIFF action. No website input, auto-login, profile copy or UI fallback.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {parseArgs} = require('node:util');
const {pathToFileURL} = require('node:url');
const {spawn,spawnSync} = require('node:child_process');
const {once} = require('node:events');
const {setTimeout: delay} = require('node:timers/promises');
const {bundle, target} = require('../extension/menus.js');
const {build} = require('./build-chrome.cjs');

function check(ok) {
  if (!ok) throw Error('check failed');
}
function json(file, limit) {
  const stat = fs.lstatSync(file);
  check(file.endsWith('.json') && stat.isFile() && stat.size <= limit);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function readJob(file) {
  const cfg = json(file, 32768);
  check(Object.keys(cfg).every(k => ['pack','project','role','zone','repeat','expect'].includes(k)));
  const {pack, project, role, zone, repeat=1, expect} = cfg;
  const menus = bundle(json(path.resolve(path.dirname(file), pack), 9500000));
  const item = menus.find(m => m.project === project && m.role === role);
  check(item && Number.isInteger(zone) && zone >= 1 && zone <= item.menu.areas.length);
  check(Number.isInteger(repeat) && repeat >= 1 && repeat <= 3);
  const action = item.menu.areas[zone-1].action;
  check(action.type === 'uri' && !action.blocked && !Object.hasOwn(item.overrides, zone-1));
  const link = target(action.uri, true).href;
  let url = '', labels = [];
  if (expect !== undefined) {
    check(Object.keys(expect).every(k => ['url','labels'].includes(k)));
    const dest = new URL(target(expect.url).href);
    check(!/[?#]/.test(expect.url) && !['access.line.me','liff.line.me'].includes(dest.hostname));
    url = dest.href;
    labels = expect.labels;
    check(Array.isArray(labels) && labels.length >= 1 && labels.length <= 12);
    check(labels.every(t => typeof t === 'string' && t.trim() === t && t.length > 0 && t.length <= 160));
    check(new Set(labels).size === labels.length);
  }
  return {item, zone, repeat, link, url, labels};
}
function executable(buildNumber) {
  if (!buildNumber) return require('playwright').chromium.executablePath();
  check(/^[1-9][0-9]{2,5}$/.test(buildNumber));
  return path.join(os.homedir(), 'Library/Caches/ms-playwright','chromium-'+buildNumber,
    process.arch==='arm64'?'chrome-mac-arm64':'chrome-mac-x64',
    'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
}
function unlocked(dir) {
  return ['SingletonLock','SingletonSocket','SingletonCookie'].every(
    name => !fs.lstatSync(path.join(dir,name), {throwIfNoEntry:false}));
}
function existingProfile(dir) {
  check(fs.realpathSync(dir) === dir && fs.lstatSync(path.join(dir,'Default')).isDirectory() &&
    fs.lstatSync(path.join(dir,'Default/Preferences')).isFile());
}
async function monitor() {
  check(spawnSync('/usr/bin/xcode-select',['--print-path'],{stdio:'ignore'}).status===0);
  const child = spawn('/usr/bin/swift', [path.join(__dirname,'cft-focus.swift')], {stdio:['pipe','pipe','ignore']});
  let output = '';
  child.stdout.on('data', bytes => output += bytes);
  child.stdin.on('error', () => {});
  const ended = once(child,'close').catch(() => [-1]);
  const until = Date.now()+15000;
  while (!output.startsWith('ready\n') && child.exitCode === null && Date.now()<until) await delay(50);
  if (!output.startsWith('ready\n')) {
    child.stdin.end();
    throw Error('monitor');
  }
  return async () => {
    child.stdin.end('stop\n');
    check((await ended)[0]===0);
    return JSON.parse(output.trim().split('\n').at(-1));
  };
}
function quiet(stats) {
  return !!(stats?.complete && stats.samples>0 && stats.activationEvents===0 && stats.frontSamples===0);
}
async function inspect(tab, job) {
  // Only booleans and counts come back, never field values, page text, identifiers or URLs.
  return tab.evaluate(({url,labels}) => {
    const body = document.body;
    if (!body) return null;
    const visible = el => {
      const box = el.getBoundingClientRect();
      return box.width>0 && box.height>0 && el.checkVisibility({opacityProperty:true,visibilityProperty:true});
    };
    const any = selector => Array.from(body.querySelectorAll(selector)).some(visible);
    const line = location.hostname === 'access.line.me';
    const text = body.innerText;
    const permission = line && /อนุญาต|permission|authorize|allow|consent/i.test(text);
    const login = any('input[type=password],input[autocomplete=one-time-code]') ||
      (line && /เข้าสู่ระบบ|ลงชื่อเข้า|ล็อกอิน|QR|log\s*in|sign\s*in|ログイン/i.test(text)) ||
      Array.from(body.querySelectorAll('button,[role=button],a,h1,h2')).some(el =>
        visible(el) && /^(เข้าสู่ระบบ|ลงชื่อเข้าใช้|ล็อกอิน|log\s*in|sign\s*in)(\s*(ด้วย|ผ่าน|with)\s*LINE)?$/i.test(el.innerText?.trim()));
    const matchedRoute = !!url && location.protocol==='https:' && location.origin+location.pathname === url;
    const overlay = any('[aria-modal=true],dialog[open],[role=alertdialog]');
    const error = /เกิดข้อผิดพลาด|ไม่สามารถเปิด|ไม่มีสิทธิ์|access denied|forbidden|something went wrong/i.test(text);
    const hits = new Set();
    if (matchedRoute) {
      for (const el of body.querySelectorAll('*')) {
        const label = el.innerText?.trim();
        if (labels.includes(label) && visible(el)) hits.add(label);
        if (hits.size===labels.length) break;
      }
    }
    return {matchedRoute, matchedLabels:hits.size, topLevel:window===top, noOpener:window.opener===null,
      login, permission, overlay, error, frame:getComputedStyle(body,'::before').content.includes('OA Lab')};
  },{url:job.url,labels:job.labels}).catch(()=>null);
}
function classify(state, needed) {
  if (!state) return 'unconfirmed';
  if (state.permission) return 'permission_required';
  if (state.login) return 'login_required';
  if (state.error) return 'page_error';
  return needed>0 && state.topLevel && state.noOpener && state.matchedRoute && !state.overlay &&
    state.matchedLabels===needed ? 'matched' : 'unconfirmed';
}
async function observe(tab, job, started) {
  let since, previous, last;
  while(Date.now()-started < 35000 && !tab.isClosed()) {
    last = await inspect(tab,job);
    const state = classify(last,job.labels.length);
    if (previous!==state) {since=Date.now(); previous=state;}
    const stableMs = Date.now()-since;
    if (state!=='unconfirmed' && stableMs >= (state==='matched'?3000:5000) && !tab.isClosed()) {
      return {state, reachedMs:since-started, stableMs, checks:last};
    }
    await delay(180);
  }
  return {state:tab.isClosed()?'closed':'unconfirmed',checks:last};
}
function passed(rows, count) {
  return rows.length===count && rows.every(r => r.exactRequest && r.menuReported &&
    r.state==='matched' && r.stableMs>=3000);
}
async function clicks(context, job, cdp) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'oa-quiet-'));
  let active;
  // Tab navigation can start before the new Page is available. Pass requests through unchanged.
  const forward = async ({requestId,request,resourceType}) => {
    if (active && request.url===job.link && request.method==='GET' && resourceType==='Document')
      active.exactRequest=true;
    await cdp.send('Fetch.continueRequest',{requestId}).catch(()=>{});
  };
  try {
    const pack=path.join(dir,'menu.json'), out=path.join(dir,'launch');
    fs.writeFileSync(pack,JSON.stringify({format:'oa-lab-menus/1',menus:[job.item]}),{flag:'wx',mode:0o600});
    build({pack,out});
    check(context.pages().length===1 && context.pages()[0].url()==='about:blank');
    const panel=context.pages()[0];
    await panel.goto(pathToFileURL(path.join(out,'OA-Lab-Chrome.html')).href,{timeout:8000});
    await panel.waitForSelector('body[data-ready=true]',{timeout:6000});
    const area=panel.locator('#map .zone[data-index="'+(job.zone-1)+'"]');
    const rows=[];
    cdp.on('Fetch.requestPaused',forward);
    await cdp.send('Fetch.enable',{patterns:[{urlPattern:'https://liff.line.me/*',resourceType:'Document',requestStage:'Request'}]});
    for (let i=0;i<job.repeat;i++) {
      check(await panel.inputValue('#project')===job.item.project && await panel.inputValue('#role')===job.item.role &&
        await area.getAttribute('href')===job.link);
      const row={exactRequest:false};
      active=row;
      const start=Date.now();
      const [tab]=await Promise.all([context.waitForEvent('page',{timeout:15000}),
        area.click({modifiers:[process.platform==='darwin'?'Meta':'Control'],timeout:7000})]);
      active=null;
      row.menuReported=await panel.getAttribute('#status','data-state')==='requested';
      check(tab!==panel && row.menuReported && row.exactRequest);
      Object.assign(row,await observe(tab,job,start));
      rows.push(row);
      if (row.state!=='matched') break;
      if (i+1<job.repeat) await tab.close();
    }
    return rows;
  } finally {
    await cdp.send('Fetch.disable').catch(()=>{});
    cdp.off('Fetch.requestPaused',forward);
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
async function live(job,buildNumber) {
  const dir=path.join(os.homedir(),'Library/Application Support/Google/Chrome for Testing');
  const result={mode:'live', zone:job.zone, requested:job.repeat, rows:[], passed:false};
  let context, stop;
  try {
    result.stage='chrome_for_testing';
    check(process.platform==='darwin');
    const executablePath=executable(buildNumber);
    check(executablePath.endsWith('/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'));
    fs.accessSync(executablePath,fs.constants.X_OK);
    result.stage='profile_missing';
    existingProfile(dir);
    result.stage='profile_busy';check(unlocked(dir));
    result.stage='monitor';stop=await monitor();
    result.stage='profile_busy';check(unlocked(dir));
    result.stage='launch';
    context=await require('playwright').chromium.launchPersistentContext(dir,{
      executablePath, headless:true,chromiumSandbox:true,acceptDownloads:false,timeout:15000,
      viewport:{width:1440,height:1080},args:['--enable-automation','--profile-directory=Default'],
      ignoreDefaultArgs:['--use-mock-keychain','--password-store=basic','--disable-extensions',
        '--disable-popup-blocking','--unsafely-disable-devtools-self-xss-warnings','--disable-prompt-on-repost']});
    const browser=context.browser();
    result.version=browser.version();
    const cdp=await browser.newBrowserCDPSession();
    const flags=(await cdp.send('Browser.getBrowserCommandLine')).arguments;
    result.headless=flags.includes('--headless');
    result.sameProfile=flags.includes('--user-data-dir='+dir) && flags.includes('--profile-directory=Default');
    check(result.headless && result.sameProfile && !flags.includes('--use-mock-keychain') && !flags.includes('--password-store=basic'));
    result.stage='menu';
    result.rows=await clicks(context,job,cdp);
    result.stage='observed';
  } catch { result.incomplete=true; }
  finally {
    if(context) {
      try {await context.close();result.released=unlocked(dir);} catch {result.released=false;}
    }
    if(stop) result.focus=await stop().catch(()=>null);
  }
  result.passed=result.stage==='observed' && result.released===true && quiet(result.focus) && passed(result.rows,job.repeat);
  return result;
}
async function main(){
  const {values}=parseArgs({options:{config:{type:'string'},live:{type:'boolean'},build:{type:'string'},help:{type:'boolean'}}});
  if(values.help){console.log('node tools/quiet-liff.cjs --config local/quiet.json [--live] [--build NUMBER]\nSee docs/quiet-liff.md');return;}
  const job=readJob(values.config);
  if(values.build!==undefined)check(/^[1-9][0-9]{2,5}$/.test(values.build));
  if (!values.live) {
    console.log(JSON.stringify({mode:'configuration_only',zone:job.zone,repeat:job.repeat,labels:job.labels.length}));
    return;
  }
  const result=await live(job,values.build);
  console.log(JSON.stringify(result));
  if (!result.passed) process.exitCode=result.stage==='observed'?1:2;
}
if(require.main===module)main().catch(()=>{
  console.error('Check --config, menu, zone and destination. See docs/quiet-liff.md');process.exitCode=2;
});
module.exports={readJob,unlocked,existingProfile,quiet,inspect,classify,passed,clicks,executable,monitor};
