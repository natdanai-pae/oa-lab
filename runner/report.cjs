// All untrusted output from the browser or manifest is rendered as plain text.
'use strict';
const safe = v => String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shot = (file,title) => !file ? '' :
  '<figure><figcaption>'+title+'</figcaption><a href="'+safe(file)+'"><img alt="'+title+'" loading="lazy" src="'+safe(file)+'"></a></figure>';
function row(item) {
  const {passed,menu,profile,project,user,platform,device,steps,events,errors,current}=item;
  return '<details'+(passed?'':' open')+'><summary><b class="'+(passed?'pass':'fail')+'">'+(passed?'ผ่าน':'ไม่ผ่าน')+
    '</b><strong>'+safe(menu.label)+'</strong><span>'+safe(profile.displayName)+'</span><span>'+safe(device)+'</span></summary>'+
    '<section><p>'+[project,user,platform,steps.length+' ขั้นตอน'].map(safe).join(' · ')+'</p>'+
    (errors.length?'<pre class="fail">'+safe([current,...errors].join('\n'))+'</pre>':'')+
    '<div>'+shot(item.openingScreenshot,'หลังเปิด LIFF จำลอง')+shot(item.screenshot,'เมื่อจบกรณี')+'</div>'+
    '<details><summary>ดูขั้นตอนและคำสั่ง LIFF</summary><pre>'+safe(JSON.stringify({steps,events},null,2))+'</pre></details></section></details>';
}
module.exports = function render(report) {
  const done=report.results.length,failed=done-report.passed;
  const timestamp = new Date(report.started).toLocaleString('th-TH',{dateStyle:'medium',timeStyle:'medium',timeZone:'Asia/Bangkok'});
  return '<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\' file:; style-src \'unsafe-inline\'">'+
    '<title>ผลทดสอบ LIFF ในเครื่อง</title><style>'+
    '*{box-sizing:border-box}body{font:15px/1.6 -apple-system,Thonburi,sans-serif;background:#f5f7f9;color:#162938;margin:0 auto;padding:30px 16px;max-width:900px}h1{margin:4px 0;font-size:26px}p{color:#536778;margin:6px 0 16px}.pass,a{color:#087454}.fail{color:#ad2926}summary{cursor:pointer;padding:13px 18px}details{border-bottom:1px solid #dde4e9;background:white}summary>*{display:inline-block;width:26%}summary>b{width:14%}section{padding:4px 18px 15px}section>div{display:flex;gap:15px}figure{flex:1;margin:0}figcaption{margin-bottom:8px;font-size:14px}img{width:100%;border:1px solid #dde4e9}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f4f6f7;padding:12px;font-size:13px}details[open]>summary{background:#e8f4ef} @media(max-width:540px){summary>*{width:36%}summary>b{width:20%}summary>span:last-child{display:block;width:100%;text-align:right;color:#536778;font-size:12px}section>div{display:block}}'+
    '</style><body><strong>OA Lab · '+safe(timestamp)+' น. กรุงเทพฯ</strong><h1>ผ่าน '+report.passed+' / '+report.total+' กรณี</h1>'+
    '<p>ไม่ผ่าน '+failed+' · ยังไม่จบ '+(report.total-done)+' · <a href="report.json">รายงาน JSON</a></p>'+
    '<p>ทดสอบเว็บในเครื่องด้วย Chrome บนคอมพิวเตอร์ ใช้บัญชีและหน้าจอมือถือจำลอง ไม่มีการล็อกอิน LINE หรือส่งข้อความจริง</p>'+
    '<p>เลือกแถวเพื่อดูภาพตอนเปิด LIFF และภาพตอนจบ พร้อมคำสั่งที่เว็บเรียก</p>'+
    report.results.map(row).join('')+'</body></html>';
};
