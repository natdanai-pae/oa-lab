'use strict';
const assert=require('node:assert/strict');

// A negative control is declared *before* execution. Never classify failures
// from project names, free-form error text, HTTP status alone or a timeout.
function validate(project) {
  const target=project.expectFailure;
  if(target===undefined)return;
  assert(target && typeof target==='object' && !Array.isArray(target) &&
    Object.keys(target).sort().join(',')==='action,code,step' &&
    Number.isSafeInteger(target.step) && target.step>=1 &&
    typeof target.action==='string' && target.action.length>0 &&
    typeof target.code==='string' && /^[a-z][a-z0-9_]{1,49}$/.test(target.code) &&
    target.action===(target.step===1?'open':project.steps[target.step-2]?.action) &&
    (target.step===1)===target.code.startsWith('config_'),
    'ระบุ expectFailure ให้ตรงกับขั้นตอน คำสั่ง และรหัสปัญหาที่ต้องการตรวจ');
}

function detected(item) {
  const c=item.control;
  if(!c || c.status!=='detected' || item.passed!==false || item.errors?.length!==1 ||
    c.step!==item.failedStep || !Number.isSafeInteger(c.step) || c.step<1 || typeof c.code!=='string' || !c.code)return false;
  const step=item.steps?.[c.step-1];
  if(!step || step.passed!==false || step.failureCode!==c.code || step.action!==c.action)return false;
  if(item.failureKind==='configuration')return c.step===1 && c.action==='open' && c.code.startsWith('config_');
  return c.step>1 && !item.failureKind && item.liffStartup?.state==='ready';
}
function classify(item,target) {
  if(!target)return;
  item.control={...target,status:'detected'};
  if(item.passed){
    // The deliberate fault escaped detection. Never count a clean run here as a pass.
    item.control.status='missed';
    item.passed=false;
    item.failedStep=target.step;
    const step=item.steps[target.step-1];
    step.passed=false;
    step.error='ไม่พบปัญหาที่กำหนดไว้ในกรณีควบคุม';
    item.errors.push(step.error);
  }else if(!detected(item)){
    item.control.status='mismatch';
  }
}
function summary(report) {
  const counts={total:0,detected:0,missed:0,mismatch:0};
  for(const item of report.results){
    if(!item.control)continue;
    counts.total++;
    counts[detected(item)?'detected':item.control.status==='missed'?'missed':'mismatch']++;
  }
  return counts;
}
module.exports={validate,detected,classify,summary};
