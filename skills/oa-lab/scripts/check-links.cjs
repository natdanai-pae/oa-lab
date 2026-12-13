'use strict';
// Check the installed launcher against public test-plan links. Never contact LINE.
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const {validate} = require('./prepare.cjs');
const {args} = require('./runner/offline.cjs');

function ensure(ok) {
  if (!ok) throw new Error('Expected a public OA Lab link library without results or private data');
}
function exact(row, fields) {
  ensure(row && typeof row==='object' && !Array.isArray(row) &&
    Object.keys(row).length===fields.length && fields.every(k=>Object.hasOwn(row,k)));
}
function readLinks(filename) {
  let data;
  try {
    const stat = fs.lstatSync(filename);
    ensure(stat.isFile() && stat.size<=8*1024*1024);
    data = JSON.parse(fs.readFileSync(filename,'utf8'));
  } catch { throw new Error('Expected a JSON file of up to 8 MB'); }
  exact(data,['schema','examples']);
  ensure(data.schema==='oa-lab.link-examples/1' && Array.isArray(data.examples) &&
    data.examples.length>=1 && data.examples.length<=500);
  return data.examples.flatMap((row,i)=>{
    exact(row,['project','role','menu','expected','oa','liff']);
    for (const [field,limit] of Object.entries({project:80,role:80,menu:100,expected:240,oa:4096,liff:4096})) {
      const value=row[field];
      ensure(typeof value==='string' && value===value.trim() && value.length<=limit &&
        !/[\u0000-\u001f\u007f]/.test(value) &&
        !/(?:[\w.-]*token|[\w.-]*secret|password|authorization|bearer|api[_-]?key|session(?:id)?|jwt|signature)\s*(?:[:=]|\s)/i.test(value) &&
        !/\beyJ[\w-]+\.[\w-]+\.[\w-]+/.test(value));
      if (limit!==4096) ensure(value && !/https?:\/\//i.test(value));
    }
    ensure(row.oa || row.liff);
    return ['oa','liff'].filter(kind=>row[kind]).map(kind=>({
      example:i+1,kind,value:row[kind],expected:validate(kind,row[kind])
    }));
  });
}

async function checkLinks(filename,output) {
  const checks=readLinks(filename);
  fs.mkdirSync(output,{mode:0o700});
  const results=[];
  const browser=await chromium.launch({channel:'chrome',args});
  try {
    const context=await browser.newContext({serviceWorkers:'block',offline:true});
    const requests=[];
    await context.route(/^https?:/i,async route=>{
      const req=route.request();
      requests.push({url:req.url(),method:req.method(),referrer:req.headers().referer});
      await route.fulfill({status:200,contentType:'text/html',body:'<title>Offline receiver</title>'});
    });
    const page=await context.newPage();
    page.setDefaultTimeout(5000);
    const launcher=pathToFileURL(path.resolve(__dirname,'../assets/OA-Links.html')).href;
    await page.goto(launcher);
    if (requests.length || !await page.isVisible('#links')) throw new Error('Unexpected launcher state');
    for (const {kind,example,value,expected} of checks) {
      const suffix=kind==='oa'?'Oa':'Liff';
      let passed=false, qr='failed', tab;
      try {
        requests.length=0;
        await page.click('#resetLinks');
        await page.fill('#live'+suffix,value);
        const button=page.locator('#go'+suffix);
        const visible=await page.isVisible('#linkQR');
        if (Buffer.byteLength(expected)>512) {
          if (!visible) qr='skipped-over-512-bytes';
        } else if (visible && await page.locator('#linkQR').evaluate(canvas=>{
          const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
          let dark=false,light=false;
          for (let i=0;i<pixels.length;i+=4) {
            if (pixels[i+3]!==255) continue;
            if (pixels[i]<128) dark=true;
            else light=true;
            if (dark && light) return true;
          }
          return false;
        })) qr='rendered';
        if (!requests.length && await button.getAttribute('href')===expected &&
            await button.getAttribute('aria-disabled')==='false') {
          [tab]=await Promise.all([context.waitForEvent('page',{timeout:5000}),button.click()]);
          await tab.waitForLoadState('domcontentloaded',{timeout:5000});
          passed=qr!=='failed' && tab.url()===expected && await tab.title()==='Offline receiver' &&
            await tab.evaluate(()=>window.opener===null && !document.referrer) &&
            requests.length===1 && requests[0].method==='GET' &&
            requests[0].url===expected.split('#')[0] && !requests[0].referrer;
        }
      } catch {
        // Browser errors can contain input URLs. Report only the failing index.
        passed=false;
      } finally {
        if (tab) await tab.close().catch(()=>{});
      }
      results.push({passed,kind,example,qr});
    }
  } finally {
    await browser.close();
  }
  const report={mode:'Offline link checks only',total:results.length,passed:results.filter(r=>r.passed).length,results};
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});
  return report;
}

module.exports={checkLinks};
