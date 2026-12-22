'use strict';
(() => {
const $=id=>document.getElementById(id), M=globalThis.OAMenus;
const ext=location.protocol==='chrome-extension:'&&!!globalThis.chrome?.runtime?.id;
const key='oaLab.panel.v1', initial=globalThis.OA_START;
let list=[],active,log=[],previewPack,pending,opening=false,saving=false;
const el=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e};
function alertUser(error){
  const box=$('setup').open?$('error'):$('alert');
  box.textContent=error?.message||String(error);
  box.hidden=false;
  box.scrollIntoView({block:'nearest'});
}
function run(fn){return async e=>{
  $('error').hidden=$('alert').hidden=true;
  try{await fn(e)}catch(err){alertUser(err)}
}}
function requireValue(ok,why){if(!ok)throw Error(why)}
function select(id,values,chosen){
  const s=$(id);s.replaceChildren(...values.map(v=>new Option(v,v)));
  if(values.includes(chosen))s.value=chosen;
}
function status(msg,state='ready'){
  $('status').textContent=msg;
  $('status').dataset.state=state;
  pending=null;$('pending').hidden=true;
}
function logEvent(i,kind,state){
  const override=kind==='LIFF ทดสอบ';
  const source=i<0?'profile':override?'test-binding':'menu';
  log.unshift({at:new Date().toISOString(),zone:i+1,kind,state,source,override});
  log.length=Math.min(log.length,50);
  $('entries').replaceChildren(...log.map(x=>el('li',(x.zone?'ปุ่ม '+x.zone:'โปรไฟล์')+' · '+x.kind+' · '+
    ({open:'เปิดแท็บแล้ว',background:'เปิดแท็บเบื้องหลังแล้ว',requested:'ขอเปิดแท็บแล้ว',blocked:'ระงับ',simulated:'จำลอง',error:'เปิดไม่ได้'}[x.state]||x.state))));
}
function saveAs(filename,obj){
  const a=el('a',''); a.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}));
  a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
