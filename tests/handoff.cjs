'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {createService} = require('../runner/handoff.cjs');

const scope = {visit:'current',item:'summary',channel:'line'};
const a = createService(), b = createService();
assert.equal(a.act('signer','claim'), 'invalid');
assert.equal(a.act('signer','issue'), 'denied');
assert.equal(a.act('staff','issue'), 'issued');
assert.equal(b.act('staff','issue'), 'issued');
const initial = a.transfer();
assert(initial && initial !== b.transfer());
assert.equal(b.act('signer','claim',null,initial),'invalid');
assert.equal(a.act('signer','claim',null,Symbol()),'invalid');
assert.equal(a.act('staff','issue'),'issued');
assert.equal(a.act('signer','claim',null,initial),'invalid');
assert.deepEqual(a.read('signer').events,[]);
const fresh = a.transfer();
assert.equal(a.act('other','claim',null,fresh),'denied');
assert.equal(a.act('signer','claim',null,fresh),'claimed');
assert.equal(a.transfer(),null);
assert.equal(a.act('signer','claim',null,fresh),'invalid');
assert.equal(a.act('staff','issue'),'denied');
assert.equal(a.act('staff','attach',true),'denied');
assert.equal(a.act('signer','attach','true'),'badProof');
assert.equal(a.act('signer','sign'),'denied');
assert.equal(a.act('staff','send',scope),'denied');
assert.equal(a.act('signer','attach',true),'attached');
assert.equal(a.act('staff','sign'),'denied');
assert.equal(a.act('signer','sign'),'signed');
assert.equal(a.act('signer','sign'),'denied');
assert.equal(a.act('staff','resend',scope),'missing');
for (const input of [null,{}, {...scope,channel:'mail'}, {...scope,item:'__proto__'}, {...scope,visit:['current']}]) {
  assert.equal(a.act('staff','send',input),'denied');
}
assert.equal(a.act('staff','send',scope),'sent');
assert.equal(a.act('staff','open',scope),'denied');
assert.equal(a.act('signer','send',scope),'denied');
assert.equal(a.act('signer','open',{...scope,channel:'email'}),'missing');
assert.equal(a.act('signer','open',scope),'opened');
const first = a.read('staff').rows[0].first;
assert.equal(a.act('staff','resend',scope),'resent');
assert.equal(a.act('signer','open',scope),'opened');
const staff = a.read('staff');
assert.equal(staff.rows[0].first,first);
assert(staff.rows[0].last > first);
assert.deepEqual(staff.rows,a.read('signer').rows);
assert.deepEqual(staff.events,a.read('signer').events);
assert.deepEqual(a.read('other'),{role:'other',rows:[],events:[]});
assert.equal(a.act('other','open',scope),'denied');
assert.deepEqual(a.read('staff'),staff);
staff.rows[0].first = null;
assert.equal(a.read('staff').rows[0].first,first);
assert.equal(b.read('staff').rows.length,0);

const scratch = fs.mkdtempSync(path.join(os.tmpdir(),'oa-handoff-'));
try {
  const out = path.join(scratch,'run');
  const cli = (...args) => spawnSync(process.execPath,[path.join(__dirname,'../runner/handoff.cjs'),...args],
    {encoding:'utf8',timeout:60000});
  assert.equal(cli().status,2);
  const result = cli(out);
  assert.equal(result.status,0,result.stderr);
  const load = file => fs.readFileSync(path.join(out,file),'utf8');
  const json = load('report.json'), html = load('report.html'), report = JSON.parse(json);
  assert.equal(report.mode,'offline-synthetic');
  assert.deepEqual(report.levels,{mock:'pass',qaApi:'pending',device:'pending'});
  assert.equal(report.failed,0);
  assert.equal(report.total,14);
  assert.equal(report.passed,report.total);
  assert.equal(report.checks.length,report.total);
  assert(report.checks.every(check => check.passed && html.includes(check.label)));
  assert.equal(report.rows.length,4);
  assert.equal(report.events.length,15);
  assert.equal(report.images.length,3);
  assert.doesNotMatch(json + html + result.stdout + result.stderr,
    /https?:\/\/|(?:token|secret|password|authorization|userId|documentId|sample\.txt|synthetic-only)|[\w.-]+@[\w.-]+/i);
  if (process.platform !== 'win32') assert.equal(fs.statSync(out).mode & 0o077,0);
  for (const file of ['staff.png','signer.png','blocked.png']) {
    assert(html.includes('src="' + file + '"'));
    const png = fs.readFileSync(path.join(out,file));
    assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16),file === 'staff.png' ? 780 : 390);
  }
  assert.equal(cli(out).status,2);
  assert.equal(load('report.json'),json);
  assert.equal(load('report.html'),html);
  console.log('Offline handoff service + Chrome 14/14 + private fresh reports passed');
} finally {
  fs.rmSync(scratch,{recursive:true,force:true});
}
