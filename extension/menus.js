'use strict';
// Pure normalization shared by the Chrome panel, portable page and local runner.
// Keep only fields used by the preview. Never import a channel secret or postback payload.
(function(root){
  const check=(ok,why)=>{if(!ok)throw Error(why)};
  function clean(s,max=80) {
    check(typeof s==='string' && s.trim().length>0 && s.trim().length<=max &&
      !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s),'ตรวจชื่อและความยาวข้อความ');
    return s.trim();
  }
  function target(value,onlyLiff=false){
    const text=clean(value,2048);
    check(/^https:\/\/[^\s\\@/?#]+(?:[/?#][^\s\\]*)?$/i.test(text),'ใช้ลิงก์ HTTPS สาธารณะเท่านั้น');
    let url;
    try{url=new URL(text)}catch{throw Error('รูปแบบลิงก์ไม่ถูกต้อง')}
    check(!url.port && !url.username && !url.password && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) &&
      !/\.(?:invalid|local|localhost|test|internal|example)$/i.test(url.hostname),'ใช้ลิงก์ HTTPS สาธารณะที่ไม่มีข้อมูลเข้าสู่ระบบ');
    const liff=url.hostname==='liff.line.me';
    if(onlyLiff||liff)check(liff && /^https:\/\/liff\.line\.me\/[a-z0-9_-]+(?:[/?#]|$)/i.test(text) &&
      /^\/[A-Za-z0-9_-]+(?:\/|$)/.test(url.pathname),'ต้องใช้ https://liff.line.me/ ตามด้วย LIFF ID');
    check(liff||!/(?:^|\.)liff\.line\.me(?:\.|$)/i.test(url.hostname),'โดเมน LIFF ไม่ถูกต้อง');
    let t=text;
    for(let n=0;n<4;n++) {
      check(!/[\u0000-\u001f\u007f\\]/.test(t) && !/(?:^|[?&#;/])(?:liff\.)?(?:[a-z_.-]*token|access[_-]?key|signature|password|secret|channel[_-]?secret|client[_-]?secret|code|auth|session(?:id)?|otp|patient[_-]?id|user[_-]?id|idcard|phone|email|hn|pid|key|jwt|ticket|invite|invitation)(?:=|\/)/i.test(t) &&
        !/eyJ[\w-]{6,}\.[\w-]+\.[\w-]+/.test(t) && !/(?:^|\/)\.\.?(?:\/|[?#]|$)/.test(t),
        'พบข้อมูลส่วนตัวหรือพารามิเตอร์ยืนยันตัวตน ใช้ลิงก์สาธารณะที่สะอาด');
      if(!/%[a-f\d]{2}/i.test(t))return {href:url.href,liff,host:url.hostname};
      try{t=decodeURIComponent(t)}catch{throw Error('รหัสในลิงก์ไม่ถูกต้อง')}
    }
    throw Error('ลิงก์เข้ารหัสซ้อนมากเกินไป');
  }
  function account(s){
    if(!s)return '';
    check(typeof s==='string' && /^@[A-Za-z0-9_-][A-Za-z0-9._-]{0,62}$/.test(s),'ตรวจ @ID ของบัญชี LINE OA');
    return s;
  }
  const names={postback:'ส่งเหตุการณ์',message:'ข้อความ',richmenuswitch:'สลับเมนู',datetimepicker:'เลือกวันเวลา',clipboard:'คัดลอก',uri:'เปิดลิงก์',other:'ปุ่มอื่น'};
  function action(input,i){
    const type=Object.hasOwn(names,input?.type)?input.type:'other';
    const a={type,label:clean(input?.label||'ปุ่ม '+(i+1),80)};
    if(type==='uri'){
      try{a.uri=target(input.uri).href}
      catch{a.blocked=true}
    }
    if(type==='richmenuswitch'&&/^[A-Za-z0-9_-]{1,100}$/.test(input.richMenuAliasId||''))a.richMenuAliasId=input.richMenuAliasId;
    return a;
  }
  function menu(data,empty=false){
    const {width,height}=data?.size||{},areas=data?.areas;
    check([width,height].every(v=>Number.isInteger(v)&&v>0&&v<=10000) && width/height>=0.5 && width/height<=12,'ตรวจขนาดภาพใน size.width และ size.height');
    check(Array.isArray(areas)&&(empty||areas.length>0)&&areas.length<=20,'เลือก Rich Menu JSON ที่มี areas ระหว่าง 1 ถึง 20 ปุ่ม');
    const list=[];
    for(const [i,area] of areas.entries()){
      const {x,y,width:w,height:h}=area?.bounds||{};
      check([x,y,w,h].every(Number.isFinite)&&x>=0&&y>=0&&w>0&&h>0&&x+w<=width&&y+h<=height,'ปุ่ม '+(i+1)+' อยู่นอกภาพ');
      check(!list.some(({bounds:b})=>Math.min(x+w,b.x+b.width)-Math.max(x,b.x)>0.01&&Math.min(y+h,b.y+b.height)-Math.max(y,b.y)>0.01),'ปุ่ม '+(i+1)+' ซ้อนกัน กรุณาแก้พิกัดก่อน');
      list.push({bounds:{x,y,width:w,height:h},action:action(area.action,i)});
    }
    return {name:clean(data.name||data.chatBarText||'Rich Menu'),size:{width,height},areas:list};
  }
  function record(data){
    const project=clean(data.project,64),role=clean(data.role||'ทั่วไป',50),oa=account(data.oa);
    const m=menu(data.menu);
    const image=data.image||'';
    check(!image||typeof image==='string'&&image.length<7000000&&/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(image),'ภาพต้องเป็น PNG หรือ JPEG ไม่เกิน 5 MB');
    const overrides={};
    for(const [key,value] of Object.entries(data.overrides||{})){
      check(/^(?:0|[1-9]\d?)$/.test(key)&&+key<m.areas.length,'ตรวจตำแหน่งปุ่มลัด');
      overrides[key]=target(value,true).href;
    }
    const alias=data.alias||'';
    check(typeof alias==='string'&&/^[A-Za-z0-9_-]{0,100}$/.test(alias),'ตรวจชื่อเมนูสำหรับสลับแท็บ');
    return {project,role,oa,menu:m,image,overrides,alias};
  }
  function id(r){return JSON.stringify([r.project,r.role])}
  function quick(project,role,oa,uri,label){
    const href=target(uri,true).href;
    return record({project,role,oa,menu:{name:'ปุ่มลัด LIFF',size:{width:300,height:90},areas:[
      {bounds:{x:0,y:0,width:300,height:90},action:{type:'uri',label:label||'เปิด LIFF',uri:href}}
    ]}});
  }
  function kind(a){
    if(a.type!=='uri')return names[a.type]||names.other;
    if(a.blocked||!a.uri)return 'ปิดการเปิด';
    return target(a.uri).liff?'LIFF':'เว็บภายนอก';
  }
  function bundle(data){
    check(data?.format==='oa-lab-menus/1'&&Array.isArray(data.menus)&&data.menus.length>0&&data.menus.length<=60,'รูปแบบชุดเมนูไม่ถูกต้อง');
    const menus=data.menus.map(record);
    check(new Set(menus.map(id)).size===menus.length,'ชื่อโครงการและเมนูซ้ำกันในชุด');
    return menus;
  }
  const api={id,kind,target,menu,record,quick,bundle,account};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.OAMenus=api;
})(globalThis);
