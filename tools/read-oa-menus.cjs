'use strict';
// Local, opt-in export. Never load this module in the extension.
const fs = require('node:fs');
const M = require('../extension/menus.js');

const help = 'node tools/read-oa-menus.cjs --project "ตัวอย่าง" --menu default|richmenu-ID --out ./menu.json [--role "ทั่วไป"]\nใช้ OA_LAB_LINE_CHANNEL_ACCESS_TOKEN ผ่าน environment เท่านั้น';
const api = 'https://api.line.me/v2/bot/';
const content = 'https://api-data.line.me/v2/bot/richmenu/';
const validId = id => typeof id === 'string' && /^richmenu-[A-Za-z0-9_-]{1,128}$/.test(id);
class SafeError extends Error {}
function check(ok, message) { if (!ok) throw new SafeError(message); }

function options(args) {
  const opts = Object.create(null);
  for (let i = 0; i < args.length; i += 2) {
    const [flag, value] = [args[i], args[i + 1]];
    check(/^--(project|role|menu|out)$/.test(flag) && !opts[flag.slice(2)] &&
      value?.trim() && !value.startsWith('-'), help);
    opts[flag.slice(2)] = value.trim();
  }
  opts.role ||= 'ทั่วไป';
  check(opts.project?.length <= 64 && opts.role.length <= 50 && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(opts.project + opts.role) &&
    (opts.menu === 'default' || validId(opts.menu)) && opts.out?.endsWith('.json'), help);
  return opts;
}

async function readMenu(args, env, fetchImpl) {
  if (args.length === 1 && args[0] === '--help') return help;
  const {project, role, menu: requested, out} = options(args);
  const token = env.OA_LAB_LINE_CHANNEL_ACCESS_TOKEN;
  check(token && /^[A-Za-z0-9._~+/-]+=*$/.test(token), 'ตรวจ OA_LAB_LINE_CHANNEL_ACCESS_TOKEN ใน environment');
  check(!args.some(a => a.includes(token)), 'ห้ามใส่ Channel access token ในคำสั่ง');
  const existing = 'เลือกไฟล์ .json ใหม่ ตัวอ่านจะไม่เขียนทับไฟล์เดิม';
  check(!fs.lstatSync(out, {throwIfNoEntry:false}), existing);

  async function get(url, stage) {
    const response = await fetchImpl(url, {
      method:'GET', headers:{Authorization:'Bearer ' + token}, redirect:'error',
      signal:AbortSignal.timeout(15000)
    });
    const status = response.status;
    check(!response.redirected, 'หยุดเมื่อปลายทางเปลี่ยน');
    if (stage === 'default') {
      check(status !== 403, 'HTTP 403 อ่านเมนูเริ่มต้นไม่ได้ อาจตั้งผ่าน LINE Official Account Manager หรือช่องทางอื่น');
      check(status !== 404, 'HTTP 404 ยังไม่ได้ตั้งเมนูเริ่มต้น');
    }
    if (stage === 'image') check(status !== 404, 'HTTP 404 ไม่พบเมนูหรือรูปภาพ');
    check(status === 200, 'อ่านข้อมูลจาก LINE ไม่สำเร็จ HTTP ' + Number(status));
    const limit = stage === 'image' ? 1024 * 1024 : 256 * 1024;
    const parts = [];
    let total = 0;
    for await (const chunk of response.body) {
      total += chunk.byteLength;
      check(total <= limit, 'ข้อมูลจาก LINE ใหญ่เกินกำหนด');
      parts.push(chunk);
    }
    const body = Buffer.concat(parts);
    if (stage !== 'image') return JSON.parse(body.toString('utf8'));
    const format = body.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'png' :
      body.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpeg' : '';
    check(format && !body.includes(token), 'ต้องใช้ภาพ PNG หรือ JPEG ที่ไม่มี Channel access token');
    return 'data:image/' + format + ';base64,' + body.toString('base64');
  }

  const id = requested === 'default' ? (await get(api + 'user/all/richmenu', 'default')).richMenuId : requested;
  check(validId(id) && !id.includes(token), 'Rich Menu ID ไม่ถูกต้อง');
  const raw = await get(api + 'richmenu/' + id, 'menu');
  check(raw.richMenuId === id, 'Rich Menu ID ที่ได้รับไม่ตรงกัน');
  let menu;
  try { menu = M.menu(raw); }
  catch { throw new SafeError('ตรวจชื่อเมนู ขนาดภาพ และพิกัดปุ่มใน LINE'); }
  const image = await get(content + id + '/content', 'image');
  const bundle = {format:'oa-lab-menus/1', menus:[{project, role, menu, image}]};
  M.bundle(bundle);
  const data = JSON.stringify(bundle);
  check(!data.includes(token), 'ไม่บันทึกข้อมูลที่มี Channel access token');
  try { fs.writeFileSync(out, data + '\n', {flag:'wx', mode:0o600}); }
  catch (err) { throw new SafeError(err.code === 'EEXIST' ? existing : 'สร้างไฟล์ไม่ได้ ตรวจโฟลเดอร์และสิทธิ์เขียน'); }
  const blocked = menu.areas.filter(a => a.action.blocked).length;
  return 'บันทึก 1 เมนู · ' + menu.areas.length + ' ปุ่ม · ปิดกั้นลิงก์ ' + blocked + ' ปุ่ม';
}

// Only fixed diagnostics reach the terminal. Never print argv, URLs, response bodies or fetch errors.
async function run(args, env, fetchImpl) {
  try { return await readMenu(args, env, fetchImpl); }
  catch (err) {
    if (err instanceof SafeError) throw err;
    throw new Error('อ่านเมนูไม่สำเร็จ ตรวจการเชื่อมต่อ ข้อมูล และปลายทางไฟล์');
  }
}
if (require.main === module) {
  run(process.argv.slice(2), process.env, globalThis.fetch).then(console.log, err => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
module.exports = {run};
