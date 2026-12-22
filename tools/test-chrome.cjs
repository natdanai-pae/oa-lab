'use strict';
// Offline click checks for the unpacked extension in this checkout. Never log browser errors,
// labels, file names or request data. Every value in a report is a constant, count or flag.
const fs = require('node:fs');
const path = require('node:path');
const {parseArgs} = require('node:util');
const {bundle} = require('../extension/menus.js');
const {readyOffline, assertOffline} = require('../runner/chrome-offline.cjs');
const extension = path.resolve(__dirname, '../extension');

function input() {
  const {values: {pack, out, background}} = parseArgs({options: {pack: {type:'string', multiple:true},
    out: {type:'string', multiple:true}, background:{type:'boolean',default:false}}});
  if (pack?.length !== 1 || out?.length !== 1) throw Error();
  return {...readPack(pack[0], out[0]),background};
}

function readPack(pack, out) {
  if (!pack || !out || !/\.json$/i.test(pack)) throw Error();
  const stat = fs.lstatSync(pack);
  if (!stat.isFile() || stat.size > 9500000) throw Error();
  const buffer = fs.readFileSync(pack);
  const menus = bundle(JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(buffer)));
  fs.mkdirSync(out, {mode:0o700}); // A fresh destination only. Never replace earlier evidence.
  return {buffer, menus, out};
}

function expectation(menus, item, index) {
  const action = item.menu.areas[index].action;
  const destination = item.overrides[index] || action.uri;
  if (destination) {
    const url = new URL(destination);
    return {kind:url.hostname === 'liff.line.me' ? 'liff' : 'web', state:'open', url};
  }
  if (action.type === 'richmenuswitch' && action.richMenuAliasId) {
    const matches = menus.filter(m => m.project === item.project && m.alias === action.richMenuAliasId);
    if (matches.length === 1) return {kind:'simulated', state:'simulated', role:matches[0].role};
  }
  if (['postback','message','datetimepicker','clipboard'].includes(action.type)) {
    return {kind:'simulated', state:'simulated'};
  }
  return {kind:'blocked', state:'blocked'};
}

async function openPanel(context, session) {
  const {id} = await session.send('Extensions.loadUnpacked', {path:extension});
  if (!/^[a-p]{32}$/.test(id)) throw Error();
  const origin = 'chrome-extension://' + id + '/';
  const worker = w => w.url().startsWith(origin);
  if (!context.serviceWorkers().some(worker)) {
    await context.waitForEvent('serviceworker', {predicate:worker, timeout:10000});
  }
  const panel = await context.newPage();
  panel.setDefaultTimeout(4000);
  const manifest = JSON.parse(fs.readFileSync(path.join(extension, 'manifest.json')));
  await panel.goto(origin + manifest.side_panel.default_path);
  await panel.locator('body[data-ready=true]').waitFor();
  return panel;
}

// Chrome can send the first navigation from tabs.create before Playwright attaches a
// page route. Intercept at BROWSER scope before loading the extension, with DNS and
// the outbound proxy disabled independently at launch. No live pass-through.
async function intercept(context, session, report) {
  const audit = {active:null};
  context.on('weberror', () => report.browserErrors++);
  await context.routeWebSocket(/.*/, socket => {
    report.unexpectedRequests++;
    return socket.close().catch(() => report.browserErrors++);
  });
  session.on('Fetch.requestPaused', async ({requestId, request, resourceType}) => {
    const shot = audit.active;
    if (shot) shot.requests++;
    try {
      // The network request omits #fragments. Check the entire tab URL after commit.
      if (shot?.armed && shot.requests === 1 && resourceType === 'Document' &&
          request.method === 'GET' && request.url === shot.expected.url.href.split('#')[0]) {
        const html = '<!doctype html><link rel="icon" href="data:,"><body data-check="' + shot.id + '">offline-check-' + shot.id + '</body>';
        await session.send('Fetch.fulfillRequest', {requestId, responseCode:200,
          responseHeaders:[{name:'Content-Type', value:'text/html'}, {name:'Cache-Control', value:'no-store'}],
          body:Buffer.from(html).toString('base64')});
        shot.fulfilled = true;
      } else {
        report.unexpectedRequests++;
        await session.send('Fetch.failRequest', {requestId, errorReason:'BlockedByClient'});
      }
    } catch {
      report.browserErrors++;
    }
  });
  await session.send('Fetch.enable', {patterns:[{urlPattern:'http*', requestStage:'Request'}]});
  return audit;
}

