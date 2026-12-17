'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {runSuite}=require('../runner/run.cjs');
const {filterSuite}=require('../runner/select.cjs');
const suite=require('../runner/dialogue.json');
const dest=process.argv[2]?path.resolve(process.argv[2]):fs.mkdtempSync(path.join(os.tmpdir(),'oa-dialogue-'));
if(process.argv[2]) fs.mkdirSync(dest,{mode:0o700});
const engine=process.argv[3]||'chrome';

async function test(){
  assert.equal(filterSuite(suite,{branch:'A',role:'employee'}).projects.length,2);
  assert.equal(filterSuite(suite,{branch:'B'}).projects.length,1);
  assert.equal(filterSuite(suite,{role:'manager'}).projects.length,1);
  const options={engine,baseline:null};
  const good=await runSuite(suite,path.resolve(__dirname,'../runner'),path.join(dest,'sample'),options);
  assert.equal(good.total,4);
  for(const c of good.results){
    assert(c.passed,c.project+' · '+c.errors.join(', '));
    assert(c.steps.every(step=>step.passed && step.screenshot));
    assert.equal(c.verification.device,'pending');
    assert.equal(c.acceptance,'pending');
  }
  const [access,reply,denied,delivery]=good.results;
  assert.deepEqual(access.events.filter(e=>e.type==='fixture').map(e=>e.value.status),[200,200,200,200,200,200,200,403,200,200]);
  assert.deepEqual(access.steps.filter(s=>s.action==='expectRichMenu').map(s=>[s.actor,s.richMenu.id]),[
    ['staff-a','guest'],['staff-a','staff'],['lead-a','guest'],['lead-a','manager'],
    ['staff-b','guest'],['staff-b','staff'],['staff-a','staff']
  ]);
  const taps=access.steps.filter(s=>s.action==='tapRichMenu').map(s=>s.richMenu);
  assert.deepEqual(taps.map(v=>v.area),['link','own','link','approve','link','other','own','own']);
  assert(taps.every(v=>v.touch && v.click && v.point.x>0 && v.point.y>0));
  assert.deepEqual(taps.filter(v=>v.area==='link').map(v=>v.selected),['staff','manager','staff']);
  assert.equal(access.events.filter(e=>e.type==='fixture'&&e.value.path==='/api/pair').length,3);
  assert.deepEqual(reply.steps.filter(e=>e.action==='expectReply').map(e=>e.quotedMessageId),['card-01','card-02','card-01']);
  assert.equal(denied.steps.find(e=>e.action==='expectReply' && e.actor==='staff-a').quotedMessageId,'card-03');
  assert.deepEqual(delivery.steps.filter(e=>e.action==='expectDelivery').map(e=>e.value),
    ['none','pressed','accepted','visible','read','read','none','read']);
  assert.equal(delivery.events.filter(e=>e.type==='sent').length,1);

  // Broken QA pages exercise the same observations without modifying the runner or the sample.
  const bad=[];
  const faults={
    'wrong-card':[4,'expectReply','reply_wrong_card'],'wrong-value':[4,'expectReply','reply_wrong_text'],
    stale:[6,'expectReply','reply_stale'],unconnected:[3,'quoteMessage','quote_unhandled'],
    early:[3,'expectDelivery','delivery_incomplete'],missing:[3,'expectDelivery','delivery_order'],
    duplicate:[3,'expectDelivery','delivery_duplicate'],'wrong-account':[3,'expectDelivery','delivery_owner']
  };
  function project(id,js,steps){
    const folder=path.join(dest,id);
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder,'index.html'),`<!doctype html><meta name="viewport" content="width=device-width">
      <div id="result" style="min-height:20px"></div>
      <script>(async()=>{await liff.init({liffId:"0000000000-dialogue"});
      const el=document.querySelector('#result');${js}
      document.body.dataset.ready='yes'})()</script>`);
    const [step,action,code]=faults[id];
    bad.push({id,dir:id,expectFailure:{step,action,code},menu:suite.projects[1].menu,liffId:suite.projects[1].liffId,
      users:suite.projects[1].users,steps:[{action:'expectVisible',selector:'body[data-ready=yes]'},...steps]});
  }
  const quote={action:'quoteMessage',quotedMessageId:'first',value:'How many?'};
  const expect={action:'expectReply',selector:'#result',quotedMessageId:'first',value:'24'};
  const listener=`window.addEventListener('oa-lab:message',e=>{
      e.preventDefault();
      el.dataset.replyTo=e.detail.message.id;
      el.dataset.quotedMessageId=e.detail.message.quotedMessageId;
      el.textContent='24';`;
  project('wrong-card',listener+"el.dataset.quotedMessageId='latest'})",[quote,expect]);
  project('wrong-value',listener+"el.textContent='37'})",[quote,expect]);
  project('stale',listener+"el.dataset.replyTo='qa-reply-1'})",[quote,expect,quote,expect]);
  project('unconnected','el.textContent="24"',[quote,expect]);
  const deliveryStep={action:'expectDelivery',selector:'#result',messageId:'demo',value:'read'};
  function ledger(chain,user="liff.getContext().userId"){
    return `el.dataset.userId=${user};
      for(const stage of ${JSON.stringify(chain)}){
        const row=document.createElement('span');row.dataset.messageId='demo';
        row.dataset.stage=stage;row.textContent=stage;el.append(row);
      }`;
  }
  project('early',ledger(['pressed','accepted']),[deliveryStep]);
  project('missing',ledger(['pressed','accepted','read']),[deliveryStep]);
  project('duplicate',ledger(['pressed','accepted','visible','visible','read']),[deliveryStep]);
  project('wrong-account',ledger([],"'other'"),[{...deliveryStep,value:'none'}]);
  const report=await runSuite({projects:bad},dest,path.join(dest,'negative'),options);
  assert.equal(report.total,8);
  assert.equal(report.passed,0);
  assert.equal(report.controls.detected,8);
  assert.equal(report.unexpectedFailures,0);
  assert(report.results.every(c=>c.control.status==='detected'));
  assert.deepEqual(report.results.map(c=>c.steps[c.failedStep-1].action),[
    'expectReply','expectReply','expectReply','quoteMessage',
    'expectDelivery','expectDelivery','expectDelivery','expectDelivery'
  ]);
  assert.deepEqual(report.results.slice(0,3).map(c=>c.steps.at(-1).actual),['อ้างการ์ดผิด','ข้อความไม่ตรง','ผิดรอบคำถาม']);
  assert.equal(report.results[2].failedStep,6);
  assert.equal(report.results.at(-1).steps.at(-1).actual,'ผิดบัญชี');
  console.log('PASS · 4 offline dialogue cases · 8 intentional wrong quote, stage and actor controls detected');
}
test().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  if(!process.argv[2]) fs.rmSync(dest,{recursive:true,force:true});
});
