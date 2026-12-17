#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {launchTarget, identity, profiles, displayFields, resolveDisplay, fixtures} = require('../runner/offline.cjs');

const {validateSteps} = require('./record.cjs');
const {createHash} = require('node:crypto');
const {validateGuard}=require('./guard.cjs');
const fields = ['guard','steps', 'uri', 'endpointPath', 'displayName', 'loggedIn', 'platform', ...displayFields, 'fixtures', 'expectedText'];

function readPreset(file, number, dir) {
  const info = fs.statSync(file);
  assert(info.isFile() && info.size <= 5 * 1024 * 1024, 'เลือกไฟล์ตั้งค่า JSON ขนาดไม่เกิน 5 MB');
  let saved;
  try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (e instanceof SyntaxError) throw Error('รูปแบบ JSON ไม่ถูกต้อง'); throw e; }
  assert(saved && typeof saved === 'object' && !Array.isArray(saved) &&
    Object.keys(saved).every(k => fields.includes(k)), 'ใช้เฉพาะช่องตั้งค่าจากหน้า OA Lab');
  const guard=saved.guard===undefined ? undefined : validateGuard(saved.guard);
  assert(typeof saved.expectedText === 'string' && (saved.expectedText.trim() || guard),
    'กรอกข้อความที่คาดว่าจะเห็น (expectedText) ก่อนบันทึกการตั้งค่า');
  assert(typeof saved.displayName === 'string' && saved.displayName.trim(), 'ระบุชื่อบัญชีจำลอง');
  assert(typeof saved.uri === 'string' && typeof saved.endpointPath === 'string', 'ตรวจลิงก์ LIFF และเส้นทางเริ่มต้น');
  const {loggedIn, platform} = saved;
  assert(typeof loggedIn === 'boolean' && typeof platform === 'string' && Object.hasOwn(profiles, platform),
    'ตรวจสถานะเข้าระบบและเลือก ios หรือ android');
  assert(platform==='ios'||saved.iosDevice===undefined,'ตั้งรุ่น iPhone ได้เฉพาะ iOS');
  assert(platform==='android'||saved.androidDevice===undefined,'ตั้งรุ่น Android ได้เฉพาะ Android');
  resolveDisplay(require('playwright').devices,platform,saved);
  const display=Object.fromEntries(displayFields.filter(k=>Object.hasOwn(saved,k)).map(k=>[k,saved[k]]));
  const uri = saved.uri.trim(), endpointPath = saved.endpointPath.trim() || '/';
  const {liffId} = launchTarget(uri, endpointPath);
  const displayName = saved.displayName.trim();
  const user = {id:displayName, displayName};
  const {expand} = identity(liffId, user, platform);
  const value = saved.expectedText.trim();
  expand(value);
  assert(Array.isArray(saved.fixtures), 'ตั้งค่า API เป็นรายการ JSON หรือ []');
  fixtures(saved.fixtures, expand);

  const recorded=validateSteps(saved.steps);
  // A named autosave has an immutable revision filename. Compare revisions by project name.
  const basename=path.basename(file);
  const revision=/^project-([a-z0-9ก-๙_-]{1,40})[.]\d{13}-[a-f0-9-]{36}[.]json$/.exec(basename);
  const key=revision ? 'project:'+revision[1] : basename;
  // Saved settings are data only. The CLI owns the web root and the assertion.
  return {
    id:'preset-' + createHash('sha256').update(key).digest('hex').slice(0,16), dir, liffId, identityId:liffId, endpointPath,
    menu:{type:'uri', label:path.basename(file), uri},
    users:[user], platforms:[platform], ...display, loggedIn, fixtures:saved.fixtures,
    recorded:Boolean(recorded.length), ...(guard ? {guard} : {}),
    steps:[...recorded,...(guard?[{action:'expectRetained'}]:[]),...(value?[{action:'expectContainsText',value}]:[])]
  };
}

function readSuite(web, files) {
  assert(web && files.length, 'ใช้ node connect/replay.cjs <web-dir> <settings.json> [settings2.json ...]');
  const root = fs.realpathSync(web);
  assert(fs.statSync(root).isDirectory() && path.basename(root), 'เลือกโฟลเดอร์เว็บที่มี index.html');
  const projects = files.map((file, i) => {
    try { return readPreset(file, i + 1, path.basename(root)); }
    catch (e) { throw Error(path.basename(file) + ' · ' + e.message); }
  });
  assert(new Set(projects.map(p=>p.id)).size===projects.length,'ชื่อชุดทดสอบซ้ำกัน ใช้โครงการละหนึ่งรุ่นต่อรอบ');
  const users = [...new Map(projects.map(p => [p.users[0].id, p.users[0]])).values()];
  const platforms = [...new Set(projects.map(p => p.platforms[0]))];
  return {manifest:{projects,users,platforms},sourceDir:path.dirname(root)};
}

async function main([web,...files]) {
  const {manifest,sourceDir}=readSuite(web,files);
  const output = path.resolve('oa-run-' + Date.now());
  const {runSuite} = require('../runner/run.cjs');
  const report = await runSuite(manifest, sourceDir, output);
  if (report.passed !== report.total || report.total !== manifest.projects.length || report.comparison?.missing>0) process.exitCode = 1;
}

module.exports={readPreset,readSuite};
if (require.main===module) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
