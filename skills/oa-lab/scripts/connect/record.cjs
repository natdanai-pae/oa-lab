'use strict';
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {APP} = require('../runner/offline.cjs');

// Serialized into the QA tab, also rechecked on replay in case the page changed.
function allowedTarget(node, action) {
  if (!(node instanceof HTMLElement) || node.closest('[data-oa-lab-private],[data-oa-private],[hidden],[inert],:disabled,[aria-disabled=true],[contenteditable]')) return false;
  const attrs = ['id','name','data-testid','autocomplete','placeholder','aria-label'].map(a=>node.getAttribute(a));
  const labels = Array.from(node.labels || [], l=>l.textContent);
  if (/pass(word|code)?|pwd|secret|token|api[-_ ]?key|auth|otp|one.time|pin(?:code|number|\b)|credit|card|cc-|cvv|cvc|phone|email|รหัส|เลขบัตร|เบอร์โทร|โทเคน/i.test([...attrs,...labels].join(' '))) return false;
  if (action==='fill') return node.matches('textarea,input') && ['text','search','textarea'].includes(node.type) && !node.readOnly;
  if (node.matches('button,input[type=submit]') && node.form && node.type==='submit') {
    if (new URL(node.getAttribute('formaction') || node.form.action,location.href).origin!==location.origin) return false;
    if (node.form.querySelector('input[type=password],input[type=file]')) return false;
  }
  if (node.matches('a[href]')) return !node.hasAttribute('download') && node.origin===location.origin && (!node.target || node.target==='_self');
  return node.matches('button,input[type=button],input[type=submit],[role=button]:not(input):not(a)');
}
function installCapture(allowed, app, nonce, guard) {
  if (location.origin!==app || self!==top) return;
  const capture = window.oaCapture;
  const send = step => capture(nonce,step);
  const controller = new AbortController();
  const opts = {capture:true,signal:controller.signal};
  function selector(node) {
    for (const name of ['id','data-testid','name']) {
      const v = node.getAttribute(name);
      if (!/^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/.test(v || '')) continue;
      const css = name==='id' ? '#'+v : '['+name+'="'+v+'"]';
      if (document.querySelectorAll(css).length===1) return css;
    }
    const parts=[];
    while (node && node!==document.body) {
      const index=Array.from(node.parentElement.children).filter(n=>n.localName===node.localName).indexOf(node)+1;
      parts.unshift(node.localName+':nth-of-type('+index+')');
      node=node.parentElement;
    }
    return 'body>'+parts.join('>');
  }
  // Keep unfinished typing in the tab until change, click or stop.
  let pending;
  function flush() {
    const node=pending;
    pending=null;
    if (node?.isConnected && !(guard && node.matches(guard.field)) && allowed(node,'fill')) return send({action:'fill',selector:selector(node),value:node.value});
  }
  addEventListener('input',e=>{
    if (e.isTrusted && !(guard && e.target.matches?.(guard.field)) && allowed(e.target,'fill')) pending=e.target;
  },opts);
  addEventListener('change',e=>{ if (e.isTrusted && pending===e.target) flush(); },opts);
  addEventListener('click',e=>{
    if (!e.isTrusted || e.button!==0 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    flush();
    const node=e.target.closest?.('button,a[href],[role=button],input');
    if (node && !(guard && node.matches(guard.choice)) && allowed(node,'click')) send({action:'click',selector:selector(node)});
  },opts);
  window.oaEndCapture=()=>{controller.abort();return flush();};
}
const selectorPattern=/^(?:#[A-Za-z_][\w-]{0,63}|\[(?:name|data-testid)="[A-Za-z_][\w-]{0,63}"\]|body(?:>[a-z][a-z0-9-]*:nth-of-type\([1-9]\d*\)){1,20})$/;
function validateSteps(steps=[]) {
  assert(Array.isArray(steps) && steps.length<=100,'ใช้ได้สูงสุด 100 ขั้นตอน');
  for (const s of steps) {
    assert(s && ['click','fill'].includes(s.action) && typeof s.selector==='string' &&
      s.selector.length<=512 && selectorPattern.test(s.selector) && !/pass|pwd|secret|token|api[-_]?key|otp|auth|pin(?:code|number|\b)|credit|card|cvv|cvc/i.test(s.selector) &&
      Object.keys(s).length===(s.action==='click'?2:3), 'ขั้นตอนหรือปุ่มที่บันทึกไม่รองรับ');
    if (s.action==='fill') assert(typeof s.value==='string' && s.value.length<=500 &&
      !/Bearer\s|password|secret|token|api[-_ ]?key|eyJ[\w-]{8,}\.|[\w-]{32,}|(?:\d[ -]?){9}|\{\{/i.test(s.value),
      'ข้ามข้อความยาวหรืออาจเป็นความลับ โปรดใช้ข้อมูลจำลอง');
  }
  return steps;
}
async function record(page, active, publish, guard) {
  const steps=[], nonce=randomUUID();
  let enabled=true, skipped=0;
  await page.exposeBinding('oaCapture',({frame},key,step)=>{
    if (key!==nonce || !enabled || !active() || frame!==page.mainFrame() || new URL(frame.url()).origin!==APP) return;
    const last=steps.at(-1);
    if (step?.action==='fill' && last?.action==='fill' && last.selector===step.selector) steps.pop();
    try {
      validateSteps([...steps,step]);
      steps.push(step);
    } catch { skipped++; }
    return publish({steps,skipped});
  });
  await page.addInitScript({content:'('+installCapture+')('+allowedTarget+','+JSON.stringify(APP)+','+JSON.stringify(nonce)+','+JSON.stringify(guard||null)+')'});
  return async ()=>{
    await page.evaluate(()=>window.oaEndCapture?.()).catch(()=>{});
    enabled=false;
    return {steps,skipped};
  };
}
async function playStep(page,step,expand) {
  validateSteps([step]);
  const target=page.locator(step.selector);
  await target.waitFor({state:'visible'});
  assert(new URL(page.url()).origin===APP && await target.evaluate(allowedTarget,step.action),'เป้าหมายไม่ปลอดภัยหรือเปลี่ยนชนิด');
  if (step.action==='fill') await target.fill(expand(step.value));
  else await target.tap();
}
module.exports={record,validateSteps,playStep};
