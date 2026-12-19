'use strict';

// For isolated Chrome QA contexts only. The caller must block network traffic
// before opening the menu. CDP's reported connection state is a separate check.
// Share the page session with touch input. Detaching a second CDP session can
// reset Chrome's reported connection state. Closing the QA page releases it.
const sessions = new WeakMap();
async function chromeSession(page) {
  if (!sessions.has(page)) sessions.set(page, page.context().newCDPSession(page));
  return sessions.get(page);
}

async function assertOffline(page) {
  if (!await page.evaluate(() => navigator.onLine === false)) throw Error('online_flag');
  return true;
}

async function readyOffline(page, {url, ready, timeout = 6000}) {
  if (typeof url !== 'string' || !url.startsWith('https://') || !Array.isArray(ready) ||
      !ready.length || !ready.every(s => typeof s === 'string' && s.trim())) throw Error('invalid_readiness');
  const checks = {urlMatched:false, contentReady:false, topLevel:false, noOpener:false, offline:false};
  const observe = () => page.evaluate(({url,ready}) => ({
    urlMatched: location.href === url,
    contentReady: ready.every(s => document.body?.innerText.includes(s)),
    topLevel: window === top, noOpener: window.opener === null
  }), {url,ready});
  let stage = 'destination';
  try {
    // A popup may still contain about:blank, a redirect or the previous document.
    await page.waitForURL(u => u.href === url, {waitUntil:'domcontentloaded', timeout});
    stage = 'content';
    await page.waitForFunction(strings => strings.every(s => document.body?.innerText.includes(s)),
      ready, {timeout});
    Object.assign(checks, await observe());
    stage = 'context';
    if (!checks.topLevel || !checks.noOpener || !checks.urlMatched || !checks.contentReady) throw Error();
    stage = 'network_state';
    const session = await chromeSession(page);
    await session.send('Network.enable');
    await session.send('Network.overrideNetworkState', {
      offline:true, latency:0, downloadThroughput:0, uploadThroughput:0
    });
    checks.offline = await assertOffline(page);
    Object.assign(checks, await observe());
    if (!Object.values(checks).every(Boolean)) throw Error();
    return checks;
  } catch {
    Object.assign(checks, await observe().catch(() => ({})));
    // Never include destination URLs, labels, or the original browser error in reports.
    throw Object.assign(Error('offline_' + stage), {checks});
  }
}

module.exports = {readyOffline, assertOffline, chromeSession};