async function selectMenu(panel, item) {
  const project = panel.locator('#project'), role = panel.locator('#role');
  if (await project.inputValue() !== item.project) await project.selectOption({value:item.project});
  if (await role.inputValue() !== item.role) await role.selectOption({value:item.role});
  if (await project.inputValue() !== item.project || await role.inputValue() !== item.role ||
      await panel.locator('#map button[data-index]').count() !== item.menu.areas.length) throw Error();
}

// Require a trusted click on this button followed by a fresh result, even for repeated states.
async function click(button) {
  await button.evaluate(element => {
    window.oaTestChanged = false;
    element.addEventListener('click', event => {
      if (!event.isTrusted) return;
      const observer = new MutationObserver(() => {
        window.oaTestChanged = true;
        observer.disconnect();
      });
      observer.observe(document.querySelector('#status'), {attributes:true, childList:true, subtree:true});
    }, {capture:true, once:true});
  });
  await button.click();
}

function tabState(panel) {
  return panel.evaluate(async () =>
    (await chrome.tabs.query({currentWindow:true})).map(({id,active}) => ({id,active})));
}

async function testButton(panel, item, index, expected, audit, id, background) {
  const row = {area:index+1, expected:expected.kind, override:Object.hasOwn(item.overrides, index),
    state:'missing', confirmed:false, matched:expected.url ? false : null, passed:false};
  row.source = row.override ? 'test-binding' : 'menu';
  const shot = {id, expected, pages:[], requests:0, armed:false, fulfilled:false};
  audit.active = shot;
  let error = 'menu_selection';
  try {
    await selectMenu(panel, item);
    const confirm = panel.locator('#confirmOpen');
    if (await confirm.isVisible() || shot.requests || shot.pages.length) throw Error();
    const before = expected.url && await tabState(panel);
    error = 'button_click';
    shot.armed = expected.kind === 'liff';
    await click(panel.locator('#map button[data-index="' + index + '"]'));
    if (expected.kind === 'web') {
      error = 'web_confirmation';
      await confirm.waitFor({state:'visible'});
      if (shot.requests || shot.pages.length ||
          await panel.locator('#status').getAttribute('data-state') !== 'confirm') throw Error();
      shot.armed = true;
      await click(confirm);
      row.confirmed = true;
    }
    error = 'missing_result';
    await panel.waitForFunction(() => window.oaTestChanged &&
      ['open','simulated','blocked','error'].includes(document.querySelector('#status').dataset.state));
    const state = await panel.locator('#status').getAttribute('data-state');
    if (['open','simulated','blocked','error'].includes(state)) row.state = state;
    error = 'wrong_result';
    if (state !== expected.state || await confirm.isVisible()) throw Error();
    if (expected.url) {
      error = 'wrong_destination';
      const tab = shot.pages[0] || await panel.context().waitForEvent('page', {timeout:4000});
      error = 'offline_readiness';
      try {
        row.checks = await readyOffline(tab, {url:expected.url.href, ready:['offline-check-' + id], timeout:4000});
      } catch (failure) {
        row.checks = failure.checks;
        throw failure;
      }
      error = 'destination_mismatch';
      row.matched = await tab.locator('body[data-check="' + id + '"]').count() === 1 &&
        shot.fulfilled && tab.url() === expected.url.href;
      if (!row.matched) throw Error();
      error = 'tab_activation';
      const after = await tabState(panel);
      const [opened] = after.filter(t => !before.some(previous => previous.id === t.id));
      const prior = before.find(t => t.active);
      if (!opened || !prior || after.length !== before.length+1) throw Error();
      row.priorTabActive = after.some(t => t.id === prior.id && t.active);
      row.newTabActive = opened.active;
      const keep = background && expected.kind === 'liff';
      if (row.priorTabActive !== keep || row.newTabActive !== !keep) throw Error();
    }
    error = 'wrong_menu';
    if (await panel.locator('#project').inputValue() !== item.project ||
        await panel.locator('#role').inputValue() !== (expected.role || item.role)) throw Error();
    error = 'unexpected_activity';
    // Synchronize with the browser process even for actions that should not open anything.
    const openTabs = await panel.evaluate(async () => (await chrome.tabs.query({})).length);
    if (openTabs !== audit.baseline + Number(!!expected.url) ||
        shot.pages.length !== Number(!!expected.url) || shot.requests !== shot.pages.length) throw Error();
    if (expected.url) {
      error = 'online_after_check';
      row.checks.stillOffline = await assertOffline(shot.pages[0]);
    }
    row.passed = true;
  } catch {
    row.reason = error;
  } finally {
    audit.active = null;
    row.tabs = shot.pages.length;
    row.requests = shot.requests;
    for (const tab of shot.pages) await tab.close().catch(() => {});
  }
  return row;
}

