'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const APP = 'https://app.invalid';
const args = ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND',
  '--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=<-loopback>',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'];
const profiles = {ios:'iPhone 17 Pro', android:'Pixel 7'};
const iosModels = [profiles.ios, 'iPhone 17 Pro Max', 'iPhone 17e', 'iPhone 16', 'iPhone 16 Pro', 'iPhone 16 Pro Max', 'iPhone SE (3rd gen)'];
const androidModels = [profiles.android, 'Pixel 9', 'Pixel 9 Pro', 'Pixel 10', 'Galaxy A55'];
const displayFields = ['iosDevice','androidDevice','viewportMode','liffInset','customViewport'];
function deviceName(platform,iosDevice,androidDevice) {
  assert(typeof platform==='string' && Object.hasOwn(profiles,platform),'เลือกระบบที่รองรับ');
  assert(iosDevice===undefined || iosModels.includes(iosDevice),'เลือกรุ่น iPhone ที่รองรับ');
  assert(androidDevice===undefined || androidModels.includes(androidDevice),'เลือกรุ่น Android ที่รองรับ');
  return (platform==='ios' ? iosDevice : androidDevice) ?? profiles[platform];
}

// Settings only control the display. Never pass user options through to Playwright.
function resolveDisplay(devices,platform,settings={}) {
  const {iosDevice,androidDevice,viewportMode:mode='browser',liffInset,customViewport}=settings;
  const name=deviceName(platform,iosDevice,androidDevice);
  const preset=devices[name];
  assert(preset,'ไม่พบโปรไฟล์อุปกรณ์นี้ใน Playwright');
  assert(['browser','full','liff','responsive'].includes(mode),'เลือกโหมดแสดงผลที่รองรับ');
  assert(mode==='liff' || liffInset===undefined,'ตั้งความสูงแถบ LINE ได้เฉพาะโหมด LINE LIFF');
  assert(mode==='responsive' || customViewport===undefined,'กำหนดขนาดเองได้เฉพาะโหมด Responsive');
  const {defaultBrowserType,...device}=preset;
  // Some presets (SE and Galaxy A55) only provide one set of dimensions.
  let screen={...(preset.screen ?? preset.viewport)};
  let viewport={...preset.viewport};
  if(mode==='full') viewport={...screen};
  if(mode==='liff') {
    // Adjustable estimate from a 440 x 956 reference capture, not an iOS API value.
    const height=liffInset===undefined ? 106 : liffInset;
    assert(Number.isInteger(height) && height>=0 && height<=300,'กำหนดความสูงแถบ LINE เป็นจำนวนเต็ม 0 ถึง 300 px');
    viewport={width:screen.width,height:screen.height-height};
  }
  if(mode==='responsive') {
    assert(customViewport && typeof customViewport==='object' && !Array.isArray(customViewport) &&
      Object.keys(customViewport).length===2 && ['width','height'].every(k=>Object.hasOwn(customViewport,k) &&
        Number.isInteger(customViewport[k]) && customViewport[k]>=200 && customViewport[k]<=2048),
      'กำหนดความกว้างและความสูง Responsive เป็นจำนวนเต็ม 200 ถึง 2048 px');
    screen={...customViewport};
    viewport={...screen};
    device.deviceScaleFactor=1;
  }
  device.screen=screen;
  device.viewport=viewport;
  return {name,platform,screen,viewport,mode,inset:screen.height-viewport.height,device};
}
const assets = /\.(html?|m?js|css|png|jpe?g|ico|webp|avif|gif|svg|woff2?|ttf|otf|json|wasm|mp3|mp4|ogg|webm|webmanifest)$/i;
function identity(id, user, platform) {
  const userId = 'U' + createHash('sha256').update(JSON.stringify([id,user.id])).digest('hex').slice(0,32);
  const profile = {userId, displayName:user.displayName};
  for (const field of ['role','branch']) {
    if (user[field]===undefined) continue;
    assert(typeof user[field]==='string' && user[field].trim() && user[field].length<=100,
      'ระบุบทบาทและสาขาเป็นข้อความสมมติ');
    profile[field]=user[field];
  }
  const values = {...profile, id:user.id, platform};
  const expand = value => value.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    assert(Object.hasOwn(values,key), 'ตัวแปรไม่ถูกต้อง ' + key);
    return values[key];
  });
  return {profile,expand};
}
function launchTarget(uri, base='/', expectedId) {
  const url = new URL(uri);
  const [,liffId,...rest] = url.pathname.split('/');
  assert(url.origin==='https://liff.line.me' && !url.username && !url.password &&
    /^[a-zA-Z0-9_-]+$/.test(liffId || '') && (expectedId===undefined || liffId===expectedId),
    'ปุ่มเปิดผิด LIFF ID หรือ URL ไม่ถูกต้อง');
  assert(typeof base==='string' && /^\/(?:[a-zA-Z0-9_~-]+\/)*[a-zA-Z0-9_~-]*$/.test(base),
    'endpointPath ต้องเป็น path ในเว็บ เช่น /entry');
  const entry = rest.length ? base.replace(/\/$/,'') + '/' + rest.join('/') : base;
  return {liffId, target:APP + entry + url.search + url.hash};
}
function installMock({app, liffId, profile, platform, loggedIn=true, loginOutcome='success', sessionKey=''}) {
  if (location.origin !== app || self !== top) return;
  const log = (type, value) => window.recordMock({type, value});
  if (!['success','cancel'].includes(loginOutcome)) throw Error('ระบุ loginOutcome เป็น success หรือ cancel');
  // This function runs inside the QA tab. Scope mock auth to this tab, account and suite.
  const key='oa-lab.auth.'+JSON.stringify([sessionKey,liffId,profile.userId,profile.role,profile.branch]);
  const stored=sessionStorage.getItem(key);
  if (stored!==null) loggedIn=stored==='yes';
  const setLogin=value=>{
    loggedIn=value;
    sessionStorage.setItem(key,value?'yes':'no');
  };
  // A restored back/forward cache entry must not display the old account's data.
  addEventListener('pageshow',event=>{if(event.persisted) location.reload();});
  window.__oaExpire = () => {
    setLogin(false);
    void log('expire');
    location.reload();
  };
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
    get id() { return ready ? liffId : undefined; },
    login({redirectUri=location.href}={}) {
      if (typeof redirectUri!=='string' || !redirectUri.trim()) throw Error('ตรวจลิงก์กลับหลังเข้าสู่ระบบ');
      const target=new URL(redirectUri,location.href);
      if (target.origin!==app || target.protocol!=='https:' || target.username || target.password) {
        throw Error('ลิงก์กลับต้องอยู่ในเว็บทดสอบเดียวกัน');
      }
      if (loggedIn) return;
      if (loginOutcome==='cancel') {
        void log('login','cancel');
        return false;
      }
      setLogin(true);
      void log('login','success');
      // Force a document reload even when the redirect contains the same fragment.
      history.replaceState(null,'',target.href);
      location.reload();
    },
    logout() {
      setLogin(false);
      void log('logout');
    },
    async getProfile() {
      requireReady();
      if (!loggedIn) throw Error('บัญชีจำลองยังไม่ได้เข้าสู่ระบบ');
      await log('profile', profile.userId);
      return {...profile};
    },
    getContext() { requireReady(); return {type:'utou', userId:loggedIn ? profile.userId : undefined}; },
    getAccessToken() { requireReady(); return loggedIn ? 'oa-lab-dummy-'+profile.userId : null; },
    isInClient: () => true, isLoggedIn: () => loggedIn,
    getOS: () => platform, getLanguage: () => 'th', getVersion: () => '2.99.0-mock',
    async sendMessages(messages) {
      requireReady();
      if (!loggedIn) throw Error('บัญชีจำลองยังไม่ได้เข้าสู่ระบบ');
      if (!Array.isArray(messages) || !messages.length) throw Error('ต้องระบุข้อความทดสอบ');
      await log('sent', messages);
    },
    closeWindow() { requireReady(); void log('close'); }
  };
}
function expandJson(value, expand) {
  if (typeof value === 'string') return expand(value);
  if (Array.isArray(value)) return value.map(x=>expandJson(x,expand));
  if (value && typeof value==='object') return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,expandJson(v,expand)]));
  return value;
}
// State lives only for a single browser context. No fall-through to a live API.
function queryKey(url) {
  const query=new URLSearchParams(url.search);
  query.sort();
  return query.toString();
}
function fixtures(list=[], expand, user={}) {
  assert(Array.isArray(list),'ตั้งค่า API เป็น JSON แบบรายการ [...]');
  const table = new Map();
  for (const row of list) {
    const method = String(row?.method||'GET').toUpperCase();
    assert(/^(GET|POST|PUT|PATCH|DELETE)$/.test(method),'ตรวจ method ของ API');
    const raw = expand(String(row.path||''));
    assert(/^(?:\/(?!\/)|https:\/\/)/.test(raw) && !/[#\\\u0000-\u001f]/.test(raw),
      'ระบุ path เช่น /api/items?branch=A');
    const url = new URL(raw, APP);
    assert(url.protocol==='https:' && !url.username && !url.password, 'รองรับ HTTPS หรือ path ในเว็บ');
    const key = method+' '+url.origin+url.pathname;
    const when=row.when===undefined ? {} : row.when;
    assert(when && typeof when==='object' && !Array.isArray(when) && Object.entries(when).every(([name,value])=>
      ['user','role','branch'].includes(name) && typeof value==='string' && value.trim()),
      'when ใช้ user, role หรือ branch เป็นข้อความ');
    const query=queryKey(url);
    if (!table.has(key)) table.set(key,new Map());
    const routes=table.get(key);
    if (!routes.has(query)) routes.set(query,[]);
    const candidates=routes.get(query);
    const tags=['user','role','branch'].map(name=>when[name]??null);
    const selector=JSON.stringify(tags);
    assert(!candidates.some(c=>c.selector===selector),'API ซ้ำ ให้ใส่ลำดับใน responses');
    const matches=Object.entries(when).every(([name,value])=>user[name==='user'?'id':name]===value);
    assert(!matches || !candidates.some(c=>c.matches),'เงื่อนไข API ซ้อนกันสำหรับผู้ใช้ทดสอบนี้');
    const items = row.responses ?? [row];
    assert(Array.isArray(items) && items.length,'ระบุคำตอบของ API');
    const replies = items.map(item=>{
      const status = item.status ?? 200;
      assert(Number.isInteger(status) && status>=200 && status<=599 && (status<300 || status>=400), 'status ต้องเป็น 2xx, 4xx หรือ 5xx');
      assert(status===204 || status===205 || Object.hasOwn(item,'json'), 'ใส่ json สำหรับคำตอบ API');
      return {status,body:[204,205].includes(status)?'':JSON.stringify(expandJson(item.json,expand))};
    });
    candidates.push({selector,matches,replies});
  }
  return (method,url) => {
    const routes=table.get(method+' '+url.origin+url.pathname);
    if (!routes) return;
    // A bare v0.4 fixture alone still accepts arbitrary queries. Once any query is
    // explicitly modelled on this endpoint, only exact parameters can match.
    const query=routes.size===1 && routes.has('') ? '' : queryKey(url);
    const replies=routes.get(query)?.find(c=>c.matches)?.replies;
    if (replies) return replies.length>1 ? replies.shift() : replies[0];
  };
}
async function intercept(route, options) {
  const {lookup, onFixture, file, missing, blocked} = options;
  const req=route.request(), u=new URL(req.url()), method=req.method(), type=req.resourceType();
  const path=(u.origin===APP?'':u.origin)+u.pathname;
  if (type==='xhr' || type==='fetch') {
    const response=lookup(method,u);
    if (response) {
      onFixture({method,path:path+u.search,status:response.status});
      return route.fulfill({...response,contentType:'application/json; charset=utf-8',
        headers:{'access-control-allow-origin':APP,'access-control-allow-credentials':'true'}});
    }
  }
  if (method==='GET') {
    if (u.origin==='https://static.line-scdn.net' && /^\/liff\/edge\/[^/]+\/sdk\.js$/.test(u.pathname) && type==='script')
      return route.fulfill({contentType:'application/javascript',body:'/* OA Lab offline mock */'});
    if (u.origin===APP) {
      const asset = file(u.pathname) || (type==='document' && file('/index.html'));
      if (asset) return route.fulfill(asset);
      if (u.pathname==='/favicon.ico') return route.fulfill({status:204});
    }
  }
  if (['fetch','xhr'].includes(type) && /^(GET|POST|PUT|PATCH|DELETE)$/.test(method) && u.protocol==='https:') {
    missing({method,path});
    return route.fulfill({status:501,contentType:'application/json',body:'{"error":"OA Lab missing fixture"}',
      headers:{'access-control-allow-origin':APP,'access-control-allow-credentials':'true'}});
  }
  blocked('ปิดกั้น '+method+' '+path);
  return route.abort();
}
// A hint only. Minification and custom SDK wrappers can erase all markers.
// Inspect only files served from this QA build, never include their source in a report.
function sdkProbe(){
  let possible=false;
  const scanned=new Set();
  return {
    inspect(name,body) {
      if(possible || scanned.has(name) || !/\.(?:m?js|html?)$/i.test(name)) return;
      scanned.add(name);
      const source=body().toString('utf8');
      possible=/@line\/liff(?![a-z])/i.test(source) ||
        (/liff\.state|liff\.referrer|LIFF_STORE/.test(source) && /api\.line\.me|access\.line\.me/.test(source));
    },
    status(ready,wrongId=false){
      if(wrongId) return {state:'wrong-id',hint:'ตรวจ LIFF ID ของปุ่มและของเว็บ QA ให้ตรงกัน'};
      if(ready) return {state:'ready'};
      return {state:'not-initialized',possibleBundledSDK:possible,
        hint:(possible?'พบร่องรอยว่าเว็บอาจรวม SDK ไว้ในไฟล์ build · ':'')+
        'ยังไม่พบ liff.init() ที่สำเร็จ ตรวจการเรียก window.liff และสร้าง QA build จากซอร์สรุ่นเดียวกัน ถ้าใช้ Vite ให้ตั้ง alias ของ @line/liff ตาม connect/VITE.md'};
    }
  };
}
module.exports = {deviceName,iosModels,androidModels,displayFields,resolveDisplay,sdkProbe,APP,args,profiles,assets,identity,launchTarget,installMock,fixtures,intercept};
