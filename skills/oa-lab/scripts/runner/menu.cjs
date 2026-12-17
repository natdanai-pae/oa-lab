'use strict';
const assert=require('node:assert/strict');
const {APP}=require('./offline.cjs');
const valid=id=>typeof id==='string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id);
function verify(ok,record,code,reason){
  if(ok) return;
  record.actual=reason;
  throw Object.assign(Error(reason),{oaFailureCode:code});
}

// The expected areas are independent of the menu returned by the mock API.
// Only checks and tap coordinates leave the page. Never record an observed owner or payload.
async function inspect(menu,account,record,area){
  const element=menu.element;
  await element.waitFor({state:'visible'});
  await element.scrollIntoViewIfNeeded();
  const check=await element.evaluate((el,{id,userId,areas,points})=>{
    const buttons=[...el.querySelectorAll('[data-menu-area]')];
    const frame=el.getBoundingClientRect();
    const controls=el.querySelectorAll('a[href],button,input,[role=button],[role=link]');
    const covered=Array.from(controls).every(n=>!n.getClientRects().length || buttons.some(b=>b.contains(n)));
    const hit=b=>{
      const rect=b.getBoundingClientRect();
      const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
      if(b.closest(':disabled,[hidden],[inert],[aria-hidden=true],[aria-disabled=true]')||
        rect.width<1||rect.height<1||x<frame.left||x>=frame.right||y<frame.top||y>=frame.bottom)return false;
      for(let node=b;node;node=node.parentElement){
        const style=getComputedStyle(node);
        if(style.opacity==='0'||style.visibility!=='visible')return false;
      }
      return b.contains(document.elementFromPoint(x,y));
    };
    // Test the expected artwork coordinates independently from DOM order.
    const positions=points?.map(([x,y])=>({x:frame.left+x*frame.width,y:frame.top+y*frame.height}));
    return {
      owner:window.liff?.getContext()?.userId===userId && el.dataset.userId===userId,
      menu:el.dataset.richMenuId===id,
      areas:covered && buttons.length===areas.length && buttons.every((b,i)=>b.dataset.menuArea===areas[i]),
      hit:buttons.every(hit),
      positioned:!positions||positions.every(({x,y},i)=>buttons[i]?.contains(document.elementFromPoint(x,y))),
      positions
    };
  },{id:menu.id,userId:account.config.profile.userId,areas:menu.areas,points:menu.points});
  verify(check.owner,record,'menu_owner','Rich Menu ผิดบัญชี');
  verify(check.menu,record,'menu_id','รหัส Rich Menu ไม่ตรง');
  verify(check.areas,record,'menu_areas','ปุ่ม Rich Menu ขาด เกิน หรือผิดลำดับ');
  verify(check.hit,record,'menu_blocked','มีปุ่ม Rich Menu ที่แตะไม่ได้');
  verify(check.positioned,record,'menu_position','ตำแหน่งแตะบน Rich Menu ไม่ตรงกับปุ่มที่คาด');
  if(area)return check.positions?.[menu.areas.indexOf(area)];
}

// Hold an expectation only until navigation, a user switch, or a pairing tap.
function richMenu(page){
  let active;
  return async (step,record,account,doc)=>{
    if(step.action==='expectRichMenu'){
      const {selector,value:id,areas,points}=step;
      assert(typeof selector==='string' && selector.trim() && valid(id),'ระบุตำแหน่งและรหัส Rich Menu');
      assert(Array.isArray(areas)&&areas.length>0&&areas.length<=20&&areas.every(valid)&&
        new Set(areas).size===areas.length,'ระบุรหัสปุ่ม Rich Menu ที่ไม่ซ้ำกัน');
      assert(points===undefined || (Array.isArray(points) && points.length===areas.length &&
        points.every(p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&v>0&&v<1))),
        'ระบุจุดแตะแบบสัดส่วน [x,y] ภายในกรอบเมนูให้ครบทุกปุ่ม');
      const menu={id,areas,points,account,doc,element:page.locator(selector)};
      record.expected=id+' · '+areas.join(', ');
      await inspect(menu,account,record);
      active=menu;
      record.richMenu={id,areas,points};
      return true;
    }
    const {value:area,pairPath,next}=step;
    assert(active && active.account===account && active.doc===doc && active.areas.includes(area),
      'ตรวจ Rich Menu ของบัญชีนี้ในหน้าเดียวกันก่อนแตะปุ่ม');
    const menu=active;
    if(pairPath!==undefined||next!==undefined){
      assert(typeof pairPath==='string' && /^\/(?![\/\\])/.test(pairPath) &&
        new URL(pairPath,APP).origin===APP && valid(next) && next!==menu.id,
        'ระบุพาธ POST ผูกบัญชีและรหัสเมนูใหม่');
    }
    record.expected=next ? menu.id+' → '+next : menu.id+' · '+area;
    const point=await inspect(menu,account,record,area);
    const target=menu.element.locator('[data-menu-area="'+area+'"]');
    const events=await target.evaluateHandle(el=>{
      const result={touch:false,click:false};
      el.addEventListener('touchstart',e=>{if(e.isTrusted) result.touch=true;},{once:true,capture:true});
      el.addEventListener('click',e=>{if(e.isTrusted) result.click=true;},{once:true,capture:true});
      return result;
    });
    let response;
    try {
      const url=pairPath && new URL(pairPath,APP).href;
      [response]=await Promise.all([
        url && page.waitForResponse(r=>r.url()===url && r.request().method()==='POST' &&
          r.frame()===page.mainFrame(),{timeout:4000}),
        point ? page.touchscreen.tap(point.x,point.y) : target.tap()
      ]);
      const {touch,click}=await events.jsonValue();
      verify(touch&&click,record,'menu_gesture','ไม่พบทั้งการแตะและการเลือกปุ่ม Rich Menu');
      record.richMenu={id:menu.id,area,touch,click,point};
    } finally {await events.dispose();}
    if(response){
      active=undefined;
      assert(response.ok(),'คำขอผูกบัญชีไม่สำเร็จ');
      const selected=await response.json();
      verify(selected?.userId===account.config.profile.userId,record,'pair_owner','ผูกเมนูผิดบัญชี');
      verify(selected.richMenuId===next,record,'pair_menu','ระบบเลือก Rich Menu ผิดหลังผูกบัญชี');
      Object.assign(record.richMenu,{selected:next,status:response.status()});
      // Wait for asynchronous UI rendering. Never inject the expected menu into the app.
      const owner=account.config.profile.userId;
      const displayed=page.locator('[data-rich-menu-id="'+next+'"][data-user-id="'+owner+'"]');
      await menu.element.and(displayed).waitFor({state:'visible',timeout:3000})
        .catch(()=>{throw Error('เว็บยังไม่แสดง Rich Menu ที่ระบบเลือกหลังผูกบัญชี');});
    }
    return true;
  };
}
module.exports={richMenu};
