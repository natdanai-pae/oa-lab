'use strict';
// Only synthetic web assets. Verify the actual browser profile separately from the preview.
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {openDesk}=require('../connect/open.cjs');
const {readPreset}=require('../connect/replay.cjs');
const {runSuite}=require('../runner/run.cjs');
const {readBaseline,compare}=require('../runner/compare.cjs');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oa-mobile-'));
const output=process.argv[2] && path.resolve(process.argv[2]);
const examples=path.join(__dirname,'../examples');
// The preview has two independent reference sizes. A perfectly undistorted
// screenshot can still be inside a phone that's too short.
async function geometry(desk,profile,{zoom=false,standby=false,fit=false}={}){
  const [,name,width,height,screenHeight]=profile;
  const display=await desk.locator(zoom?'#zoomScreen':'#phone').boundingBox();
  const web=await desk.locator(zoom?'#zoomPhoto':standby?'#standby':'#screenshot').boundingBox();
  const scale=display.width/width;
  const close=(a,b,reason)=>assert(Math.abs(a-b)<1,name+' '+reason+' '+a+' vs '+b);
  close(display.height,screenHeight*scale,'screen height');
  close(web.height,height*scale,'web height');
  close(web.width,display.width,'web width');
  close(web.x,display.x,'web x');
  assert(web.y>display.y && web.y+web.height<display.y+display.height,'web inside screen');
  if(zoom){
    assert.equal(display.width,width);
    assert.equal(display.height,screenHeight);
    assert.equal(web.width,width);
    assert.equal(web.height,height);
  }else{
    const label=await desk.textContent('#previewSize');
    for(const size of [width+' × '+screenHeight,width+' × '+height,Math.round(scale*100)+'%'])
      assert(label.includes(size),'missing '+size+' in '+label);
  }
  if(fit){
    const {width:w,height:h}=desk.viewportSize();
    assert(display.y>=8 && display.y+display.height<=h-8 && display.x>=8 && display.x+display.width<=w-8,
      'cropped screen '+JSON.stringify(display)+' in '+w+'x'+h);
  }
  return {display,web};
}
async function check(){
  const save=path.join(temp,'qa.json');
  const errors=[];
  if(output) fs.mkdirSync(output,{mode:0o700});
  const {browser,desk,live}=await openDesk({headless:true,projectDir:path.join(temp,'local'),
    savePreset:json=>{fs.writeFileSync(save,json);return 'qa.json';}});
  desk.on('pageerror',e=>errors.push(e.message));
  desk.setDefaultTimeout(9500);
  try {
    await desk.setViewportSize({width:1192,height:815});
    await desk.setInputFiles('#files',path.join(examples,'coffee'));
    await desk.setInputFiles('#import',path.join(examples,'coffee-settings.json'));
    await desk.waitForFunction(()=>document.getElementById('expectedText').value==='120 คะแนน');
    assert.equal(await desk.inputValue('#platform'),'ios');
    const cases=[['ios','iPhone 17 Pro',402,681,874],['iPhone 17 Pro Max','iPhone 17 Pro Max',440,763,956],
      ['iPhone 17e','iPhone 17e',390,651,844],['android','Pixel 7',412,839,915]];
    await geometry(desk,cases[0],{standby:true,fit:true});
    for(const profile of cases) {
      const [value,name,width,height,screenHeight]=profile;
      if(value!=='ios') await desk.selectOption('#platform',value);
      await desk.click('#run');
      await desk.waitForSelector('#run:enabled');
      await desk.waitForFunction(name=>document.querySelector('#previewModel').textContent===name &&
        document.querySelector('#screenshot').naturalWidth>0,name);
      const app=live();
      assert.equal(await app.evaluate(()=>liff.getOS()),value==='android'?'android':'ios');
      assert.deepEqual(await app.evaluate(()=>[innerWidth,innerHeight,screen.width,screen.height]),[width,height,width,screenHeight]);
      const image=desk.locator('#screenshot');
      const scale=await app.evaluate(()=>devicePixelRatio);
      assert.equal(await image.evaluate(el=>getComputedStyle(el).objectFit),'contain');
      assert.deepEqual(await image.evaluate(el=>[el.naturalWidth,el.naturalHeight]),[Math.round(width*scale),Math.round(height*scale)]);
      await desk.evaluate(()=>window.scrollTo(0,0));
      const {display,web}=await geometry(desk,profile,{fit:true});
      assert(Math.abs(web.width/web.height-width/height)<0.001);
      if(value==='ios') assert(web.width>300);
      console.log(name,width,height,'screen',display.width,display.height,'web',web.width,web.height,'DPR',scale);
      if(output) await desk.screenshot({path:path.join(output,value+'.png')});
      await desk.click('#zoom');
      await desk.locator('#zoomPhoto').evaluate(el=>el.decode());
      const full=await geometry(desk,profile,{zoom:true});
      console.log('100%',name,'screen',full.display.width,full.display.height,'web',full.web.width,full.web.height);
      if(value==='ios'){
        await desk.setViewportSize({width:1192,height:1024});
        await geometry(desk,profile,{zoom:true,fit:true});
        if(output) await desk.screenshot({path:path.join(output,'zoom.png')});
        await desk.setViewportSize({width:360,height:640});
        await geometry(desk,profile,{zoom:true});
        assert(await desk.locator('#fullPreview').evaluate(e=>{
          e.scrollTo(e.scrollWidth,e.scrollHeight);
          const bounds=document.querySelector('#zoomScreen').getBoundingClientRect();
          return e.scrollLeft>0 && e.scrollTop>0 && bounds.right<=innerWidth && bounds.bottom<=innerHeight;
        }));
        await desk.setViewportSize({width:1192,height:815});
      }
      await desk.keyboard.press('Escape');
      assert(await desk.locator('#fullPreview').isHidden());
      if(value==='ios'){
        await desk.click('#showPhone');
        await desk.bringToFront();
        for(const [w,h] of [[320,568],[390,844],[820,720],[1024,768],[1440,900],[1512,1080]]){
          await desk.setViewportSize({width:w,height:h});
          await desk.evaluate(()=>window.scrollTo(0,0));
          await desk.waitForFunction(()=>document.querySelector('#previewSize').textContent.includes(
            Math.round(document.querySelector('#phone').getBoundingClientRect().width/402*100)+'%'));
          if(w<=800) await desk.locator('#phone').scrollIntoViewIfNeeded();
          const {display}=await geometry(desk,profile,{fit:true});
          if(w>800) assert((await desk.locator('header').boundingBox()).height<=75,'header overlaps result');
          console.log('window',w,h,'screen',display.width,display.height);
          assert(await desk.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+w);
          if(output && w===1512) await desk.screenshot({path:path.join(output,'desktop.png')});
          if(output && [320,390,820].includes(w)) await desk.screenshot({path:path.join(output,'preview-'+w+'.png')});
        }
        await desk.setViewportSize({width:1192,height:815});
      }
      if(value==='iPhone 17 Pro Max'){
        await desk.click('#presets summary');
        await desk.click('#export');
        await desk.waitForFunction(()=>document.getElementById('presetStatus').textContent.includes('qa.json'));
        const saved=JSON.parse(fs.readFileSync(save,'utf8'));
        assert.equal(saved.platform,'ios');
        assert.equal(saved.iosDevice,name);
        await desk.selectOption('#platform','android');
        assert.equal(await desk.textContent('#previewModel'),name);
        await geometry(desk,profile);
        await desk.setInputFiles('#import',save);
        await desk.waitForFunction(()=>document.getElementById('platform').value==='iPhone 17 Pro Max');
      }
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
  const project=readPreset(save,1,'coffee');
  const report=await runSuite({projects:[project]},examples,path.join(temp,'replayed'),{baseline:null});
  assert.equal(report.passed,1);
  const result=report.results[0];
  assert.equal(result.device,'iPhone 17 Pro Max');
  assert.deepEqual(result.emulation.viewport,{width:440,height:763});
  const baseline=readBaseline(path.join(temp,'replayed','report.json'));
  const diff=compare(baseline,[{...result,device:'iPhone 17 Pro'}]);
  assert.equal(diff.new,1);assert.equal(diff.missing,1);
  const saved=JSON.parse(fs.readFileSync(save));
  fs.writeFileSync(save,JSON.stringify({...saved,iosDevice:'unknown'}));
  assert.throws(()=>readPreset(save,1,'coffee'),/iPhone/);
  console.log('PASS · profiles, full screen and web viewport, 100% viewer, legacy settings, replay, device-aware comparison');
}
check().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(temp,{recursive:true,force:true}));
