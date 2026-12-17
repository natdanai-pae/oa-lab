'use strict';
const control=require('./control.cjs');
// Only human observations may populate non-simulation rows. Never infer a later
// LINE stage (or acceptance) from an HTTP response or from the mock event log.
const stages = {
  pressed:'กดส่ง', accepted:'LINE รับคำขอ', visible:'ปรากฏในแชต',
  read:'เปิดอ่าน', unique:'ไม่มีข้อความซ้ำ'
};
const fields={qaApi:'API ของระบบ QA',...stages,device:'บนมือถือจริง'};
const names={simulation:'จำลองในเครื่อง',qaApi:'API ของระบบ QA',line:'LINE จริง',device:'บนมือถือจริง'};
const labels={verified:'ผ่าน',failed:'ไม่ผ่าน',pending:'รอตรวจ'};
const keys=Object.keys(fields);
const schema='oa-lab.observations/1';
function validTime(value) {
  if(typeof value!=='string' ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(value)) return false;
  const date=Date.parse(value), day=value.slice(0,10);
  return Number.isFinite(date) && date<=Date.now() && new Date(day+'T00:00:00Z').toISOString().startsWith(day);
}
function valid(row) {
  return row && typeof row==='object' && !Array.isArray(row) &&
    Object.keys(row).length===3 && ['status','reference','checkedAt'].every(k=>Object.hasOwn(row,k)) &&
    typeof row.status==='string' && Object.hasOwn(labels,row.status) &&
    (row.status==='pending' ? row.reference==='' && row.checkedAt==='' :
      typeof row.reference==='string' && /^[A-Za-z][A-Za-z0-9_-]{1,31}$/.test(row.reference) && validTime(row.checkedAt));
}
function observation(item,key) {
  const v=item.verification;
  const entry=key==='device' ? {status:v?.device,reference:v?.reference,checkedAt:v?.checkedAt} : item.observations?.[key];
  return valid(entry) ? entry : {status:'pending',reference:'',checkedAt:''};
}
function template(report,reportSha256) {
  return {schema,reportSha256,cases:report.results.map((item,i)=>({
    case:i+1,...Object.fromEntries(keys.map(k=>[k,observation(item,k)]))
  }))};
}
function status(item) {
  const values=Object.keys(stages).map(k=>observation(item,k).status);
  const line=values.includes('failed')?'failed':values.every(v=>v==='verified')?'verified':'pending';
  return {simulation:control.detected(item)?'detected':item.passed===true?'verified':'failed',qaApi:observation(item,'qaApi').status,line,
    device:observation(item,'device').status};
}
function summary(report) {
  const rows=Object.fromEntries(Object.keys(names).map(key=>[key,{verified:0,failed:0,pending:0}]));
  for(const item of report.results) for(const [key,value] of Object.entries(status(item))) rows[key][value]=(rows[key][value]||0)+1;
  return rows;
}
module.exports={stages,fields,names,labels,keys,schema,validTime,valid,observation,template,status,summary};
