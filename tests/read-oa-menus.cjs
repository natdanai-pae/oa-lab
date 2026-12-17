'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {run} = require('../tools/read-oa-menus.cjs');
const M = require('../extension/menus.js');

const token = 'synthetic-lab-credential+/=';
const env = {OA_LAB_LINE_CHANNEL_ACCESS_TOKEN:token};
const id = 'richmenu-' + 'a'.repeat(32);
const defaultURL = 'https://api.line.me/v2/bot/user/all/richmenu';
const menuURL = 'https://api.line.me/v2/bot/richmenu/' + id;
const imageURL = 'https://api-data.line.me/v2/bot/richmenu/' + id + '/content';
const png = fs.readFileSync(path.join(__dirname, '../examples/menu.png'));
const info = {...require('../examples/menu.json'), richMenuId:id, ignored:token};
const metadata = () => Response.json(info);
const image = () => new Response(png, {headers:{'content-type':'image/png'}});

function fixture(t, ...replies) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oa-menus-test-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const out = path.join(dir, 'test.json');
  const args = ['--project', 'ตัวอย่าง', '--menu', 'default', '--out', out];
  const calls = [];
  async function fetchMock(url, init) {
    calls.push({url, init});
    return replies.shift()();
  }
  const invoke = (argv=args, vars=env) => run(argv, vars, fetchMock);
  return {out, args, calls, invoke};
}

test('default menu → fixed GET routes only → private panel bundle with filtered fields', async t => {
  const f = fixture(t, () => Response.json({richMenuId:id}), metadata, image);
  const result = await f.invoke();
  assert.deepEqual(f.calls.map(c => c.url), [defaultURL, menuURL, imageURL]);
  for (const {init} of f.calls) {
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'error');
    assert.equal(init.body, undefined);
    assert.deepEqual(init.headers, {Authorization:'Bearer ' + token});
    assert.ok(init.signal instanceof AbortSignal);
  }
  if (process.platform !== 'win32') assert.equal(fs.statSync(f.out).mode & 0o777, 0o600);
  const saved = fs.readFileSync(f.out, 'utf8');
  for (const value of [token, id, 'action=status', 'displayText', '"text":']) {
    assert.ok(!(saved + result).includes(value));
  }
  const data = JSON.parse(saved);
  assert.deepEqual(data, {format:'oa-lab-menus/1', menus:[{
    project:'ตัวอย่าง', role:'ทั่วไป', menu:M.menu(info), image:'data:image/png;base64,' + png.toString('base64')
  }]});
  assert.equal(M.bundle(data)[0].menu.areas[0].action.uri, info.areas[0].action.uri);
  await assert.rejects(f.invoke(), /ไม่เขียนทับ/);
  assert.equal(fs.readFileSync(f.out, 'utf8'), saved);
  assert.equal(f.calls.length, 3);
});

test('explicit ID skips default and drops a private URI while keeping the disabled button', async t => {
  const changed = structuredClone(info);
  changed.areas[0].action.uri = 'https://liff.line.me/0000000000-test?session=private-example';
  const f = fixture(t, () => Response.json(changed), image);
  f.args[3] = id;
  const result = await f.invoke([...f.args, '--role', 'สมาชิก']);
  assert.deepEqual(f.calls.map(c => c.url), [menuURL, imageURL]);
  const saved = fs.readFileSync(f.out, 'utf8');
  assert.ok(!saved.includes('private-example'));
  const [record] = M.bundle(JSON.parse(saved));
  assert.equal(record.role, 'สมาชิก');
  assert.equal(record.menu.areas[0].action.blocked, true);
  assert.match(result, /ปิดกั้นลิงก์ 1 ปุ่ม/);
});

test('recognises JPEG bytes even with a generic binary content type', async t => {
  // One-pixel JPEG to exercise binary transport. The Chrome panel separately decodes images.
  const jpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAB//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8Af3//2Q==';
  const f = fixture(t, metadata, () => new Response(Buffer.from(jpeg, 'base64'), {headers:{'content-type':'application/octet-stream'}}));
  f.args[3] = id;
  await f.invoke();
  const [record] = M.bundle(JSON.parse(fs.readFileSync(f.out, 'utf8')));
  assert.equal(record.image, 'data:image/jpeg;base64,' + jpeg);
});

test('no API calls on --help, missing credentials, forbidden options or unsafe IDs', async t => {
  const f = fixture(t);
  assert.match(await f.invoke(['--help'], {}), /--project/);
  await assert.rejects(f.invoke(f.args, {}), /environment/);
  await assert.rejects(f.invoke(f.args, {OA_LAB_LINE_CHANNEL_ACCESS_TOKEN:'one\ntwo'}), /environment/);
  for (const extra of [['--token', token], ['--url', 'https://untrusted.invalid'], ['--menu', id]]) {
    await assert.rejects(f.invoke([...f.args, ...extra]), /--project/);
  }
  for (const invalid of ['https://untrusted.invalid', 'richmenu-../other', 'richmenu-123?secret=bad']) {
    f.args[3] = invalid;
    await assert.rejects(f.invoke(), /--project/);
  }
  assert.equal(f.calls.length, 0);
  assert.ok(!fs.existsSync(f.out));
});

for (const [name, match, ...replies] of [
  ['Manager default', /403.*Manager/, () => new Response(token, {status:403})],
  ['no default', /404.*เริ่มต้น/, () => new Response(token, {status:404})],
  ['auth rejected', /401/, () => new Response(token, {status:401})],
  ['redirect blocked', /302/, () => Response.redirect('https://untrusted.invalid')],
  ['untrusted API ID', /ID/, () => Response.json({richMenuId:'richmenu-../../oops'})],
  ['JSON parse failure', /ไม่สำเร็จ/, () => new Response(token)],
  ['network error', /ไม่สำเร็จ/, () => {throw Error(token);}],
  ['response ID mismatch', /ไม่ตรงกัน/, () => Response.json({...info, richMenuId:'richmenu-wrong'})],
  ['bad bounds', /พิกัด/, () => Response.json({...info, areas:[]})],
  ['no image', /404.*รูปภาพ/, metadata, () => new Response(token, {status:404})],
  ['not an image', /PNG/, metadata, () => new Response('<svg/>')],
  ['oversized image', /ใหญ่เกิน/, metadata, () => new Response(Buffer.alloc(1024 * 1024 + 1))],
  ['credential in label', /ไม่บันทึก/, () => Response.json({...info, name:token}), image]
]) {
  test(name + ' fails without secrets, retries or files', async t => {
    const f = fixture(t, ...replies);
    if (replies.length > 1 || name === 'response ID mismatch' || name === 'bad bounds') f.args[3] = id;
    await assert.rejects(f.invoke(), err => match.test(err.message) && !err.message.includes(token));
    assert.equal(f.calls.length, replies.length);
    assert.ok(!fs.existsSync(f.out));
  });
}
