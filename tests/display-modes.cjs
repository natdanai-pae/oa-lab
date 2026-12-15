'use strict';
// Only the bundled coffee page and its synthetic replies. No real LINE sign-in.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {devices}=require('playwright');
const {resolveDisplay}=require('../runner/offline.cjs');
const {readSuite}=require('../connect/replay.cjs');
const {runSuite}=require('../runner/run.cjs');
const {readBaseline,compare}=require('../runner/compare.cjs');
const coffee=require('../examples/coffee-settings.json');
const web=path.resolve(__dirname,'../examples/coffee');
const size=(width,height)=>({width,height});
const iosDevice='iPhone 16 Pro Max';
const pixel={platform:'android',androidDevice:'Pixel 9 Pro'};
const liff={iosDevice,viewportMode:'liff'};
const responsive=(width,height)=>({viewportMode:'responsive',customViewport:size(width,height)});

async function check(dir){
  const file=name=>path.join(dir,name);
  function save(name,options){
    const target=file(name+'.json');
    fs.writeFileSync(target,JSON.stringify({...coffee,...options}));
    return target;
  }
  // Pin independent expected values, including profiles with no Playwright screen field.
  for(const [platform,name,width,height] of [
    ['ios',iosDevice,440,956],['ios','iPhone 16',393,852],['ios','iPhone SE (3rd gen)',375,667],
    ['android','Pixel 9',360,808],['android','Pixel 9 Pro',427,952],
    ['android','Pixel 10',360,808],['android','Galaxy A55',480,1040]
  ]){
    const display=resolveDisplay(devices,platform,{[platform+'Device']:name,viewportMode:'full'});
    assert.equal(display.name,name);
    assert.deepEqual(display.screen,size(width,height));
    assert.deepEqual(display.device.screen,display.screen);
    assert.deepEqual(display.device.viewport,display.screen);
  }
  for(const inset of [0,106,300]){
    const display=resolveDisplay(devices,'ios',{...liff,liffInset:inset});
    assert.deepEqual(display.device.viewport,size(440,956-inset));
  }
  const boundary=resolveDisplay(devices,'ios',responsive(200,2048));
  assert.deepEqual(boundary.device.viewport,size(200,2048));
  assert.equal(boundary.device.deviceScaleFactor,1);

  const invalid=[
    {viewportMode:'unknown'},{viewportMode:null},{viewportMode:'responsive'},
    {viewportMode:'full',customViewport:size(400,800)},{viewportMode:'browser',liffInset:0},
    {...liff,customViewport:size(400,800)},{...liff,liffInset:-1},{...liff,liffInset:301},
    {...liff,liffInset:1.5},{...liff,liffInset:'106'},{...liff,liffInset:null},
    responsive(199,800),responsive(400,2049),responsive(400.5,800),responsive('400',800),
    {viewportMode:'responsive',customViewport:{width:320}},
    {viewportMode:'responsive',customViewport:{width:320,height:800,scale:2}},
    {iosDevice:'Pixel 9'},{platform:'android',androidDevice:iosDevice}
  ];
  for(const entry of invalid){
    const message=JSON.stringify(entry);
    assert.throws(()=>resolveDisplay(devices,entry.platform||'ios',entry),message);
    assert.throws(()=>readSuite(web,[save('invalid',entry)]),message);
  }
  // A preset represents just one platform, while a suite can target both.
  for(const entry of [{androidDevice:'Pixel 9'},{platform:'android',iosDevice}])
    assert.throws(()=>readSuite(web,[save('mismatch',entry)]));
  const broken=readSuite(web,[save('broken',liff)]);
  broken.manifest.projects[0].liffInset=301;
  await assert.rejects(runSuite(broken.manifest,broken.sourceDir,file('rejected'),{baseline:null}));
  assert(!fs.existsSync(file('rejected')),'invalid dimensions must fail before creating reports');

  async function replay(name,scenarios,baseline=null){
    const paths=scenarios.map(([key,settings])=>save(key,settings));
    const {manifest,sourceDir}=readSuite(web,paths);
    const run=await runSuite(manifest,sourceDir,file(name),{baseline});
    assert.equal(run.total,scenarios.length);
    assert.equal(run.passed,run.total);
    for(const [i,[key,settings,screen,viewport]] of scenarios.entries()){
      const item=run.results[i];
      assert.equal(item.device,settings.iosDevice||settings.androidDevice||'iPhone 17 Pro',key);
      assert.equal(item.display.mode,settings.viewportMode||'browser',key);
      assert.deepEqual(item.display.screen,screen,key);
      assert.deepEqual(item.display.viewport,viewport,key);
      assert.equal(item.display.inset,screen.height-viewport.height,key);
      assert.deepEqual(item.emulation.screen,screen,key);
      assert.deepEqual(item.emulation.viewport,viewport,key);
      assert.equal(item.emulation.scale,settings.viewportMode==='responsive'?1:devices[item.device].deviceScaleFactor,key);
    }
    return run;
  }
  const max=size(440,956),body=size(440,850);
  const legacy=['legacy',{},size(402,874),size(402,681)];
  const before=await replay('before',[
    legacy,['mode',{iosDevice,viewportMode:'full'},max,max],['inset',liff,max,body],
    ['custom',{...pixel,...responsive(390,844)},size(390,844),size(390,844)]
  ]);
  const baseline=file('before/report.json');
  assert.equal(compare(readBaseline(baseline),before.results).unchanged,before.total);
  // Simulate an older report with a device name but no requested display metadata.
  const old=JSON.parse(fs.readFileSync(baseline,'utf8'));
  delete old.results[0].display;
  delete old.results[0].emulation.screen;
  fs.writeFileSync(file('old-format.json'),JSON.stringify(old));
  assert.equal(compare(readBaseline(file('old-format.json')),before.results).unchanged,before.total);
  // Reuse the exact filenames and actors to ensure only display settings separate the runs.
  const after=await replay('after',[
    legacy,['mode',{...liff,liffInset:0},max,max],['inset',{...liff,liffInset:120},max,size(440,836)],
    ['custom',{...pixel,...responsive(391,844)},size(391,844),size(391,844)]
  ],baseline);
  const diff=after.comparison;
  assert.equal(diff.unchanged,1);
  assert.equal(diff.new,3);
  assert.equal(diff.missing,3);
  assert.equal(diff.regression+diff.fixed,0);
  console.log('PASS · display validation, legacy browser mode, observed mobile dimensions and baseline separation by mode, inset and width');
}
const dest=process.argv[2]?path.resolve(process.argv[2]):fs.mkdtempSync(path.join(os.tmpdir(),'oa-display-'));
if(process.argv[2]) fs.mkdirSync(dest);
check(dest).catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  if(!process.argv[2]) fs.rmSync(dest,{recursive:true,force:true});
});
