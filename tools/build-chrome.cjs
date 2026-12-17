'use strict';
// Build the same UI as an unpacked Chrome extension and a portable local HTML file.
// A supplied pack is PRIVATE. Neither the source directory nor existing builds are modified.
const fs = require('node:fs');
const path = require('node:path');
const {parseArgs} = require('node:util');
const {bundle} = require('../extension/menus.js');

function build({out, pack}) {
  if (!out) throw Error('Use --out NEW_DIRECTORY [--pack FILE.json]');
  const source = path.join(__dirname, '..', 'extension');
  const target = path.resolve(out);
  if (!path.relative(source,target).startsWith('..'+path.sep)) throw Error('Choose an output directory outside extension/');
  const folder = path.join(target,'OA-Lab-Chrome');
  const text = file => fs.readFileSync(path.join(source,file),'utf8');
  let starter = text('starter.js');
  if (pack) {
    const stat = fs.lstatSync(pack);
    if (!stat.isFile() || stat.size>9500000) throw Error('Invalid pack or pack too large');
    const menus = bundle(JSON.parse(fs.readFileSync(pack, 'utf8')));
    const json = JSON.stringify({format:'oa-lab-menus/1',menus}).replaceAll('<','\\u003c');
    starter = 'globalThis.OA_START='+json+';\n';
  }
  const scripts = ['menus.js','starter.js','panel.js'];
  const csp = "default-src 'none'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  let html = text('panel.html')
    .replace('<meta charset="utf-8">',()=>'<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="'+csp+'">')
    .replace('<link rel="stylesheet" href="panel.css">',()=>'<style>'+text('panel.css')+'</style>');
  for (const file of scripts) {
    const content = file==='starter.js'?starter:text(file);
    if (/<\/script/i.test(content)) throw Error('Unexpected script closing tag');
    html = html.replace('<script src="'+file+'"></script>',()=>'<script>'+content+'</script>');
  }
  if (html.includes('<script src=') || html.includes('<link rel="stylesheet"')) throw Error('Portable page has external dependencies');
  fs.mkdirSync(target,{mode:0o700});
  fs.mkdirSync(folder,{mode:0o700});
  const write=(file,bytes)=>fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600});
  for(const file of ['manifest.json','icon.png','panel.html','panel.css','worker.js',...scripts]){
    write(path.join(folder,file),file==='starter.js'?starter:fs.readFileSync(path.join(source,file)));
  }
  write(path.join(target,'OA-Lab-Chrome.html'),html);
  write(path.join(target,'LICENSE'),fs.readFileSync(path.join(source,'..','LICENSE')));
}
if(require.main===module){
  try {
    const {values}=parseArgs({options:{pack:{type:'string'},out:{type:'string'}}});
    build(values);
    console.log(values.pack?'Built private menu files. Keep them local.':'Built OA-Lab-Chrome/ and OA-Lab-Chrome.html');
  } catch {console.error('Build failed. Use --out NEW_DIRECTORY and optionally --pack VALID_PACK.json');process.exitCode=2}
}
module.exports={build};