function totals() {
  return {total:0, passed:0, failed:0, counts:{liff:0, web:0, simulated:0, blocked:0},
    liffSources:{menu:0, testBinding:0}};
}

async function run() {
  const report = {format:'oa-lab-chrome/1', mode:'offline-extension-tab', liveLiffTested:false,
    ...totals(), unexpectedTabs:0, unexpectedRequests:0, browserErrors:0, menus:[]};
  let job, context, stage = 'input_or_output';
  try {
    job = input();
    stage = 'chrome_start';
    const {chromium} = require('playwright');
    context = await chromium.launchPersistentContext('', {
      channel:'chrome', headless:true, offline:true, serviceWorkers:'block', viewport:{width:390,height:844},
      ignoreDefaultArgs:['--disable-extensions'], args:['--enable-unsafe-extension-debugging',
        '--host-resolver-rules=MAP * ~NOTFOUND', '--proxy-server=http://offline.invalid:443',
        '--proxy-bypass-list=<-loopback>']
    });
    stage = 'extension_load';
    report.chrome = context.browser().version();
    const session = await context.browser().newBrowserCDPSession();
    const audit = await intercept(context, session, report);
    const panel = await openPanel(context, session);
    audit.baseline = await panel.evaluate(async () => (await chrome.tabs.query({})).length);
    context.on('page', page => {
      if (audit.active) audit.active.pages.push(page);
      else report.unexpectedTabs++;
    });
    stage = 'pack_import';
    if (!await panel.locator('#library[open]').count()) await panel.locator('#library summary').click();
    await panel.locator('#bundle').setInputFiles({name:'pack.json', mimeType:'application/json', buffer:job.buffer});
    await panel.locator('#acceptBundle').click();
    await panel.locator('#acceptBundle').waitFor({state:'hidden'});
    await panel.locator('#workspace').waitFor({state:'visible'});
    stage = 'background_preference';
    report.background = job.background;
    const toggle = panel.locator('#background');
    if (await toggle.isChecked()) throw Error();
    const first = job.menus.find(item => item.menu.areas.some((_,i) => expectation(job.menus,item,i).kind === 'liff'));
    if (job.background && first) {
      await selectMenu(panel,first);
      await toggle.check();
      await panel.locator('#background:enabled:checked').waitFor();
      await panel.reload();
      await panel.locator('body[data-ready=true]').waitFor();
      if (!await toggle.isChecked()) throw Error();
    }
    stage = 'click_checks';
    const projects = [...new Set(job.menus.map(item => item.project))];
    for (const [i, item] of job.menus.entries()) {
      const menu = {menu:i+1, projectIndex:projects.indexOf(item.project)+1, ...totals(), cases:[]};
      report.menus.push(menu);
      for (const index of item.menu.areas.keys()) {
        const target = expectation(job.menus, item, index);
        const row = await testButton(panel, item, index, target, audit, report.total+1, job.background);
        menu.cases.push(row);
        for (const group of [report, menu]) {
          group.total++;
          group.counts[row.expected]++;
          if (row.expected === 'liff') group.liffSources[row.override ? 'testBinding' : 'menu']++;
          group[row.passed ? 'passed' : 'failed']++;
        }
      }
    }
    stage = 'chrome_close';
    await context.close();
    context = null;
    report.status = report.failed || report.unexpectedTabs || report.unexpectedRequests || report.browserErrors
      ? 'failed' : 'passed';
    process.exitCode = report.status === 'passed' ? 0 : 1;
  } catch {
    if (context) await context.close().catch(() => {});
    report.status = 'error';
    report.error = stage;
    process.exitCode = 2;
  }
  if (job) {
    try {
      fs.writeFileSync(path.join(job.out, 'report.json'), JSON.stringify(report, null, 2)+'\n',
        {flag:'wx', mode:0o600});
    } catch {
      report.status = 'error';
      report.error = 'write_report';
      process.exitCode = 2;
    }
  }
  console.log(JSON.stringify({...report, menus:report.menus.map(({cases, ...menu}) => menu)}));
}

run().catch(() => {
  console.log(JSON.stringify({status:'error', error:'runner'}));
  process.exitCode = 2;
});
