// Verify a shared SPA shell cannot silently satisfy a wrong path or query.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oa-lab-routes-'));
try {
  const sample = require('../runner/sample.json');
  const project = sample.projects[0];
  fs.cpSync(path.join(root, 'runner', project.dir), path.join(temp, project.dir), {recursive:true});
  const make = (id, endpointPath, suffix) => ({
    ...project, id, endpointPath,
    menu: {...project.menu, uri: 'https://liff.line.me/' + project.liffId + suffix},
    steps:[{action:'expectURL', value:'/entry/booking?branch=A'}, {action:'expectVisible',selector:'#name'}]
  });
  const projects = [
    make('valid','/entry','/booking?branch=A'),
    make('wrong-path','/entry','/other?branch=A'),
    make('wrong-query','/entry','/booking?branch=B'),
    make('foreign','//external.invalid','/booking?branch=A')
  ];
  const manifest = path.join(temp,'manifest.json');
  fs.writeFileSync(manifest,JSON.stringify({users:sample.users.slice(0,1), projects}));
  const run = spawnSync(process.execPath,[path.join(root,'runner/run.cjs'),manifest,path.join(temp,'out')],{encoding:'utf8'});
  assert.equal(run.status,1,run.stderr || run.stdout);
  const {results} = JSON.parse(fs.readFileSync(path.join(temp,'out','report.json'),'utf8'));
  assert.deepEqual(results.map(x=>x.passed),[true,false,false,false],run.stdout);
  for(const index of [1,2]) assert.match(results[index].errors.join(' '),/เส้นทางไม่ตรง/);
  assert.match(results[3].errors.join(' '),/endpointPath/);
  console.log('PASS · endpoint path · 3/3 negative controls caught');
} finally {
  fs.rmSync(temp,{recursive:true,force:true});
}
