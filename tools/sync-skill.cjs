'use strict';
// Bundle only the code needed by a standalone OpenBot installation.
const fs=require('node:fs'), path=require('node:path');
const {createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'), target=path.join(root,'skills/oa-lab');
const check=process.argv.includes('--check');
function put(file,data) {
  const dest=path.join(target,file);
  if (check) {
    if (!fs.readFileSync(dest).equals(Buffer.from(data))) throw Error('Stale skill file '+file);
  } else {
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,data);
  }
}
for (const name of [
 'runner/control.cjs','runner/menu.cjs','runner/levels.cjs','runner/review.cjs','runner/device.cjs','connect/guard.cjs',
 'runner/tracking.cjs','runner/tracking/index.html','runner/tracking.json',
 'runner/dialogue.cjs','runner/dialogue/index.html','runner/dialogue.json',
 'runner/run.cjs','runner/report.cjs','runner/compare.cjs','runner/offline.cjs',
 'runner/scenario.cjs','runner/select.cjs','runner/branch/index.html','runner/consent/index.html',
 'runner/notifications/index.html','runner/branches.json','runner/consent.json','runner/notifications.json','runner/duplicate.json',
 'runner/sample.json','runner/appointment/index.html','runner/membership/index.html',
 'connect/replay.cjs','connect/record.cjs'
]) put('scripts/'+name,fs.readFileSync(path.join(root,name)));
const html=fs.readFileSync(path.join(root,'OA-Lab.html'));
put('assets/OA-Links.html',html);
const hash=createHash('sha256').update(html).digest('hex');
const prep=fs.readFileSync(path.join(target,'scripts/prepare.cjs'),'utf8');
put('scripts/prepare.cjs',prep.replace(/digest\('hex'\)==='[a-f0-9]{64}'/,"digest('hex')==='"+hash+"'"));
console.log(check?'Bundle matches':'Bundle updated',hash);
