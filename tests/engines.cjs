'use strict';
// Requires the Playwright WebKit build plus Google Chrome for PDF printing.
const {runSuite}=require('../runner/run.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
async function test(dir){
  const web=path.join(dir,'web');
  fs.mkdirSync(web);
  fs.writeFileSync(path.join(web,'index.html'),`<meta name="viewport" content="width=device-width">
    <label for="choice">Choose</label><input type="radio" id="choice">
    <script>liff.init({liffId:'000-demo'})</script>`);
  const suite={users:[{id:'demo',displayName:'Demo'}],projects:[{id:'choice',dir:'web',liffId:'000-demo',
    menu:{uri:'https://liff.line.me/000-demo',label:'Menu'},
    steps:[{action:'expectChecked',selector:'#choice',value:false},{action:'click',selector:'label'},
      {action:'expectChecked',selector:'#choice',value:true}]}]};
  for(const engine of ['chrome','webkit']){
    const out=path.join(dir,engine);
    const report=await runSuite(suite,dir,out,{engine,baseline:null});
    assert.equal(report.passed,1);
    assert.equal(report.engine,engine);
    assert(report[engine] && report.results[0].emulation.menuTouched);
    const label=engine==='webkit'?'WebKit':'Chrome';
    assert(fs.readFileSync(path.join(out,'report.html'),'utf8').includes(label));
  }
  await assert.rejects(runSuite(suite,dir,path.join(dir,'bad'),{
    engine:'chrome',baseline:path.join(dir,'webkit','report.json')}),/baseline/);
  await assert.rejects(runSuite({...suite,platforms:['android']},dir,path.join(dir,'android'),{engine:'webkit'}),/WebKit/);
  console.log('PASS · tap and checked state on two engines, cross-engine baseline rejected');
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'oa-engines-'));
test(dir).catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
