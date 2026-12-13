'use strict';
// Local evidence may contain fixture data. The shareable PDF uses only counts,
// case numbers, known vocabulary and dates. Never embed page or manifest text.
const escape = value => String(value ?? '').replace(/[&<>"']/g,
  c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels = {regression:'จากผ่านเป็นไม่ผ่าน',fixed:'แก้แล้วผ่าน',new:'เพิ่มใหม่',missing:'ขาดจากรอบนี้',unchanged:'ผลเดิม'};
const actions = {checkLiffInit:'ตรวจการเริ่มต้น LIFF',open:'เปิด LIFF',click:'กดปุ่ม',fill:'กรอกข้อมูล',expectURL:'ตรวจเส้นทาง',
  expectVisible:'ตรวจการแสดงผล',expectText:'ตรวจข้อความ',expectContainsText:'ค้นหาข้อความ',
  expectSent:'ตรวจการส่งข้อความจำลอง',expectClosed:'ตรวจการปิดหน้าต่าง'};
function stepTitle(step) {
  return Object.hasOwn(actions,step.action) ? actions[step.action] : 'ตรวจขั้นตอน';
}
function time(iso) {
  return new Date(iso).toLocaleString('th-TH',{dateStyle:'medium',timeStyle:'medium',timeZone:'Asia/Bangkok'});
}
function number(index) {
  return String(index+1).padStart(3,'0');
}
function verdict(pass) {
  if (pass===null) return '—';
  return pass ? '<b class="pass">ผ่าน</b>' : '<b class="fail">ไม่ผ่าน</b>';
}
const style = `
*{box-sizing:border-box}
body{margin:0 auto;max-width:1040px;padding:32px 20px;color:#183149;background:#f3f7f8;
  font:15px/1.6 -apple-system,"Thonburi","Noto Sans Thai",sans-serif;overflow-wrap:anywhere}
header{background:#12344b;color:#fff;border-radius:16px;padding:24px 28px;border-left:6px solid #44d5ad}
.brand{font-size:13px;letter-spacing:1.8px;font-weight:700;color:#94f6d3}
h1{margin:8px 0 0;font-size:27px}h2{margin:22px 0 8px;font-size:19px}p{margin:6px 0 12px;color:#516477}
header p{color:#d3e9ef;margin:3px 0}.metrics,.diff{display:flex;gap:10px;margin:14px 0;flex-wrap:wrap}
.metrics div,.diff div{flex:1;min-width:100px;padding:12px 16px;border:1px solid #d6e3e7;background:#fff;border-radius:10px}
.metrics strong,.diff strong{display:block;font-size:28px;line-height:1.2;font-variant-numeric:tabular-nums}
.diff strong{font-size:20px}.pass,a{color:#006c53}.fail{color:#b32d27}a{font-weight:600}
nav a{display:inline-block;margin-right:16px}summary{cursor:pointer;padding:13px 16px}details{border:1px solid #dde4e9;
  border-radius:10px;background:white;margin:8px 0}details[open]>summary{background:#e5f2f0}
section{padding:4px 16px 14px}.shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(185px,100%),1fr));gap:15px}
figure{margin:0;max-width:305px}figcaption{margin-bottom:6px;font-size:14px}img{width:100%;border:1px solid #dde4e9;
  border-radius:6px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f4f6f7;padding:12px;font-size:13px}
table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:7px;border-bottom:1px solid #dce5ea}
th{color:#28546d;background:#eaf1f5}table,header,.metrics,.diff,h2,tr{break-inside:avoid}h2{break-after:avoid}
@media print{
  body{padding:0;background:white;font-size:10pt;-webkit-print-color-adjust:exact}
  header{padding:16px 20px}h1{font-size:21pt}h2{font-size:14pt}.metrics div,.diff div{min-width:0;padding:9px 11px}
  .diff{font-size:9pt}.metrics strong{font-size:19pt}table{break-inside:auto}
}`;

function overview(report,shareable) {
  const {started,total,passed,comparison}=report;
  const projects=new Set(report.results.map(item=>item.project)).size;
  const accounts=new Set(report.results.map(item=>item.user)).size;
  const rate=passed===total ? 100 : Math.min(99.9,Math.round(1000*passed/total)/10);
  const stats=[
    ['กรณีที่ทดสอบ',total,''],['ผ่าน',passed,'pass'],['ไม่ผ่าน',total-passed,'fail'],
    ['อัตราผ่าน',rate+'%','']
  ];
  const cards=entries=>entries.map(([label,value,cls])=>`<div><strong class="${cls}">${value}</strong>${label}</div>`).join('');
  return `<!doctype html><html lang="th"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; base-uri 'none'">
    <title>OA Lab · รายงานผลการทดสอบ</title><style>${style}</style></head><body>
    <header><div class="brand">OA LAB &nbsp;/&nbsp; OFFLINE TEST REPORT</div>
    <h1>ผลทดสอบเส้นทางจาก Rich Menu ไปยัง LIFF</h1>
    <p>${time(started)} น. กรุงเทพฯ &nbsp; · &nbsp; ${projects} โครงการ &nbsp; · &nbsp; ${accounts} รหัสผู้ใช้จำลอง</p></header>
    <div class="metrics">${cards(stats)}</div>
    <p>ทดสอบด้วย Chrome บนคอมพิวเตอร์ โดยจำลอง LIFF และโปรไฟล์มือถือ
    ไม่มีการล็อกอินหรือส่งข้อความผ่าน LINE จริง ผลนี้ยังไม่ยืนยันการใช้งานบนมือถือจริง</p>
    ${comparison ? `<h2>เทียบกับรอบ ${time(comparison.baselineStarted)} น.</h2>
    <div class="diff">${cards(Object.entries(labels).map(([key,label])=>[label,comparison[key],
      key==='missing'||key==='regression' ? 'fail' : key==='fixed' ? 'pass' : '']))}</div>
    <p>จับคู่ด้วยรหัสโครงการ รหัสผู้ใช้ และระบบปฏิบัติการ กรณีที่ขาดไม่นับในอัตราผ่านรอบนี้</p>` : ''}
    ${shareable ? '' : `<nav><a href="report.pdf">สรุป PDF</a><a href="report.csv">ตาราง CSV</a><a href="report.json">ข้อมูล JSON</a></nav>`}`;
}
function image(file,title) {
  if (!/^case-\d+-(ios|android)(-open|-step-\d+)?\.png$/.test(file)) return '';
  return `<figure><figcaption>${title}</figcaption><a href="${file}"><img alt="ภาพหลักฐาน"
    loading="lazy" src="${file}"></a></figure>`;
}
function render(report) {
  let html=overview(report,false);
  html+='<h2>หลักฐานรายกรณี</h2><p>เลือกแถวเพื่อดูภาพและคำสั่งทดสอบ ภาพและข้อมูลภายในเครื่องอาจมีข้อมูลส่วนตัว ใช้ PDF เมื่อต้องแชร์สรุป</p>';
  report.results.forEach((item,index)=>{
    const change=report.comparison?.changes[index];
    const {menu,profile,device,passed,steps,events,errors,failedStep}=item;
    const shots=steps.map((step,i)=>image(step.screenshot,`${i+1} · ${stepTitle(step)} · ${verdict(step.passed)}`));
    if (item.screenshot!==steps.at(-1)?.screenshot) shots.push(image(item.screenshot,'เมื่อจบกรณี'));
    html+=`<details${passed?'':' open'}><summary>${number(index)} &nbsp; ${verdict(passed)}
      &nbsp; <strong>${escape(menu.label)}</strong> · ${escape(profile.displayName)} · ${escape(device)}
      ${change?' · '+labels[change.status]:''}</summary><section>
      <p>${[item.project,item.user,item.platform].map(escape).join(' · ')}</p>
      ${failedStep?`<pre class="fail">ขั้นที่ ${failedStep} · ${escape(item.current)}\n${escape(errors.join('\n'))}</pre>`:''}
      <div class="shots">${shots.join('')}</div>
      <details><summary>ขั้นตอนและคำสั่ง LIFF</summary><pre>${escape(JSON.stringify({steps,events},null,2))}</pre></details>
      </section></details>`;
  });
  if(report.comparison?.missing) {
    html+='<h2>กรณีที่ขาดจากรอบนี้</h2>';
    for(const item of report.comparison.changes.filter(c=>c.status==='missing')) {
      html+='<p>'+[item.project,item.user,item.platform].map(escape).join(' · ')+' · รอบก่อน '+verdict(item.before)+'</p>';
    }
  }
  return html+'</body></html>';
}

function cell(value) {
  let str=String(value??'').replace(/[\u0000-\u001F\u007F]/g,' ');
  if (/^[\s\p{Cf}]*[=+\-@＝＋－＠]/u.test(str)) str="'"+str;
  return '"'+str.replaceAll('"','""')+'"';
}
render.csv = report => {
  const rows=[['กรณี','โครงการ','รหัสผู้ใช้จำลอง','ระบบ','ผลรอบนี้','ขั้นที่ผิดพลาด','การทดสอบ','ผลรอบก่อน','การเปลี่ยนแปลง']];
  const result=v=>v==null?'':v?'ผ่าน':'ไม่ผ่าน';
  (report.comparison?.changes ?? report.results).forEach((record,index)=>{
    const item=report.results[index];
    rows.push([item ? number(index) : '',record.project,record.user,record.platform,result(item?.passed),item?.failedStep,
      item?.failedStep ? stepTitle(item.steps[item.failedStep-1]) : '',result(record.before),labels[record.status]]);
  });
  return '\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
};

render.shareable = report => {
  const projects=new Map(),users=new Map();
  function code(map,id) {
    if (!map.has(id)) map.set(id,map.size+1);
    return map.get(id);
  }
  const rows=(report.comparison?.changes ?? report.results).map((record,i)=>{
    const item=report.results[i];
    const issue=item?.failedStep ? `${item.failedStep} · ${stepTitle(item.steps[item.failedStep-1])}` : '—';
    return `<tr><td>${item ? number(i) : '—'}</td><td>P${code(projects,record.project)} / U${code(users,record.user)}</td>
      <td>${record.platform==='ios' ? 'iOS' : 'Android'}</td><td>${verdict(item?.passed??null)}</td>
      <td>${issue}</td>${report.comparison ? `<td>${labels[record.status]}</td>` : ''}</tr>`;
  });
  return overview(report,true)+`<h2>ผลรายกรณี</h2>
    <p>P คือโครงการ และ U คือผู้ใช้ ใช้รหัสแทนชื่อเฉพาะในรายงานนี้ อ้างอิงหมายเลขกรณีเพื่อขอรายละเอียดจากทีมทดสอบ</p>
    <table><thead><tr><th>กรณี</th><th>โครงการ / ผู้ใช้</th><th>โปรไฟล์</th><th>ผล</th><th>ขั้นที่ผิดพลาด</th>
    ${report.comparison ? '<th>เทียบรอบก่อน</th>' : ''}</tr></thead><tbody>${rows.join('')}</tbody></table></body></html>`;
};
render.pdf = async (browser,report,destination) => {
  const context=await browser.newContext({offline:true,serviceWorkers:'block'});
  try {
    const page=await context.newPage();
    await page.setContent(render.shareable(report));
    await page.pdf({path:destination,format:'A4',printBackground:true,
      margin:{top:'14mm',left:'14mm',right:'14mm',bottom:'18mm'},
      displayHeaderFooter:true,headerTemplate:'<span></span>',
      footerTemplate:'<div style="width:100%;text-align:center;color:#536778;font:10px sans-serif">OA Lab &nbsp; · &nbsp; <span class="pageNumber"></span> / <span class="totalPages"></span></div>'});
  } finally { await context.close(); }
};
module.exports = render;
