'use strict';
// Offline. Public URLs only. No shell, browser launch, network or agent API.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {crc32,deflateSync} = require('node:zlib');
const {parse,drawLinkQr} = require('./runtime.cjs');

function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}
function validate(kind, value) {
  requireValue(typeof value==='string' && value.length <= 8192, 'Invalid public link');
  let result;
  try {
    result = parse(kind,value);
    let decoded = value;
    for (let n=0; n<4; n++) {
      if (/[\u0000-\u001f\u007f]/u.test(decoded) ||
          /(?:^|[?#;&/])\s*(?:liff\.)?(?:(?:access|id|refresh|context|channel)[._-]?)?(?:token|secret|client_secret|password|passwd|auth|authorization|key|api_key|code|session|sid|jwt|signature|email|phone)\s*[=:/]/i.test(decoded)) {
        result = null;
        break;
      }
      if (!/%[0-9a-f]{2}/i.test(decoded)) break;
      decoded = decodeURIComponent(decoded);
      if (n===3 && /%[0-9a-f]{2}/i.test(decoded)) result = null;
    }
  } catch { result = null; }
  requireValue(result,'Expected a public '+kind+' link without credentials or private data');
  return result;
}
function encode32(value) {
  const b=Buffer.alloc(4);
  b.writeUInt32BE(value);
  return b;
}
function chunk(type,data) {
  const body=Buffer.concat([Buffer.from(type),data]);
  return Buffer.concat([encode32(data.length),body,encode32(crc32(body))]);
}
function png(href) {
  // The same black-and-white squares as the built-in HTML canvas, 8-bit grayscale.
  const size=640, stride=size+1;
  const pixels=Buffer.alloc(size*stride);
  const ctx={
    fillRect(x,y,w,h) {
      for (let i=y; i<y+h; i++) {
        const first=i*stride+1+x;
        pixels.fill(this.fillStyle==='#fff'?255:0,first,first+w);
      }
    }
  };
  drawLinkQr({getContext:()=>ctx},href);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([encode32(size),encode32(size),Buffer.from([8,0,0,0,0])])),
    chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))
  ]);
}
function prepare(input,folder) {
  requireValue(typeof crc32==='function','Use Node.js 22 or newer, or open assets/OA-Links.html manually');
  requireValue(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(folder),'Choose a new simple directory name in your workspace');
  requireValue(input && typeof input==='object' && !Array.isArray(input) && Object.keys(input).length>0 &&
    Object.keys(input).every(key=>key==='oa'||key==='liff'),'Provide oa or liff only');
  let html=fs.readFileSync(path.join(__dirname,'../assets/OA-Links.html'),'utf8');
  requireValue(createHash('sha256').update(html).digest('hex')==='44ec6e19e6b2d966772045d067bf3626ba066fae6600bceb06209b4a3d7ed50f','Launcher mismatch. Restore the OA Lab 0.5.0 bundle');
  const files=new Map(), skippedQr=[];
  for (const [key,id] of [['oa','liveOa'],['liff','liveLiff']]) {
    if (!Object.hasOwn(input,key)) continue;
    const href=validate(key,input[key]);
    // Static HTML attribute, never executable text or an interpolated shell argument.
    const value=(key==='oa' ? input[key].trim() : href).replaceAll('&','&amp;').replaceAll('"','&quot;')
      .replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll("'",'&#39;');
    html=html.replace('id="'+id+'"',match=>match+' value="'+value+'"');
    if (Buffer.byteLength(href)<=512) files.set(key+'-qr.png',png(href));
    else skippedQr.push(key);
  }
  html=html.replace('JSON เก็บลิงก์ที่เลือกบันทึก','ไฟล์นี้มีลิงก์ที่เตรียมไว้ ล้างแล้วเปิดใหม่จะกลับมา')
    .replace(/  switchView\(location\.hash[^\n]+/, '  switchView(true);');
  if (!Object.hasOwn(input,'liff')) html=html.replace("  refresh('oa');refresh('liff');","  refresh('liff');refresh('oa');");
  files.set('OA-Links.html',html);
  fs.mkdirSync(folder,{mode:0o700});
  for (const [name,data] of files) fs.writeFileSync(path.join(folder,name),data,{mode:0o600,flag:'wx'});
  return {mode:'prepared-offline',folder,files:[...files.keys()],skippedQr,opened:false};
}
async function main() {
  const [mode,folder,...extra]=process.argv.slice(2);
  requireValue(['--demo','--stdin'].includes(mode) && folder && !extra.length,'Usage: node prepare.cjs --demo|--stdin NEW_FOLDER');
  let input={oa:'@linedevelopers',liff:'https://liff.line.me/1656508316-k7jNojXm'};
  if (mode==='--stdin') {
    let text='';
    process.stdin.setEncoding('utf8');
    for await (const part of process.stdin) {
      text+=part;
      requireValue(text.length<=20000,'Input too long');
    }
    try {input=JSON.parse(text);} catch {throw new Error('Invalid JSON');}
  }
  console.log(JSON.stringify(prepare(input,folder)));
}
if (require.main===module) main().catch(e=>{
  console.error(e.code==='EEXIST'?'Choose a fresh output folder':e.message);
  process.exitCode=1;
});
module.exports={prepare,validate};
