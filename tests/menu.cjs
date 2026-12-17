'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {runSuite}=require('../runner/run.cjs');
const sample=require('../runner/dialogue.json').projects[0];
const dest=process.argv[2]?path.resolve(process.argv[2]):fs.mkdtempSync(path.join(os.tmpdir(),'oa-menu-'));
if(process.argv[2])fs.mkdirSync(dest,{mode:0o700});
const engine=process.argv[3]||'chrome';
const options={engine,baseline:null};

async function test(){
  // Keep the expectations fixed. Only the simulated backend gives incorrect answers.
  function fault(id,step,code,alter){
    const project=structuredClone(sample);
    project.id=id;
    project.steps=project.steps.slice(4,7);
    alter(project.fixtures[0].json,project.fixtures[1].json);
    project.expectFailure={step,action:step===3?'tapRichMenu':'expectRichMenu',code};
    return project;
  }
  const projects=[
    fault('guest-owner',2,'menu_owner',guest=>{guest.userId='other';}),
    fault('old-menu',2,'menu_id',guest=>{guest.richMenuId='manager';}),
    fault('wrong-owner',3,'pair_owner',(_,next)=>{next.userId='other';}),
    fault('wrong-role',3,'pair_menu',(_,next)=>{next.richMenuId='manager';}),
    fault('stale-buttons',4,'menu_areas',(guest,next)=>{next.areas=guest.areas;}),
    fault('wrong-zone',4,'menu_areas',(_,next)=>{next.areas.reverse();})
  ];
  const report=await runSuite({projects},path.resolve(__dirname,'../runner'),path.join(dest,'wrong'),options);
  assert.equal(report.controls.detected,projects.length);
  assert.equal(report.unexpectedFailures,0);
  assert(report.results.every(c=>!c.passed && c.control.status==='detected'));

  // A second QA web app with entirely different labels, IDs, layout and binding path.
  const app=path.join(dest,'cards');
  fs.mkdirSync(app);
  fs.writeFileSync(path.join(app,'index.html'),`<!doctype html>
    <meta name="viewport" content="width=device-width">
    <style>#actions{width:300px;display:flex}button{min-height:56px;flex:1}</style>
    <section id="actions"></section><p id="reply"></p>
    <script>
    (async()=>{
      await liff.init({liffId:'0000000000-dialogue'});
      const root=document.querySelector('#actions');
      function render({userId,richMenuId,areas,reversed}){
        if(reversed)root.style.flexDirection="row-reverse";
        root.dataset.userId=userId;root.dataset.richMenuId=richMenuId;
        root.replaceChildren(...areas.map(id=>{
          const b=document.createElement('button');
          b.dataset.menuArea=id;b.textContent=id;
          if(id==='blocked')b.disabled=true;
          b.onclick=async()=>{
            if(id==='join')return render(await (await fetch('/local/join',{method:'POST'})).json());
            document.querySelector('#reply').textContent=id;
          };
          return b;
        }));
      }
      render({userId:liff.getContext().userId,richMenuId:'welcome',areas:['join']});
    })();
    </script>`);
  const custom={
    id:'custom-menu',dir:'cards',users:sample.users,liffId:sample.liffId,menu:sample.menu,
    fixtures:[{path:'/local/join',method:'POST',json:{userId:'{{userId}}',richMenuId:'personal',areas:['home','support']}}],
    steps:[
      {action:'expectRichMenu',selector:'#actions',value:'welcome',areas:['join']},
      {action:'tapRichMenu',value:'join',pairPath:'/local/join',next:'personal'},
      {action:'expectRichMenu',selector:'#actions',value:'personal',areas:['home','support'],points:[[0.25,0.5],[0.75,0.5]]},
      {action:'tapRichMenu',value:'support'},
      {action:'expectText',selector:'#reply',value:'support'}
    ]
  };
  const disabled=structuredClone(custom);
  disabled.id='blocked-button';
  disabled.fixtures[0].json.areas[0]=disabled.steps[2].areas[0]='blocked';
  disabled.expectFailure={step:4,action:'expectRichMenu',code:'menu_blocked'};
  const moved=structuredClone(custom);
  moved.id='moved-buttons';
  moved.fixtures[0].json.reversed=true;
  moved.expectFailure={step:4,action:'expectRichMenu',code:'menu_position'};
  const separate=await runSuite({projects:[custom,disabled,moved]},dest,path.join(dest,'custom'),options);
  assert.equal(separate.passed,1);
  assert.equal(separate.controls.detected,2);
  assert.equal(separate.unexpectedFailures,0);
  assert.equal(separate.results[0].steps[2].richMenu.selected,'personal');
  assert.equal(separate.results[0].steps[4].richMenu.click,true);
  console.log('PASS · custom menu pairing and trusted tap · 8 intentional menu faults detected');
}
test().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  if(!process.argv[2])fs.rmSync(dest,{recursive:true,force:true});
});
