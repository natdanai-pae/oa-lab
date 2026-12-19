'use strict';
// Create a non-scripted, path-scoped MV3 stylesheet. No channel secrets or LIFF IDs needed.
const fs=require('node:fs'),path=require('node:path');
const {parseArgs}=require('node:util');
const {target}=require('../extension/menus.js');
function scopeOf(scope){
  const url=new URL(target(scope).href);
  if(!/^https:\/\/[a-z0-9.-]+\/(?:[a-z0-9_-]+\/)+$/i.test(scope) ||
     url.href!==scope || /(^|\.)(line\.me|line\.biz|line-apps\.com|line-scdn\.net|linecorp\.com)$/i.test(url.hostname) ||
     url.hostname.split('.').some(label=>!label||label.startsWith('-')||label.endsWith('-')))
    throw Error('Use an HTTPS directory on your own application host');
  return url.href+'*';
}
function build({scope,out,root='#root'}){
  if(!out || !/^#[A-Za-z][A-Za-z0-9_-]{0,62}$/.test(root))throw Error('Expected a single ID and a new directory');
  const manifest={manifest_version:3,name:'OA Lab · Live iPhone',version:'0.9.1',
    description:'แสดงเว็บ LIFF ของโครงการในกรอบ iPhone บน Chrome ใช้เฉพาะ CSS ในแท็บของเว็บจริง',
    minimum_chrome_version:'120',
    content_scripts:[{matches:[scopeOf(scope)],css:['phone.css'],run_at:'document_start',all_frames:false}]};
  const css=fs.readFileSync(path.join(__dirname,'../phone/phone.css'),'utf8').replaceAll('#root',root);
  if(/@import|url\s*\(|image-set\s*\(/i.test(css))throw Error('Unexpected external resource');
  fs.mkdirSync(out,{mode:0o700});
  const write=(name,text)=>fs.writeFileSync(path.join(out,name),text,{flag:'wx',mode:0o600});
  write('phone.css',css);
  write('manifest.json',JSON.stringify(manifest,null,2)+'\n');
}
if(require.main===module){
  try{
    const {values}=parseArgs({options:{scope:{type:'string'},out:{type:'string'},root:{type:'string'}}});
    build(values);
    console.log('Built a local CSS-only extension for one app directory. Check manifest.json before loading.');
  }catch{
    console.error('Use --scope https://your-site.org/liff/ --out NEW_DIRECTORY [--root "#root"].');
    process.exitCode=2;
  }
}
module.exports={scopeOf,build};
