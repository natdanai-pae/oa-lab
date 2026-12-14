'use strict';
const assert=require('node:assert/strict');
// Restrict starting identities only. Participants required after a handoff
// must remain available to finish the same transaction.
function filterSuite(manifest,{branch,role,platform}={}) {
  assert(Array.isArray(manifest.projects),'ระบุ projects');
  assert(!platform||['ios','android','both'].includes(platform),'เลือก ios, android หรือ both');
  const projects=[];
  for(const project of manifest.projects) {
    const users=(project.users??manifest.users).filter(u=>(!branch||u.branch===branch)&&(!role||u.role===role));
    if(!users.length) continue;
    const platforms=platform==='both'?['ios','android']:platform?[platform]:project.platforms??manifest.platforms??['ios'];
    projects.push({...project,users,platforms});
  }
  assert(projects.length,'ไม่พบกรณีที่ตรงกับบทบาทหรือสาขาเริ่มต้น');
  return {...manifest,projects};
}
module.exports={filterSuite};
