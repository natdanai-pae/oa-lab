'use strict';
// Standalone offline form. Only a case number, controlled labels, validation-safe
// references, timestamps and the report digest are embedded. No user HTML.
const {createHash}=require('node:crypto');
const levels=require('./levels.cjs');
const hash=(value,encoding)=>createHash('sha256').update(value).digest(encoding);
function edit(){
  const form=document.querySelector('form');
  const data=JSON.parse(document.querySelector('#data').textContent);
  const status=document.querySelector('#status');
  function show(row){
    const state=row.querySelector('select').value;
    row.dataset.state=state;
    const input=row.querySelector('input');
    input.required=state!=='pending';
    input.disabled=!input.required;
    if(input.disabled) input.value='';
  }
  for(const row of document.querySelectorAll('.item')){
    show(row);
    row.querySelector('select').onchange=()=>show(row);
  }
  form.oninput=()=>{status.textContent='ยังไม่ได้ส่งออกการแก้ไข';};
  form.onsubmit=e=>{
    e.preventDefault();
    const copy=structuredClone(data);
    const now=new Date().toISOString();
    for(const row of document.querySelectorAll('.item')){
      const record=copy.cases[Number(row.dataset.index)][row.dataset.key];
      const state=row.querySelector('select').value;
      const reference=row.querySelector('input').value;
      if(record.status!==state || record.reference!==reference){
        record.status=state;
        record.reference=reference;
        record.checkedAt=state==='pending'?'':now;
      }
    }
    const url=URL.createObjectURL(new Blob([JSON.stringify(copy,null,2)],{type:'application/json'}));
    const link=document.createElement('a');
    link.href=url;link.download='observations.json';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
    status.textContent='สร้างไฟล์แล้ว ใช้คำสั่งด้านล่างเพื่อออกรายงานฉบับใหม่';
  };
}
module.exports=(report,json)=>{
  const data=levels.template(report,hash(json,'hex'));
  const rows=data.cases.map((entry,i)=>{
    const inputs=levels.keys.map(k=>{
      const {status,reference}=entry[k];
      return `<div class="item" data-index="${i}" data-key="${k}">
        <label for="s${i}-${k}">${levels.fields[k]}</label>
        <select id="s${i}-${k}">${Object.entries(levels.labels).map(([v,t])=>
          `<option value="${v}"${v===status?' selected':''}>${t}</option>`).join('')}</select>
        <input aria-label="รหัสหลักฐาน ${levels.fields[k]}" placeholder="รหัสหลักฐาน" maxlength="32"
          pattern="[A-Za-z][A-Za-z0-9_\\-]{1,31}" value="${reference}" autocomplete="off"></div>`;
    });
    return `<fieldset><legend>กรณี ${String(i+1).padStart(3,'0')} · ${report.results[i].platform==='ios'?'iOS':'Android'}</legend>
      ${inputs[0]}<h2>LINE จริง</h2>${inputs.slice(1,-1).join('')}<hr>${inputs.at(-1)}</fieldset>`;
  }).join('');
  const script='('+edit.toString()+')()';
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${hash(script,'base64')}'; base-uri 'none'; form-action 'none'">
  <title>OA Lab · บันทึกผลนอกตัวจำลอง</title><style>
  *{box-sizing:border-box}body{max-width:760px;margin:auto;padding:24px 16px;font:16px/1.55 system-ui,sans-serif;color:#12344b;background:#f3f7f8}
  h1{font-size:24px}h2,legend{font-size:17px;font-weight:700}a{color:#006c53}p{color:#526876}
  fieldset{min-inline-size:0;background:white;padding:12px 16px;border:1px solid #c2d2d7;border-radius:12px;margin:22px 0}
  .item{display:grid;grid-template-columns:1fr 120px 180px;gap:10px;padding:5px;align-items:center}
  select,input,button{min-width:0;max-width:100%;font:inherit;padding:8px;border:1px solid #b8cbd0;border-radius:7px;background:white;color:inherit}
  input:disabled{background:#f3f7f8}button{background:#006c53;color:white;padding:10px 22px;cursor:pointer}
  [data-state=failed] select{color:#b32d27}[data-state=verified] select{color:#006c53}hr{border:0;border-top:1px solid #dae4e7}
  code{display:block;overflow-wrap:anywhere;background:#12344b;color:white;padding:14px;font-size:14px}
  @media(max-width:580px){.item{grid-template-columns:1fr 1fr}.item label{grid-column:1/-1}}
  </style></head><body><a href="report.html">กลับไปรายงาน</a>
  <h1>บันทึกผลนอกตัวจำลอง</h1>
  <p>เทียบเลขกรณีกับรายงาน บันทึกเฉพาะขั้นที่ตรวจเองแล้วด้วยรหัสหลักฐาน เช่น QA-100 เว้นขั้นที่ไม่มีข้อมูลไว้ที่ “รอตรวจ” ห้ามใส่ชื่อ ลิงก์ หรือรหัสลับ</p>
  <p>ผล LINE จะผ่านเมื่อครบทั้งห้าขั้น เวลาในไฟล์คือเวลาส่งออกการแก้ไข หน้านี้ทำงานในเครื่องและไม่ส่งข้อความ</p>
  <form>${rows}<button>ส่งออก observations.json</button><p role="status" id="status"></p></form>
  <p>ย้ายไฟล์ที่ดาวน์โหลดไปยังโฟลเดอร์ OA Lab แล้วเปลี่ยน RUN เป็นที่อยู่โฟลเดอร์รายงานต้นฉบับ ใช้ชื่อโฟลเดอร์ใหม่แทน NEW</p>
  <code>npm run device -- record RUN observations.json NEW</code>
  <script id="data" type="application/json">${JSON.stringify(data).replaceAll('<','\\u003c')}</script>
  <script>${script}</script></body></html>`;
};
