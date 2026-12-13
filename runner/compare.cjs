'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const MODE = 'Offline LIFF mock / desktop Chromium mobile profiles only';
const key = item => JSON.stringify([item.project,item.user,item.platform]);

function readBaseline(filename) {
  const data = JSON.parse(fs.readFileSync(filename,'utf8'));
  assert(data?.mode===MODE && typeof data.started==='string' && Number.isFinite(Date.parse(data.started)) &&
    Array.isArray(data.results) && data.results.length>0 && data.total===data.results.length &&
    data.passed===data.results.filter(item=>item?.passed===true).length,
    'baseline ต้องเป็น report.json แบบออฟไลน์ที่รันครบทุกกรณีและยอดตรงกัน');
  // Only retain typed case identities and verdicts. Never resolve links or interpret evidence.
  const records = new Map();
  for (const item of data.results) {
    assert(item && [item.project,item.user].every(v=>typeof v==='string' && v.trim()) &&
      ['ios','android'].includes(item.platform) && typeof item.passed==='boolean',
      'baseline มีข้อมูลกรณีไม่ครบ');
    const {project,user,platform,passed}=item;
    assert(!records.has(key(item)), 'baseline มีกรณีซ้ำ');
    records.set(key(item),{project,user,platform,passed});
  }
  return {started:new Date(data.started).toISOString(),records};
}

function compare(baseline, results) {
  if (!baseline) return null;
  const summary = {baselineStarted:baseline.started, regression:0, fixed:0, new:0, missing:0, unchanged:0, changes:[]};
  const previous = new Map(baseline.records);
  function add({project,user,platform},status,before,after) {
    summary[status]++;
    summary.changes.push({project,user,platform,status,before,after});
  }
  for (const item of results) {
    const before = previous.get(key(item))?.passed ?? null;
    const after = item.passed;
    add(item, before===null ? 'new' : before===after ? 'unchanged' : before ? 'regression' : 'fixed',before,after);
    previous.delete(key(item));
  }
  for (const item of previous.values()) add(item,'missing',item.passed,null);
  return summary;
}
module.exports = {MODE, readBaseline, compare};
