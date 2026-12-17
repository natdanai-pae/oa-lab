'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const control=require('./control.cjs');
const MODE = 'Offline LIFF mock / desktop Chromium mobile profiles only';

const WEBKIT_MODE = 'Offline LIFF mock / desktop WebKit iOS profile only';
// Order-independent participant identities. Ignore display names, screenshots,
// manual observations and other mutable evidence when matching two executions.
function participant({id,role,branch}) {
  assert(typeof id==='string' && id.trim() && [role,branch].every(value =>
    value===undefined || (typeof value==='string' && value.trim())),
    'ตรวจรหัสผู้ใช้ บทบาท และสาขา');
  return {id,role,branch};
}
function displayIdentity(item) {
  let display=item.display;
  // Reports predating display controls used the selected Playwright preset.
  // Their innerWidth can reflect the page's own layout rather than the preset.
  if(display===undefined) {
    const {devices}=require('playwright');
    if(!Object.hasOwn(devices,item.device)) return;
    const {screen,viewport}=devices[item.device];
    display={mode:'browser',screen:screen??viewport,viewport};
  }
  const size=({width,height}={})=>{
    assert([width,height].every(n=>Number.isSafeInteger(n) && n>0 && n<=2048),'ตรวจขนาดหน้าจอในรายงาน');
    return {width,height};
  };
  assert(['browser','full','liff','responsive'].includes(display?.mode),'ตรวจโหมดแสดงผลในรายงาน');
  const screen=size(display.screen),viewport=size(display.viewport);
  const inset=screen.height-viewport.height;
  assert(display.inset===undefined || display.inset===inset,'ตรวจความสูงแถบในรายงาน');
  return {mode:display.mode,screen,viewport,inset};
}
function identity(item) {
  const {project,user,platform,role,branch,actors=[]}=item;
  assert(Array.isArray(actors) && actors.every(a=>a && typeof a==='object'),
    'ข้อมูลผู้ร่วมทดสอบไม่ถูกต้อง');
  const primary=participant({id:user,role,branch});
  const group=actors.map(participant).filter(x=>JSON.stringify(x)!==JSON.stringify(primary));
  group.sort((a,b)=>a.id<b.id ? -1 : a.id>b.id ? 1 : 0);
  assert(new Set([user,...group.map(x=>x.id)]).size===group.length+1,'รหัสผู้ร่วมทดสอบซ้ำ');
  assert(item.device===undefined || (typeof item.device==='string' && item.device.trim()),'ตรวจรุ่นอุปกรณ์');
  const c=item.control;
  const target=c?{control:{step:c.step,action:c.action,code:c.code}}:{};
  return {project,user,platform,...target,device:item.device,display:displayIdentity(item),role,branch,...(group.length ? {actors:group} : {})};
}
const key = item => JSON.stringify(identity(item));

function readBaseline(filename) {
  const data = JSON.parse(fs.readFileSync(filename,'utf8'));
  assert([MODE,WEBKIT_MODE].includes(data?.mode) && typeof data.started==='string' && Number.isFinite(Date.parse(data.started)) &&
    Array.isArray(data.results) && data.results.length>0 && data.total===data.results.length &&
    data.passed===data.results.filter(item=>item?.passed===true).length,
    'baseline ต้องเป็น report.json แบบออฟไลน์ที่รันครบทุกกรณีและยอดตรงกัน');
  // Retain only case identities and offline verdicts. Prior approvals never carry over.
  const records = new Map();
  for (const item of data.results) {
    assert(item && [item.project,item.user].every(v=>typeof v==='string' && v.trim()) &&
      ['ios','android'].includes(item.platform) && typeof item.passed==='boolean',
      'baseline มีข้อมูลกรณีไม่ครบ');
    const id=identity(item);
    const signature=JSON.stringify(id);
    assert(!records.has(signature), 'baseline มีกรณีซ้ำ');
    if(item.control?.status==='detected')assert(control.detected(item),'หลักฐานกรณีควบคุมไม่ตรงกับผล');
    records.set(signature,{...id,passed:item.passed||control.detected(item)});
  }
  return {mode:data.mode,started:new Date(data.started).toISOString(),records};
}

function compare(baseline, results) {
  if (!baseline) return null;
  const summary = {baselineStarted:baseline.started, regression:0, fixed:0, new:0, missing:0, unchanged:0, changes:[]};
  const previous = new Map(baseline.records);
  function add(item,status,before,after) {
    summary[status]++;
    summary.changes.push({...identity(item),status,before,after});
  }
  for (const item of results) {
    const signature=key(item);
    const before = previous.get(signature)?.passed ?? null;
    const after = item.passed||control.detected(item);
    add(item, before===null ? 'new' : before===after ? 'unchanged' : before ? 'regression' : 'fixed',before,after);
    previous.delete(signature);
  }
  for (const item of previous.values()) add(item,'missing',item.passed,null);
  return summary;
}
module.exports = {MODE, WEBKIT_MODE, readBaseline, compare};
