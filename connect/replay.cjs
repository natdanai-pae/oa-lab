#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {launchTarget, identity, profiles, fixtures} = require('../runner/offline.cjs');

const fields = ['uri', 'endpointPath', 'displayName', 'loggedIn', 'platform', 'fixtures', 'expectedText'];

function readPreset(file, number, dir) {
  const info = fs.statSync(file);
  assert(info.isFile() && info.size <= 5 * 1024 * 1024, 'เลือกไฟล์ตั้งค่า JSON ขนาดไม่เกิน 5 MB');
  let saved;
  try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (e instanceof SyntaxError) throw Error('รูปแบบ JSON ไม่ถูกต้อง'); throw e; }
  assert(saved && typeof saved === 'object' && !Array.isArray(saved) &&
    Object.keys(saved).every(k => fields.includes(k)), 'ใช้เฉพาะช่องตั้งค่าจากหน้า OA Lab');
  assert(typeof saved.expectedText === 'string' && saved.expectedText.trim(),
    'กรอกข้อความที่คาดว่าจะเห็น (expectedText) ก่อนบันทึกการตั้งค่า');
  assert(typeof saved.displayName === 'string' && saved.displayName.trim(), 'ระบุชื่อบัญชีจำลอง');
  assert(typeof saved.uri === 'string' && typeof saved.endpointPath === 'string', 'ตรวจลิงก์ LIFF และเส้นทางเริ่มต้น');
  const {loggedIn, platform} = saved;
  assert(typeof loggedIn === 'boolean' && typeof platform === 'string' && Object.hasOwn(profiles, platform),
    'ตรวจสถานะเข้าระบบและเลือก ios หรือ android');
  const uri = saved.uri.trim(), endpointPath = saved.endpointPath.trim() || '/';
  const {liffId} = launchTarget(uri, endpointPath);
  const displayName = saved.displayName.trim();
  const user = {id:displayName, displayName};
  const {expand} = identity(liffId, user, platform);
  const value = saved.expectedText.trim();
  expand(value);
  assert(Array.isArray(saved.fixtures), 'ตั้งค่า API เป็นรายการ JSON หรือ []');
  fixtures(saved.fixtures, expand);

  // Saved settings are data only. The CLI owns the web root and the assertion.
  return {
    id:'preset-' + number, dir, liffId, identityId:liffId, endpointPath,
    menu:{type:'uri', label:path.basename(file), uri},
    users:[user], platforms:[platform], loggedIn, fixtures:saved.fixtures,
    steps:[{action:'expectContainsText', value}]
  };
}

async function main([web, ...files]) {
  assert(web && files.length, 'ใช้ node connect/replay.cjs <web-dir> <settings.json> [settings2.json ...]');
  const root = fs.realpathSync(web);
  assert(fs.statSync(root).isDirectory() && path.basename(root), 'เลือกโฟลเดอร์เว็บที่มี index.html');
  const projects = files.map((file, i) => {
    try { return readPreset(file, i + 1, path.basename(root)); }
    catch (e) { throw Error(path.basename(file) + ' · ' + e.message); }
  });
  const users = [...new Map(projects.map(p => [p.users[0].id, p.users[0]])).values()];
  const platforms = [...new Set(projects.map(p => p.platforms[0]))];
  const output = path.resolve('oa-run-' + Date.now());
  const {runSuite} = require('../runner/run.cjs');
  const report = await runSuite({projects, users, platforms}, path.dirname(root), output);
  if (report.passed !== report.total || report.total !== projects.length) process.exitCode = 1;
}

main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
