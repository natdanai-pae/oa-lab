'use strict';
// Independent of runner verdicts. Every request terminates in the offline context.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const {APP,args,identity,fixtures,launchTarget,installMock,intercept}=require('../runner/offline.cjs');
const suite=require('../runner/branches.json');
const html=fs.readFileSync(path.resolve(__dirname,'../runner/branch/index.html'),'utf8');
const [employeeA]=suite.projects[0].users;
const employeeB=suite.projects.at(-1).actors[0];

function checkFixtures(){
  const {expand,profile}=identity('branch',employeeA,'ios');
  assert.equal(expand('{{branch}}-{{role}}'),'A-employee');
  assert.equal(profile.branch,'A');
  assert.throws(()=>identity('branch',{...employeeA,branch:3},'ios'));
  const a={path:'/report?branch=A&day=1',when:{role:'employee',branch:'A',user:'employee-a'},
    responses:[{status:403,json:{error:'denied'}},{status:200,json:{branch:'{{branch}}'}}]};
  const b={path:'/report?branch=B&day=1',json:{branch:'B'}};
  const lookup=fixtures([a,b],expand,employeeA);
  const uri=q=>new URL('/report'+q,APP);
  assert.equal(lookup('GET',uri('?day=1&branch=A')).status,403);
  assert.equal(lookup('GET',uri('?day=1&branch=A')).body,'{"branch":"A"}');
  assert.equal(lookup('GET',uri('?day=1&branch=B')).body,'{"branch":"B"}');
  assert.equal(lookup('GET',uri('?day=1&branch=C')),undefined);
  assert.equal(lookup('GET',uri('?day=1&branch=A&branch=B')),undefined);
  assert.equal(lookup('GET',uri('')),undefined);
  assert.equal(lookup('POST',uri('?day=1&branch=A')),undefined);
  assert.equal(lookup('GET',new URL('https://other.invalid/report?day=1&branch=A')),undefined);
  for (const user of [employeeB,{...employeeA,id:'someone-else'},{...employeeA,role:'guest'},{...employeeA,branch:'B'}]) {
    assert.equal(fixtures([a],expand,user)('GET',uri('?day=1&branch=A')),undefined);
  }
  assert.throws(()=>fixtures([a,{...a,path:'/report?day=1&branch=A'}],expand,employeeA));
  assert.throws(()=>fixtures([a,{...a,when:{branch:'A'}}],expand,employeeA));
  assert.throws(()=>fixtures([{...a,when:{roles:'employee'}}],expand,employeeA));
  assert.throws(()=>fixtures([{...a,path:'/report#fragment'}],expand,employeeA));
  const generic={path:'/report',json:{}};
  assert.equal(fixtures([generic],expand)('GET',uri('?v=1')).status,200);
  assert.equal(fixtures([generic,a],expand,employeeB)('GET',uri('?day=1&branch=A')),undefined);
}
async function checkTab(browser, kind) {
  const project=suite.projects.find(p=>p.id==='branch-a-to-a-'+kind);
  const {liffId,menu}=project;
  const {target}=launchTarget(menu.uri,'/',liffId);
  const context=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width:390,height:844}});
  try {
    const page=await context.newPage();
    page.setDefaultTimeout(5500);
    let user=employeeA;
    const failed=[],requests=[],events=[];
    const lookup=()=>fixtures(project.fixtures,identity('branch',user,'ios').expand,user);
    let current=lookup();
    page.on('pageerror',err=>failed.push(err.message));
    await page.exposeBinding('recordMock',(_,event)=>events.push(event));
    await context.route('**/*',route=>{
      requests.push(route.request().url());
      return intercept(route,{
        file:name=>name==='/index.html'?{body:html,contentType:'text/html; charset=utf-8'}:null,
        lookup:current,onFixture:value=>events.push({type:'fixture',value}),
        blocked:reason=>failed.push(reason),missing:row=>failed.push(row.path)
      });
    });
    const values=()=>({app:APP,liffId,profile:identity('branch',user,'ios').profile,
      platform:'ios',loggedIn:project.loggedIn,sessionKey:'QA',loginOutcome:project.loginOutcome});
    // Keep the same tab and history when changing the actor.
    await page.addInitScript({content:'('+installMock.toString()+')('+
      '(sessionStorage.getItem("test-actor") === "B" ? '+JSON.stringify({...values(),profile:identity('branch',employeeB,'ios').profile})+
      ' : '+JSON.stringify(values())+'))'});
    const see=text=>page.waitForFunction(t=>document.querySelector('#status')?.textContent===t,text);
    const login=async()=>{
      await see('กรุณาเข้าสู่ระบบ');
      assert.equal(await page.evaluate(()=>liff.isLoggedIn()),false);
      await assert.rejects(page.evaluate(()=>liff.login({redirectUri:'https://example.invalid/'})));
      await page.click('#login');
    };
    await page.goto(target);
    if (kind==='cancel') {
      await login();
      await see('ยกเลิกการเข้าสู่ระบบแล้ว');
      assert.equal(await page.evaluate(()=>liff.isLoggedIn()),false);
      assert.equal(requests.filter(url=>url.includes('/api/')).length,0);
    } else {
      if (kind==='login') await login();
      await see('เปิดรายงานแล้ว');
      assert.equal(await page.locator('#reading').innerText(),'ถัง A · 68%');
      assert(await page.locator('#photo img').isVisible());
      if(kind==='switch') {
        const before=requests.length;
        user=employeeB;
        current=lookup();
        await page.evaluate(()=>sessionStorage.setItem('test-actor','B'));
        for(let i=0;i<2;i++) {
          await page.reload();
          await see('ไม่มีสิทธิ์ดูรายงานนี้');
          assert.equal(await page.locator('#photo img').count(),0);
          assert(!(await page.locator('body').textContent()).includes('68%'));
        }
        assert.equal(requests.slice(before).filter(url=>url.includes('/api/photos')).length,0);
        assert(events.some(e=>e.type==='fixture' && e.value.status===403 && e.value.path==='/api/report?branch=A'));
      } else {
        await page.reload();
        await see('เปิดรายงานแล้ว');
        await Promise.all([page.waitForEvent('domcontentloaded'),page.evaluate(()=>window.__oaExpire())]);
        await login();
        await see('เปิดรายงานแล้ว');
        assert.equal(await page.evaluate(()=>liff.isLoggedIn()),true);
        await page.evaluate(()=>liff.logout());
        await page.reload();
        await see('กรุณาเข้าสู่ระบบ');
      }
    }
    assert.equal(page.url(),target);
    assert(requests.every(url=>new URL(url).origin===APP));
    assert.deepEqual(failed,[]);
  } finally { await context.close(); }
}
(async()=>{
  checkFixtures();
  const browser=await chromium.launch({channel:'chrome',args});
  try {
    for (const name of ['login','cancel','expiry','switch']) await checkTab(browser,name);
  } finally { await browser.close(); }
  console.log('PASS · query and actor isolation, login and exact redirect, cancel, expiry, logout, switch and reload, no cross-branch photos');
})().catch(e=>{console.error(e);process.exitCode=1;});
