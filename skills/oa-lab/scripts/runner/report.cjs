'use strict';
// Local evidence may contain fixture data. The shareable PDF uses only counts,
// case numbers, known vocabulary and dates. Never embed page or manifest text.
const escape = value => String(value ?? '').replace(/[&<>"']/g,
  c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const levels=require('./levels.cjs');
const control=require('./control.cjs');
const labels = {regression:'จากผ่านเป็นไม่ผ่าน',fixed:'แก้แล้วผ่าน',new:'เพิ่มใหม่',missing:'ขาดจากรอบนี้',unchanged:'ผลเดิม'};
const actions = {expectRichMenu:'ตรวจเมนูตามบัญชี',tapRichMenu:'แตะพื้นที่ Rich Menu',observeReports:'เปิดหน้าติดตาม',expectReportChange:'ตรวจการเปลี่ยนแปลงรายฉบับ',
  expectRetained:'ตรวจฟอร์มหลังแตะ',quoteMessage:'จำลองการอ้างข้อความ',expectReply:'ตรวจคำตอบตามการ์ด',
  expectDelivery:'ตรวจขั้นส่งข้อความจำลอง',checkLiffInit:'ตรวจการเริ่มต้น LIFF',open:'เปิด LIFF',click:'กดปุ่ม',fill:'กรอกข้อมูล',expectURL:'ตรวจเส้นทาง',
  expectVisible:'ตรวจการแสดงผล',expectText:'ตรวจข้อความ',expectContainsText:'ค้นหาข้อความ',
  expectHidden:'ตรวจว่าซ่อนอยู่',expectAbsentText:'ตรวจว่าไม่มีข้อความ',expectNoRequest:'ตรวจว่าไม่ส่งคำขอ',
  expectAPI:'ตรวจผล API',expectChecked:'ตรวจตัวเลือก',expireSession:'จำลองหมดเวลา',expectLoggedIn:'ตรวจสถานะเข้าระบบ',
  switchUser:'สลับผู้ใช้',back:'ย้อนกลับ',reload:'เปิดหน้าอีกครั้ง',attachDemo:'แนบเอกสารจำลอง',
  expectDisabled:'ตรวจว่าปิดปุ่ม',expectSentCount:'ตรวจจำนวนข้อความ',attempt:'รอบส่ง',checkpoint:'จุดเริ่มนับ',
  expectRequestCount:'ตรวจจำนวนคำขอ',expectSent:'ตรวจการส่งข้อความจำลอง',expectClosed:'ตรวจการปิดหน้าต่าง'};

function mobile(item) {
  const v=item?.verification;
  if (typeof v?.reference==='string' && v.reference.trim() &&
      typeof v.checkedAt==='string' && Number.isFinite(Date.parse(v.checkedAt))) {
    if (v.device==='verified') return 'ยืนยันบนมือถือแล้ว';
    if (v.device==='failed') return 'มือถือไม่ผ่าน';
  }
  return 'รอตรวจบนมือถือ';
}
function simulated(item) {
  if(control.detected(item))return 'ตรวจพบตามคาด';
  if(item.control?.status==='missed')return 'ตรวจไม่พบปัญหาที่ตั้งไว้';
  if(item.control)return 'ผิดขั้นหรือผิดสาเหตุ';
  if(item.failureKind==='configuration') return 'การตั้งค่าไม่ถูกต้อง';
  if(item.failureKind==='liff-startup') return 'เริ่ม LIFF ไม่สำเร็จ';
  return item.passed ? 'จำลองผ่าน' : 'จำลองไม่ผ่าน';
}
const modes={browser:'เบราว์เซอร์',full:'เต็มจอ',liff:'LINE LIFF จำลอง',responsive:'Responsive'};
function size(value) {
  return [value?.width,value?.height].every(n=>Number.isSafeInteger(n) && n>0 && n<=2048)
    ? value.width+' × '+value.height : '';
}
function displayInfo({display}) {
  if(!display || !Object.hasOwn(modes,display.mode)) return [];
  return [modes[display.mode],size(display.screen),size(display.viewport)];
}
function displayLabel(item) {
  const [mode,screen,viewport]=displayInfo(item);
  return mode && screen && viewport ? mode+' · จอ '+screen+' · เว็บ '+viewport+' px' : '';
}
function participants(item) {
  const first={id:item.user,role:item.role,branch:item.branch};
  return [first,...(item.actors||[]).filter(a=>a.id!==item.user)];
}
function who(id,role,branch) {
  return [id,role && 'บทบาท '+role,branch && 'สาขา '+branch].filter(Boolean).join(' · ');
}
function roster(item) {
  return participants(item).map(a=>who(a.id,a.role,a.branch)).join(' / ');
}
function isDenial(step) {
  return step.passed && step.action==='expectAPI' && /^4[0-9]{2}$/.test(step.expected) &&
    String(step.actual).split(', ').every(status=>status===step.expected);
}
function summaryStep(step,i,matched=false) {
  const actor=who(step.actor,step.role,step.branch);
  const info=step.richMenu;
  const timing=step.tracking??step.observerTiming;
  const observation=Number.isSafeInteger(timing?.observerWaitMs) ? [
    step.tracking && step.value,
    step.tracking?.operation==='reopen' && 'เปิดซ้ำ · คงเวลาเดิม',
    timing.observedAfterMs===null ? 'ไม่พบสถานะที่คาด' :
      'พบสถานะหลัง '+timing.observedAfterMs+' ms',
    'รอตรวจ '+timing.observerWaitMs+' ms จาก '+timing.observerTimeoutMs+' ms',
    timing.recheckedAfterMs!==undefined && 'ตรวจซ้ำหลัง '+timing.recheckedAfterMs+' ms'
  ].filter(Boolean).join(' · ') : '';
  const detail=info?.selected?info.id+' → '+info.selected:
    info?.areas?info.id+' · '+info.areas.length+' ปุ่ม':info?.area?info.id+' · '+info.area:
    isDenial(step)?'ปฏิเสธตามคาด · HTTP '+step.expected:'';
  return [i+1,stepTitle(step),detail,observation,step.at && time(step.at)+' น.',actor,matched?'ตรวจพบตามคาด':step.passed?'ผ่าน':'ไม่ผ่าน'].filter(Boolean).join(' · ');
}
function failure(item) {
  const step=item.steps[item.failedStep-1];
  return step ? {expected:step.expected ?? 'ดูเงื่อนไขของขั้นตอน',actual:step.actual ?? step.error ?? item.errors[0] ?? 'ไม่พบผลลัพธ์'} : null;
}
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
summary small{display:block;padding-left:18px;color:#526876}
.timeline{padding-left:0;list-style:none;font-size:14px;font-variant-numeric:tabular-nums}
.timeline li{padding:5px 9px;border-left:3px solid #8acdbd;margin:3px 0;background:#f3f8f8}
.timeline li.fail{border-color:#bb3d21;background:#fdf1ed}
.problem{border:1px solid #f0c5b8;border-radius:9px;padding:12px}
dl{display:grid;grid-template-columns:5em auto;gap:6px;margin:6px 0}
dt{font-weight:600}dd{margin:0;white-space:pre-wrap}
  .dashboard{margin:18px 0 12px;background:#fff;border:1px solid #cbdbdf;border-radius:12px;overflow:hidden;break-inside:avoid}
  .dashboard caption{text-align:left;font-size:18px;font-weight:700;padding:12px 14px 8px}
  .dashboard th,.dashboard td{font-variant-numeric:tabular-nums;text-align:right;padding:9px 14px;white-space:nowrap}
  .dashboard th:first-child{text-align:left}
  .dashboard tbody th{background:#fff}
  .dashboard td{font-weight:650}
  .dashboard tr:last-child>*{border:0}
  .dashboard .bar{width:47%}
  .bar div{height:10px;border-radius:4px;background:#e5edf0;display:flex;overflow:hidden}
  .bar i{background:#087659}.bar i+i{background:#b32d27}
  .detected{color:#205c98}
  .bar i.controlBar{background:#3776b8;order:1}.bar i:nth-child(2){order:2}
  .timeline li.detected,.problem.detected{border-color:#8cb8de;background:#f0f7fc}
  .controlNote{display:flex;gap:4px 20px;align-items:baseline;flex-wrap:wrap;background:#ebf4fc;padding:10px 14px;margin:0;color:#254f74}
  .controlNote strong{font-size:17px}
  .checks{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:4px 18px}
  .checks li{display:grid;grid-template-columns:1fr auto;gap:2px 6px;padding:6px 0;border-bottom:1px solid #e0ebef}
  .checks small{grid-column:1/-1;color:#526876}
  :focus-visible{outline:3px solid #137fa5;outline-offset:2px}
  @media screen and (max-width:440px){
    .dashboard .wide{display:none}
    .dashboard tr>:not(:first-child){white-space:nowrap}
    .dashboard tr>th:first-child{min-width:72px}
  }
  @media screen and (max-width:650px){
    body{padding:12px;font-size:14px}header{padding:14px}h1{font-size:21px}
    .dashboard .bar{display:none}
    .dashboard th,.dashboard td{padding:9px 4px;font-size:13px;white-space:normal}
    .dashboard th:first-child{padding-left:8px}.dashboard tr>*:last-child{padding-right:8px}
    .dashboard caption{font-size:16px;padding:10px}
    section,summary{padding:10px}
  }
@media print{
  .dashboard{margin:8px 0}.dashboard th,.dashboard td{padding:4px 7px}.dashboard caption{font-size:12pt;padding:5px 8px}
  .dashboard .bar{width:37%}
  body{padding:0;background:white;font-size:10pt;-webkit-print-color-adjust:exact}
  header{padding:16px 20px}h1{font-size:21pt}h2{font-size:14pt}.metrics div,.diff div{min-width:0;padding:9px 11px}
  .diff{font-size:9pt}.metrics strong{font-size:19pt}table{break-inside:auto;font-size:9pt}td,th{padding:5px 4px}
}`;

function dashboard(report) {
  const counts=levels.summary(report);
  const c=control.summary(report);
  const column=c.total?'<th><span class="wide">ตรวจพบ</span>ตามคาด</th>':'';
  const denials=report.results.flatMap(row=>row.steps||[]).filter(isDenial).length;
  const access=denials?`<p class="controlNote">API จำลองปฏิเสธตามคาด ${denials} ขั้นตอน</p>`:'';
  const note=c.total?`<p class="controlNote"><strong>ตรวจพบตามคาด ${c.detected}/${c.total}</strong><span>ตรวจไม่พบ ${c.missed} · ผิดขั้นหรือผิดสาเหตุ ${c.mismatch}</span></p>`:'';
  const rows=Object.entries(counts).map(([key,row])=>{
    const bar=value=>Math.round(10000*value/report.total)/100;
    return `<tr data-level="${key}"><th scope="row">${levels.names[key]}</th>
      <td class="bar" aria-hidden="true"><div><i style="width:${bar(row.verified)}%"></i><i style="width:${bar(row.failed)}%"></i><i class="controlBar" style="width:${bar(row.detected||0)}%"></i></div></td>
      <td class="${row.verified?'pass':''}">${row.verified}</td>${c.total?`<td class="detected">${key==='simulation'?c.detected:'—'}</td>`:''}<td class="${row.failed?'fail':''}">${row.failed}</td><td>${row.pending}</td></tr>`;
  }).join('');
  return `<div class="dashboard"><table><caption>ผลตามแหล่งหลักฐาน</caption><thead>
    <tr><th>แหล่งข้อมูล</th><th class="bar" aria-hidden="true"></th><th>ผ่าน</th>${column}<th>ไม่ผ่าน</th><th>รอตรวจ</th></tr>
    </thead><tbody>${rows}</tbody></table>${note}${access}</div>`;
}
function evidence(item) {
  const values=levels.keys.filter(k=>k!=='device').map(k=>{
    const {status,reference,checkedAt}=levels.observation(item,k);
    const cls=status==='verified'?'pass':status==='failed'?'fail':'';
    return `<li><span>${levels.fields[k]}</span> <b class="${cls}">${levels.labels[status]}</b>
      ${reference?`<small>${escape(reference)} · ${time(checkedAt)} น.</small>`:''}</li>`;
  }).join('');
  return `<h3>หลักฐานจากผู้ทดสอบ</h3><p>LINE จริง · ${levels.labels[levels.status(item).line]}</p>
    <ul class="checks">${values}</ul>`;
}
function overview(report,shareable) {
  const {started,total,passed,comparison}=report;
  const projects=new Set(report.results.map(item=>item.project)).size;
  const accounts=new Set(report.results.flatMap(item=>participants(item).map(a=>a.id))).size;
  const controls=control.summary(report);
  const count=controls.total
    ? [total>controls.total?'ผ่านกรณีปกติ '+passed+'/'+(total-controls.total):'', 'ตรวจพบตามคาด '+controls.detected+'/'+controls.total, 'ต้องตรวจแก้ '+(total-passed-controls.detected)].filter(Boolean).join(' · ')
    : null;
  const rate=passed===total ? 100 : Math.min(99.9,Math.round(1000*passed/total)/10);
  const cards=entries=>entries.map(([label,value,cls])=>`<div><strong class="${cls}">${value}</strong>${label}</div>`).join('');
  return `<!doctype html><html lang="th"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; base-uri 'none'">
    <title>OA Lab · รายงานผลการทดสอบ</title><style>${style}</style></head><body>
    <header><div class="brand">OA Lab &nbsp; / &nbsp; รายงานผลทดสอบ</div>
    <h1>ผลทดสอบเส้นทางจาก Rich Menu ไปยัง LIFF</h1>
    <p>${time(started)} น. กรุงเทพฯ &nbsp; · &nbsp; ${projects} โครงการ &nbsp; · &nbsp; ${accounts} รหัสผู้ใช้จำลอง</p>
    <p>${count||'ผ่านในตัวจำลอง '+passed+' จาก '+total+' กรณี · '+rate+'%'}</p></header>
    ${dashboard(report)}
    <p>ทดสอบด้วย ${report.engine==='webkit'?'WebKit':'Chrome'} บนคอมพิวเตอร์ โดยจำลอง LIFF และโปรไฟล์มือถือ
    ตัวรันไม่ส่งข้อความผ่าน LINE จริง อีกสามแถวใช้หลักฐานที่ผู้ทดสอบบันทึกแยก</p>
    <p><strong>รอตรวจรับทุกกรณี</strong> · LINE จริงต้องยืนยันครบทั้งกดส่ง รับคำขอ ปรากฏในแชต เปิดอ่าน และไม่มีข้อความซ้ำ</p>
    ${comparison ? `<h2>เทียบกับรอบ ${time(comparison.baselineStarted)} น.</h2>
    <div class="diff">${cards(Object.entries(labels).map(([key,label])=>[label,comparison[key],
      key==='missing'||key==='regression' ? 'fail' : key==='fixed' ? 'pass' : '']))}</div>
    <p>เทียบโครงการ ผู้ร่วมทดสอบ บทบาท สาขา ระบบปฏิบัติการ รุ่นอุปกรณ์ โหมด และขนาดที่กำหนด กรณีที่ขาดไม่นับในอัตราผ่านรอบนี้</p>` : ''}
    ${shareable ? '' : `<nav><a href="review.html">บันทึกผลจากผู้ทดสอบ</a><a href="report.pdf">สรุป PDF</a><a href="report.csv">ตาราง CSV</a><a href="report.json">ข้อมูล JSON</a></nav>`}`;
}
function image(file,title) {
  if (!/^case-\d+-(ios|android)(-open|-observer-\d+|-step-\d+)?\.png$/.test(file)) return '';
  return `<figure><figcaption>${title}</figcaption><a href="${file}"><img alt="ภาพหลักฐาน"
    loading="lazy" src="${file}"></a></figure>`;
}
function render(report) {
  let html=overview(report,false);
  html+='<h2>หลักฐานรายกรณี</h2><p>เลือกแถวเพื่อดูภาพและคำสั่งทดสอบ ภาพและข้อมูลภายในเครื่องอาจมีข้อมูลส่วนตัว ใช้ PDF เมื่อต้องแชร์สรุป</p>';
  report.results.forEach((item,index)=>{
    const change=report.comparison?.changes[index];
    const {menu,profile,device,passed,steps,events,errors,failedStep,verification}=item;
    const detected=control.detected(item);
    const matched=i=>detected && i+1===failedStep;
    const tone=passed?'pass':detected?'detected':'fail';
    const issue=failure(item);
    const shots=steps.flatMap((step,i)=>[
      image(step.screenshot,`${i+1} · ${stepTitle(step)} · ${matched(i)?'<b class="detected">ตรวจพบตามคาด</b>':verdict(step.passed)}`),
      step.observerScreenshot?image(step.observerScreenshot,`${i+1} · หน้าผู้ติดตาม`):''
    ]);
    if (item.screenshot!==steps.at(-1)?.screenshot) shots.push(image(item.screenshot,'เมื่อจบกรณี'));
    const timeline=steps.map((step,i)=>`<li class="${step.passed?'':tone}">${escape(summaryStep(step,i,matched(i)))}</li>`).join('');
    const manual=mobile(item);
    html+=`<details${passed||detected?'':' open'}><summary>${number(index)} &nbsp; <b class="${tone}">${simulated(item)}</b>
      &nbsp; <strong>${escape(menu.label)}</strong> · ${escape(profile.displayName)} · ${escape(device)}
      ${item.role?' · '+escape(item.role):''}${item.branch?' · สาขา '+escape(item.branch):''}
      ${change?' · '+labels[change.status]:''}
      <small>${[displayLabel(item),manual,'รอตรวจรับ'].filter(Boolean).map(escape).join(' · ')}</small></summary><section>
      <p>${[item.project,item.platform,roster(item)].map(escape).join(' · ')}</p>
      ${manual==='รอตรวจบนมือถือ'?'':`<p>ผู้ทดสอบบันทึกผลมือถือ · ${time(verification.checkedAt)} น. · อ้างอิง ${escape(verification.reference)}</p>`}
      ${evidence(item)}
      ${issue?`<div class="problem ${tone}"><b class="${tone}">ขั้นที่ ${failedStep} · ${stepTitle(steps[failedStep-1])}</b>
        ${item.control?`<p>กำหนดให้ตรวจพบที่ขั้น ${escape(item.control.step)} · ${escape(item.control.code)}<br>พบจริง · ${escape(steps[failedStep-1].failureCode||'ไม่มีรหัสที่ตรงเกณฑ์')}</p>`:''}
        <dl><dt>ผลที่คาด</dt><dd>${escape(issue.expected)}</dd>
        <dt>ผลที่พบ</dt><dd>${escape(issue.actual)}</dd></dl></div>
        <pre class="${tone}">${escape(item.current)}\n${escape(errors.join('\n'))}</pre>`:''}
      <h3>ลำดับเหตุการณ์ · เวลากรุงเทพฯ</h3><ol class="timeline">${timeline}</ol>
      <div class="shots">${shots.join('')}</div>
      <details><summary>ขั้นตอนและคำสั่ง LIFF</summary><pre>${escape(JSON.stringify({steps,events},null,2))}</pre></details>
      </section></details>`;
  });
  if(report.comparison?.missing) {
    html+='<h2>กรณีที่ขาดจากรอบนี้</h2>';
    for(const item of report.comparison.changes.filter(c=>c.status==='missing')) {
      html+='<p>'+[item.project,roster(item),item.platform,item.device,displayLabel(item)].filter(Boolean).map(escape).join(' · ')+' · รอบก่อน '+verdict(item.before)+'</p>';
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
  const rows=[['กรณี','โครงการ','รหัสผู้ใช้จำลอง','ระบบ','ผลรอบนี้','ขั้นที่ผิดพลาด','การทดสอบ','ผลรอบก่อน','การเปลี่ยนแปลง',
    'บทบาท','สาขา','ผู้ร่วมทดสอบ','ผลจำลอง','ผลมือถือที่ผู้ทดสอบบันทึก','อ้างอิงมือถือ','เวลาตรวจมือถือ','ตรวจรับ',
    'ผลที่คาด','ผลที่พบ','ลำดับเหตุการณ์ เวลากรุงเทพฯ','รุ่นอุปกรณ์','โหมด','จอ (CSS px)','เว็บ (CSS px)','LINE จริง',
    ...levels.keys.filter(k=>k!=='device').flatMap(k=>[levels.fields[k],'รหัส '+levels.fields[k],'เวลา '+levels.fields[k]])]];
  const result=v=>v==null?'':v?'ผ่าน':'ไม่ผ่าน';
  (report.comparison?.changes ?? report.results).forEach((record,index)=>{
    const item=report.results[index];
    const issue=item && failure(item);
    const verified=item && mobile(item)!=='รอตรวจบนมือถือ' ? item.verification : null;
    const [mode,screen,viewport]=displayInfo(record);
    rows.push([item ? number(index) : '',record.project,record.user,record.platform,item?.control?simulated(item):result(item?.passed),item?.failedStep,
      item?.failedStep ? stepTitle(item.steps[item.failedStep-1]) : '',result(record.before),labels[record.status],
      record.role,record.branch,roster(record),item && simulated(item),item && mobile(item),verified?.reference,
      verified?.checkedAt,item && 'รอตรวจรับ',issue?.expected,issue?.actual,item?.steps.map((s,i)=>summaryStep(s,i,control.detected(item)&&i+1===item.failedStep)).join(' | '),record.device,mode,screen,viewport,
      item && levels.labels[levels.status(item).line],
      ...levels.keys.filter(k=>k!=='device').flatMap(k=>{
        if(!item) return ['','',''];
        const v=levels.observation(item,k);
        return [levels.labels[v.status],v.reference,v.checkedAt];
      })]);
  });
  return '\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
};

render.shareable = report => {
  const projects=new Map(),users=new Map(),roles=new Map(),branches=new Map();
  function code(map,id) {
    if (!map.has(id)) map.set(id,map.size+1);
    return map.get(id);
  }
  const rows=(report.comparison?.changes ?? report.results).map((record,i)=>{
    const item=report.results[i];
    const issue=item?.failureKind==='liff-startup'?'เริ่ม LIFF ไม่สำเร็จ':Number.isSafeInteger(item?.failedStep) && item.steps[item.failedStep-1] ?
      `${item.failedStep} · ${stepTitle(item.steps[item.failedStep-1])}` : '—';
    const identities=participants(record).map(a=>[
      'U'+code(users,a.id),a.role && 'R'+code(roles,a.role),a.branch && 'B'+code(branches,a.branch)
    ].filter(Boolean).join(' / '));
    const [mode,,viewport]=displayInfo(record);
    return `<tr><td>${item ? number(i) : '—'}</td><td>P${code(projects,record.project)} / ${identities.join('<br>')}</td>
      <td>${record.platform==='ios' ? 'iOS' : 'Android'}${mode && viewport ? '<br>'+mode+'<br>'+viewport+' px':''}</td><td>${item?.control?`<b class="${control.detected(item)?'detected':'fail'}">${simulated(item)}</b>`:verdict(item?.passed??null)}</td>
      <td>${issue}</td><td>${item ? levels.labels[levels.status(item).qaApi] : '—'}</td>
      <td>${item ? levels.labels[levels.status(item).line] : '—'}</td><td>${item ? mobile(item) : '—'}</td>
      ${report.comparison ? `<td>${labels[record.status]}</td>` : ''}</tr>`;
  });
  return overview(report,true)+`<h2>ผลรายกรณี</h2>
    <p>P โครงการ · U ผู้ใช้ · R บทบาท · B สาขา ใช้รหัสเฉพาะในรายงานนี้</p>
    <table><thead><tr><th>กรณี</th><th>รหัสโครงการและผู้ใช้</th><th>ระบบและพื้นที่เว็บ</th><th>จำลอง</th><th>ขั้นที่ตรวจพบ</th><th>API QA</th><th>LINE</th><th>ผลมือถือ</th>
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