const preference=key+'.selection';
const backgroundKey=key+'.background';
if(ext)$('background').onchange=run(async()=>{
  const toggle=$('background');
  toggle.disabled=true;
  try{await chrome.storage.local.set({[backgroundKey]:toggle.checked})}
  catch{toggle.checked=!toggle.checked;throw Error('บันทึกวิธีเปิด LIFF ไม่ได้ โปรดลองอีกครั้ง')}
  finally{toggle.disabled=false}
});
function choose(item){
  if(!item)return;
  render(item);
  const remember=async()=>{
    if(ext)await chrome.storage.local.set({[preference]:M.id(item)});
    else localStorage.setItem(preference,M.id(item));
  };
  remember().catch(()=>alertUser(Error('ไม่สามารถจำเมนูล่าสุดบนเครื่องนี้ได้')));
}
const snapshot=items=>({format:'oa-lab-menus/1',menus:items});
async function persist(items,chosen){
  requireValue(!saving,'กำลังบันทึก กรุณารอสักครู่');
  requireValue(items.length<=60,'เก็บได้ไม่เกิน 60 เมนูต่อชุด');
  const saved={...snapshot(items),active:chosen?M.id(chosen):''};
  saving=true;
  try{
    if(ext)await chrome.storage.local.set({[key]:saved,[preference]:saved.active});
    else {localStorage.removeItem(preference);localStorage.setItem(key,JSON.stringify(saved))}
  }catch{throw Error('บันทึกไม่ได้ ตรวจพื้นที่ว่างของ Chrome หรือลดขนาดรูป')}
  finally{saving=false}
  list=items;
  render(chosen);
}
function position(node,b,size){
  for(const [css,f,v] of [['left','x','width'],['top','y','height'],['width','width','width'],['height','height','height']]){
    node.style[css]=100*b[f]/size[v]+'%';
  }
}
function updateOverride(){
  if(!active)return;
  const i=$('which').selectedIndex;
  $('override').value=active.overrides[i]||'';
  $('clearOverride').disabled=!active.overrides[i];
}
function render(item){
  active=item||list[0];
  log=[];$('entries').replaceChildren();$('report').disabled=false;
  $('workspace').hidden=!active;$('welcome').hidden=!!active;
  $('export').disabled=$('forget').disabled=!active;
  $('restore').hidden=!initial;
  $('pending').hidden=true;pending=null;
  $('alert').hidden=true;
  if(!active)return;
  const {project,role,menu,image,oa,overrides}=active;
  select('project',[...new Set(list.map(r=>r.project))],project);
  select('role',list.filter(r=>r.project===project).map(r=>r.role),role);
  $('context').textContent=[oa,menu.name].filter(Boolean).join(' · ');
  $('openOA').hidden=!oa;
  const mapped=Object.keys(overrides).length;
  const links=menu.areas.filter(({action:a},i)=>overrides[i]||M.kind(a)==='LIFF').length;
  $('counts').textContent=menu.areas.length+' ปุ่ม · LIFF '+links;
  $('backgroundMode').hidden=!ext||!links;
  $('shortcutHint').hidden=ext||!links;
  $('legend').textContent=mapped?'↗ ลิงก์ทดสอบ '+mapped+' ปุ่ม':links?'กด LIFF เพื่อเปิดแท็บใหม่':'ข้อความและ postback จำลองเท่านั้น';
  status(links?'เลือกปุ่มบนเมนูเพื่อเปิด LIFF ใน Chrome\nถ้าถูกขอให้เข้าสู่ระบบ ให้ทำในหน้า LINE':'เมนูนี้ไม่มีปุ่ม LIFF โดยตรง เลือกปุ่มเพื่อดูชนิดคำสั่ง หรือผูกลิงก์ทดสอบด้านล่าง');
  const map=$('map');map.replaceChildren();$('actions').replaceChildren();
  map.style.aspectRatio=menu.size.width+' / '+menu.size.height;
  if(image){
    const img=el('img','');img.src=image;img.alt=menu.name;img.draggable=false;map.append(img);
  }
  const labels=[];
  menu.areas.forEach(({bounds,action:a},i)=>{
    const label=a.label,kind=overrides[i]?'LIFF ทดสอบ':M.kind(a);
    labels.push((i+1)+' · '+label);
    // A portable file has no tabs API. Only validated LIFF targets get native
    // links so the browser can honour Cmd/Ctrl-click and middle-click.
    const href=!ext && kind.startsWith('LIFF') ? M.target(overrides[i]||a.uri,true).href : '';
    const tag=href?'a':'button';
    const zone=el(tag,image?'':label),row=el(tag,'');
    zone.className='zone'+(!image?' plain':'')+(overrides[i]?' marked':'');
    if(!image)zone.append(el('span',kind+(kind.startsWith('LIFF')?' ↗':'')));
    zone.title=labels[i]+' · '+kind;zone.setAttribute('aria-label',zone.title);
    row.append(el('span',labels[i]),el('small',kind));
    for(const b of [zone,row]){
      b.dataset.index=i;
      if(href){
        b.href=href;b.target='_blank';b.rel='noopener noreferrer';
        b.onclick=b.onauxclick=e=>{
          if(e.button===1 || (e.button===0 && (e.metaKey || e.ctrlKey))){
            status('ขอให้ Chrome เปิด '+kind+' แล้ว\nตรวจแท็บใหม่เพื่อยืนยันผล','requested');
            logEvent(i,kind,'requested');
          }else if(e.button===0){
            e.preventDefault();press(i);
          }
        };
      }else b.onclick=()=>press(i);
    }
    position(zone,bounds,menu.size);map.append(zone);$('actions').append(row);
  });
  select('which',labels);updateOverride();
  $('hint').textContent='การเลือกบทบาทเปลี่ยนเฉพาะเมนูในแผงนี้ บัญชี LINE ใช้ตามโปรไฟล์ Chrome';
}
async function openTab(target,i,kind){
  if(opening)return;
  opening=true;
  const item=active;
  try{
    const v=M.target(target);
    const background=ext && v.liff && $('background').checked;
    if(ext){
      const tab=await chrome.tabs.create({active:!background,url:v.href});
      requireValue(Number.isInteger(tab.id),'Chrome ไม่ได้สร้างแท็บ');
      if(background && tab.active!==false){
        if(active===item){
          status('Chrome เปิดแท็บใหม่แล้ว แต่ไม่สามารถคงแท็บเดิมไว้ด้านหน้าได้','error');
          logEvent(i,kind,'open');
        }
        return;
      }
    }else{
      // Open synchronously in the initiating click, with no access back to this document.
      const win=window.open('about:blank','_blank');
      requireValue(win,'Chrome บล็อกแท็บใหม่ โปรดอนุญาตป๊อปอัปสำหรับไฟล์นี้');
      win.opener=null;win.location.replace(v.href);
    }
    if(active===item){
      status((background?'เปิด '+kind+' ในแท็บเบื้องหลังแล้ว':'เปิดแท็บ '+kind+' แล้ว ↗')+'\n'+v.host+' · ยังไม่ยืนยันผลในหน้าเว็บ','open');
      logEvent(i,kind,background?'background':'open');
    }
  }catch{
    if(active===item){
      status(ext?'Chrome เปิดแท็บไม่ได้ กรุณาลองอีกครั้ง':'เปิดแท็บไม่ได้ ตรวจการอนุญาตป๊อปอัปและลองอีกครั้ง','error');
      logEvent(i,kind,'error');
    }
  }finally{opening=false}
}
function press(i){
  const a=active.menu.areas[i].action,override=active.overrides[i];
  const kind=override?'LIFF ทดสอบ':M.kind(a);
  const begin='ปุ่ม '+(i+1)+' · '+a.label+'\n';
  if(override||a.uri){
    const target=M.target(override||a.uri);
    if(target.liff)return openTab(target.href,i,kind);
    status(begin+'เปิดเว็บไซต์ภายนอก '+target.host+' หรือไม่','confirm');
    pending={i,href:target.href,kind};$('pending').hidden=false;
    $('pending').scrollIntoView({block:'nearest'});return;
  }
  const stop=reason=>{status(begin+reason,'blocked');logEvent(i,kind,'blocked')};
  if(a.type==='uri'||a.type==='other')return stop('ไม่เปิดลิงก์หรือคำสั่งที่ไม่รองรับ');
  if(a.type==='richmenuswitch'){
    const matches=list.filter(m=>m.project===active.project&&m.alias&&m.alias===a.richMenuAliasId);
    if(matches.length!==1)return stop('ไม่พบแท็บเมนูที่ตรงกันเพียงรายการเดียว');
    choose(matches[0]);
  }
  status(begin+kind+' · จำลองในแผงเท่านั้น ไม่ได้ส่งไป LINE','simulated');
  logEvent(i,kind,'simulated');$('status').scrollIntoView({block:'nearest'});
}
$('cancelOpen').onclick=()=>status('ยกเลิกแล้ว ยังไม่ได้เปิดเว็บไซต์');
$('confirmOpen').onclick=()=>{if(pending){const {href,i,kind}=pending;pending=null;$('pending').hidden=true;openTab(href,i,kind)}};
$('project').onchange=()=>choose(list.find(m=>m.project===$('project').value));
$('role').onchange=()=>choose(list.find(m=>m.project===$('project').value&&m.role===$('role').value));
$('openOA').onclick=()=>openTab('https://line.me/R/ti/p/'+encodeURIComponent(active.oa),-1,'LINE OA');
$('which').onchange=updateOverride;
async function changeLink(remove){
  const i=$('which').selectedIndex,overrides={...active.overrides};
  if(remove)delete overrides[i];else overrides[i]=M.target($('override').value.trim(),true).href;
  const changed=M.record({...active,overrides});
  await persist(list.map(x=>x===active?changed:x),changed);
  $('which').selectedIndex=i;updateOverride();$('mapping').open=false;
  status((remove?'คืนคำสั่งเดิมของปุ่ม ':'บันทึกลิงก์ทดสอบให้ปุ่ม ')+(i+1)+' แล้ว กดบนภาพเพื่อทดสอบ');
  $('map').scrollIntoView({block:'nearest'});
}
$('setOverride').onclick=run(()=>changeLink(false));
$('clearOverride').onclick=run(()=>changeLink(true));
$('forget').onclick=run(async()=>{
  if(!active||!confirm('ลบเมนูนี้ออกจากเครื่อง?'))return;
  await persist(list.filter(x=>x!==active));
});
$('export').onclick=()=>saveAs('oa-menus.json',snapshot(list));
$('report').onclick=()=>saveAs('oa-clicks.json',{scope:'tab launch only',lineVerified:false,events:log.slice().reverse()});
async function readJson(f,max){
  requireValue(f&&f.size<=max,'ไฟล์ JSON ใหญ่เกินกำหนด');
  try{return JSON.parse(await f.text())}catch{throw Error('ไม่สามารถอ่าน JSON ได้')}
}
async function validatedImage(src,size){
  if(!src)return;
  const img=new Image();img.src=src;
  try{await img.decode()}catch{throw Error('ไม่สามารถเปิดภาพนี้ได้')}
  requireValue(img.width*img.height<=16000000&&img.width<=10000&&img.height<=10000,'ภาพเกิน 16 ล้านพิกเซล');
  if(size)requireValue(Math.abs((img.width/img.height)/(size.width/size.height)-1)<0.015,'สัดส่วนภาพไม่ตรงกับพิกัด JSON');
  return {width:img.width,height:img.height};
}
async function loadSet(data){
  const menus=M.bundle(data);
  for(const m of menus)await validatedImage(m.image,m.menu.size);
  return menus;
}
$('bundle').onchange=run(async e=>{
  previewPack=null;$('bundlePreview').hidden=true;
  const file=e.target.files[0];e.target.value='';
  if(!file)return;
  previewPack=await loadSet(await readJson(file,9500000));
  const count=previewPack.filter(r=>list.some(x=>M.id(x)===M.id(r))).length;
  $('bundleText').textContent=previewPack.length+' เมนู · แทนที่รายการชื่อซ้ำ '+count+' รายการ ตรวจแหล่งที่มาก่อนนำเข้า';
  $('bundlePreview').hidden=false;$('library').open=true;
});
$('acceptBundle').onclick=run(async()=>{
  if(!previewPack)return;
  const menus=previewPack;
  await persist([...list.filter(x=>!menus.some(m=>M.id(m)===M.id(x))),...menus],menus[0]);
  previewPack=null;$('bundlePreview').hidden=true;$('library').open=false;
});
$('restore').onclick=run(async()=>{
  if(!initial||!confirm('แทนที่รายการในเครื่องด้วยชุดเริ่มต้น?'))return;
  await persist(await loadSet(initial));$('library').open=false;
});
$('playground').onclick=run(async()=>{
  const m=M.quick('LINE Developers','ตัวอย่าง','','https://liff.line.me/1656508316-k7jNojXm','LIFF Playground');
  await persist([m],m);
});
let editing=null,draft=null,art='',crop=null,start=null,mode='quick',pendingFile=0,reading=false;
function switchMode(m){
  mode=m;
  $('quick').hidden=m!=='quick';$('custom').hidden=m!=='custom';
  $('shortcut').setAttribute('aria-pressed',m==='quick');
  $('importMenu').setAttribute('aria-pressed',m==='custom');
  $('uri').disabled=m!=='quick';$('uri').required=m==='quick';
  $('error').hidden=true;
}
function begin(item){
  $('form').reset();editing=item;pendingFile++;reading=false;
  $('editTitle').textContent=item?'แก้ไขเมนู':'เพิ่มเมนู';
  $('title').value=item?.project||active?.project||'';
  $('roleName').value=item?.role||'';
  $('oa').value=item?.oa||'';
  $('alias').value=item?.alias||'';
  const quick=!item||(!item.image&&item.menu.name==='ปุ่มลัด LIFF'&&item.menu.areas.length===1);
  switchMode(quick?'quick':'custom');
  if(quick&&item){$('uri').value=item.menu.areas[0].action.uri||'';$('label').value=item.menu.areas[0].action.label}
  draft=item&&!quick?structuredClone(item.menu):null;art=item?.image||'';
  crop=start=null;paint();
  $('setup').showModal();
}
$('add').onclick=$('start').onclick=()=>begin(null);
$('edit').onclick=()=>begin(active);
$('close').onclick=()=>$('setup').close();
$('shortcut').onclick=()=>switchMode('quick');
$('importMenu').onclick=()=>switchMode('custom');
function paint(){
  const p=$('preview');p.replaceChildren();p.style.aspectRatio='';
  $('undo').hidden=!draft?.areas.length;
  $('areaEditor').hidden=!crop||!!start;
  $('imageInfo').textContent=draft?draft.areas.length+' ปุ่ม'+(art?' · ลากบนภาพเพื่อเพิ่มกรอบ':' · บันทึกแบบไม่มีภาพได้'):'เพิ่ม JSON หรือเลือกภาพแล้วลากกรอบบนภาพ';
  if(!draft)return;
  p.style.aspectRatio=draft.size.width+' / '+draft.size.height;
  if(art){const img=new Image();img.src=art;img.draggable=false;p.append(img)}
  function box(b,n){const node=el('span',n);position(node,b,draft.size);p.append(node)}
  draft.areas.forEach((a,i)=>box(a.bounds,i+1));
  if(crop)box(crop,'+');
}
function readImage(f){
  requireValue(f.size<=5*1024*1024&&['image/png','image/jpeg'].includes(f.type),'ใช้ภาพ PNG หรือ JPEG ไม่เกิน 5 MB');
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onerror=()=>reject(Error('อ่านภาพไม่ได้'));
    reader.onload=()=>resolve(reader.result);reader.readAsDataURL(f);
  });
}
async function files(){
  const seq=++pendingFile;
  reading=true;
  try{
    const jf=$('json').files[0],im=$('image').files[0];
    const m=jf?M.menu(await readJson(jf,512000)):null;
    const image=im?await readImage(im):art;
    const keep=!m&&draft?.areas.length;
    const size=await validatedImage(image,m?.size||(keep?draft.size:null));
    if(seq!==pendingFile)return;
    if(m)draft=m;
    else if(size&&!keep)draft={name:'เมนูจากภาพ',size,areas:[]};
    art=image;crop=start=null;paint();
    if(m&&!$('title').value)$('title').value=m.name.slice(0,64);
  }catch(e){
    if(seq===pendingFile){draft=null;crop=start=null;art='';paint();throw e}
  }finally{if(seq===pendingFile)reading=false}
}
$('image').onchange=$('json').onchange=run(files);
const canvas=$('preview');
function point(e){
  const b=canvas.getBoundingClientRect(),{width:w,height:h}=draft.size;
  return [Math.max(0,Math.min(w,Math.round((e.clientX-b.x)*w/b.width))),Math.max(0,Math.min(h,Math.round((e.clientY-b.y)*h/b.height)))];
}
canvas.onpointerdown=e=>{
  if(!draft||!art||e.button!==0||start)return;
  start=point(e);canvas.setPointerCapture(e.pointerId);crop=null;
};
function stretch(e){
  if(!start)return;
  const [x,y]=point(e),[a,b]=start;
  crop={x:Math.min(x,a),y:Math.min(y,b),width:Math.abs(x-a),height:Math.abs(y-b)};
  paint();
}
canvas.onpointermove=stretch;
canvas.onpointerup=e=>{
  if(!start)return;
  stretch(e);start=null;
  if(!crop.width||!crop.height)crop=null;
  $('zoneLabel').value=$('zoneLink').value='';paint();
};
canvas.onpointercancel=()=>{start=crop=null;paint()};
$('clearZone').onclick=()=>{crop=null;paint()};
$('saveZone').onclick=run(()=>{
  requireValue(draft&&crop,'ลากกรอบบนภาพก่อน');
  const a={bounds:crop,action:{type:'uri',label:$('zoneLabel').value.trim(),uri:M.target($('zoneLink').value.trim(),true).href}};
  draft=M.menu({...draft,areas:[...draft.areas,a]});crop=null;paint();
});
$('undo').onclick=()=>{draft?.areas.pop();crop=null;paint()};
$('form').onsubmit=run(async e=>{
  e.preventDefault();
  requireValue(!reading,'รอให้โหลดไฟล์เสร็จก่อน');
  const project=$('title').value.trim(),role=$('roleName').value.trim(),oa=$('oa').value.trim();
  let entry;
  if(mode==='quick')entry=M.quick(project,role,oa,$('uri').value.trim(),$('label').value.trim());
  else{
    requireValue(!crop,'เพิ่มกรอบนี้หรือยกเลิกก่อนบันทึก');
    requireValue(draft?.areas.length,'เลือก Rich Menu JSON หรือวาดกรอบบนภาพอย่างน้อย 1 ปุ่ม');
    const unchanged=editing&&JSON.stringify(draft)===JSON.stringify(editing.menu);
    entry=M.record({project,role,oa,menu:draft,image:art,alias:$('alias').value.trim(),overrides:unchanged?editing.overrides:{}});
  }
  const others=list.filter(x=>x!==editing);
  requireValue(!others.some(r=>M.id(r)===M.id(entry)),'มีเมนูชื่อนี้อยู่แล้ว เปลี่ยนชื่อเมนูหรือเลือกแก้ไข');
  await persist(editing?list.map(x=>x===editing?entry:x):[...list,entry],entry);
  $('setup').close();$('library').open=false;
});
async function init(){
  $('edition').textContent=(ext?'Chrome · แผงข้าง':'ไฟล์ในเครื่อง')+' · OA Lab';
  let data;
  try{
    data=ext?(await chrome.storage.local.get(key))[key]:JSON.parse(localStorage.getItem(key)||'null');
    if(ext)$('background').checked=(await chrome.storage.local.get(backgroundKey))[backgroundKey]===true;
    if(data)list=data.menus?.length?await loadSet(data):[];
    else if(initial)list=await loadSet(initial);
    const last=ext?(await chrome.storage.local.get(preference))[preference]:localStorage.getItem(preference);
    render(list.find(x=>M.id(x)===(last||data?.active)));
  }catch(err){
    if(!list.length&&initial){
      try{list=await loadSet(initial)}catch{ /* Report the original error. */ }
    }
    render();alertUser(err);
  }
  document.body.dataset.ready='true';
}
init();
})();
