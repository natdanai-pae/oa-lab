'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const APP = 'https://app.invalid';
const args = ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND',
  '--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=<-loopback>',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'];
const profiles = {ios:'iPhone 13', android:'Pixel 7'};
const assets = /\.(html?|m?js|css|png|jpe?g|ico|webp|avif|gif|svg|woff2?|ttf|otf|json|wasm|mp3|mp4|ogg|webm|webmanifest)$/i;
function identity(id, user, platform) {
  const userId = 'U' + createHash('sha256').update(JSON.stringify([id,user.id])).digest('hex').slice(0,32);
  const profile = {userId, displayName:user.displayName};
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
function installMock({app, liffId, profile, platform, loggedIn=true}) {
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
    get id() { return ready ? liffId : undefined; },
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
function fixtures(list=[], expand) {
  assert(Array.isArray(list),'ตั้งค่า API เป็น JSON แบบรายการ [...]');
  const table = new Map();
  for (const row of list) {
    const method = String(row?.method||'GET').toUpperCase();
    assert(/^(GET|POST|PUT|PATCH|DELETE)$/.test(method),'ตรวจ method ของ API');
    const raw = expand(String(row.path||''));
    assert(/^(?:\/(?!\/)|https:\/\/)/.test(raw) && !/[?#\\]/.test(raw), 'ระบุ path โดยไม่ใส่ query เช่น /api/items');
    const url = new URL(raw, APP);
    assert(url.protocol==='https:' && !url.username && !url.password, 'รองรับ HTTPS หรือ path ในเว็บ');
    const key = method+' '+url.origin+url.pathname;
    assert(!table.has(key),'API ซ้ำ ให้ใส่ลำดับใน responses');
    const items = row.responses ?? [row];
    assert(Array.isArray(items) && items.length,'ระบุคำตอบของ API');
    const replies = items.map(item=>{
      const status = item.status ?? 200;
      assert(Number.isInteger(status) && status>=200 && status<=599 && (status<300 || status>=400), 'status ต้องเป็น 2xx, 4xx หรือ 5xx');
      assert(status===204 || status===205 || Object.hasOwn(item,'json'), 'ใส่ json สำหรับคำตอบ API');
      return {status,body:[204,205].includes(status)?'':JSON.stringify(expandJson(item.json,expand))};
    });
    table.set(key, replies);
  }
  return (method,url) => {
    const replies = table.get(method+' '+url.origin+url.pathname);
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
      onFixture({method,path,status:response.status});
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
module.exports = {APP,args,profiles,assets,identity,launchTarget,installMock,fixtures,intercept};
