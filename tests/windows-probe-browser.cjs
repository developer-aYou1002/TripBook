// Node 24, Chromium and WebKit. Run: node tests/windows-probe-browser.cjs
// TRIPBOOK_PROBE_SCREENSHOTS optionally saves mobile previews outside the repo.
// An intercepted HTTPS origin relays to loopback. This does not test the
// Windows network stack, a real tunnel, mobile ISP, certificate, or DNS.
const assert = require('node:assert/strict');
const { mkdir } = require('node:fs/promises');
const { join } = require('node:path');
const { chromium, webkit, devices } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const MOBILE = 'https://trip.test.nyat.app:43210';
const shots = process.env.TRIPBOOK_PROBE_SCREENSHOTS;
const routes = [
  'GET /probe/edge', 'GET /v1/health', 'POST /v1/auth/register',
  'POST /probe/roundtrip', 'POST /probe/report',
];
const failures = [
  { route: routes[2], status: 403, name: 'register-403' },
  { route: routes[1], status: 200, name: 'health-html' },
  { route: routes[3], status: 503, name: 'roundtrip-503' },
  { route: routes[4], status: 409, name: 'report-409' },
];
const sentinel = 'FAKE_LOGIN_PAGE_TEXT';
const chromiumOptions = {
  executablePath: process.env.CHROMIUM_EXECUTABLE,
  args: ['--disable-background-networking'],
};

async function wire(context, origin, target, errors, state) {
  // Never let an intercepted request escape to the Internet. Preserve the
  // browser-supplied headers, including Origin, User-Agent and Authorization.
  await context.route('**/*', async handler => {
    const request = handler.request(), url = new URL(request.url());
    if (url.origin !== origin || url.search || url.username || url.password) {
      errors.push('unexpected destination or query');
      return handler.abort();
    }
    const route = request.method() + ' ' + url.pathname;
    if (state && routes.includes(route)) {
      state.seen.push(route);
      if (route === 'POST /v1/auth/register' && request.postData() !== '{"probe":"connection"}') {
        errors.push('unexpected registration body');
        return handler.abort();
      }
    }
    if (state?.failure?.route === route) {
      return handler.fulfill({
        status: state.failure.status, contentType: 'text/html',
        body: '<!doctype html><title>Sign in</title><p>' + sentinel + '</p>',
      });
    }
    const headers = await request.allHeaders();
    for (const key of ['host', 'connection', 'content-length', 'accept-encoding']) delete headers[key];
    try {
      const response = await fetch(target + url.pathname, {
        method: request.method(), headers, redirect: 'manual', body: request.postDataBuffer(),
      });
      const outbound = Object.fromEntries(response.headers);
      delete outbound['content-encoding'];
      delete outbound['content-length'];
      await handler.fulfill({
        status: response.status, headers: outbound, body: Buffer.from(await response.arrayBuffer()),
      });
    } catch {
      errors.push('loopback relay failed: ' + request.method());
      await handler.abort().catch(() => {});
    }
  });
}

async function openControl(browser, server, target, errors) {
  const context = await browser.newContext({ locale: 'zh-CN', serviceWorkers: 'block' });
  await wire(context, target, target, errors);
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.name));
  page.setDefaultTimeout(12000);
  await page.goto(server.controlUrl);
  await page.waitForFunction(() => document.querySelector('#summary')?.textContent.includes('本机检测通过'));
  await page.fill('#address', MOBILE);
  await page.click('#generate');
  await page.locator('#qr svg').waitFor();
  const link = await page.inputValue('#mobileLink');
  assert.ok(link === MOBILE + '/#check=' + server.mobileKey, 'incorrect mobile URL');
  return { page, link };
}

async function checkMobile(browser, server, target, link, profile, width, height, errors) {
  const context = await browser.newContext({
    ...devices[profile], viewport: { width, height }, deviceScaleFactor: 1,
    locale: 'zh-CN', serviceWorkers: 'block',
  });
  const state = { seen: [], failure: null };
  const label = browser.browserType().name() + '-' + width;
  try {
    await wire(context, MOBILE, target, errors, state);
    // Exercise the copy action without touching the system clipboard.
    await context.addInitScript(() => {
      window.copies = [];
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async value => window.copies.push(String(value)) },
      });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', e => errors.push(e.name));
    await page.goto(link);
    await page.locator('[data-network=wifi]').waitFor();
    assert.deepEqual(state.seen, [], 'testing should require user action');
    async function run(network, phase, failure = null) {
      if (!phase.startsWith('retry-')) await page.click('[data-network=' + network + ']');
      else assert.equal(await page.locator('#run').innerText(), '重新检测');
      state.seen = [];
      state.failure = failure;
      const [report] = await Promise.all([
        page.waitForResponse(r => new URL(r.url()).pathname === '/probe/report'),
        page.click('#run'),
      ]);
      const lostReport = failure?.route === routes[4];
      assert.equal(report.status(), lostReport ? failure.status : 200, 'report status');
      assert.deepEqual(report.request().postDataJSON(), {
        os: profile.startsWith('iPhone') ? 'ios' : 'android', network, ok: !failure || lostReport,
      });
      const expected = failure ? '有项目未通过' : '本次检测通过';
      await page.waitForFunction(s => document.querySelector('#summary')?.textContent.includes(s)
        && !document.querySelector('#run').disabled, expected);
      assert.deepEqual([...state.seen].sort(), [...routes].sort());
      const layout = await page.evaluate(() => ({
        text: document.body.innerText,
        fits: document.documentElement.scrollWidth <= innerWidth + 1,
        secure: isSecureContext,
      }));
      assert.ok(layout.secure && layout.fits, label + ' needs HTTPS and must fit the viewport');
      const detail = failure?.status === 200 ? '响应异常' : 'HTTP ' + failure?.status;
      if (failure) assert.ok(layout.text.includes(detail), label + ' missing failure status');
      if (shots) await page.screenshot({ path: join(shots, label + '-' + phase + '.png'), fullPage: true });
      const prior = await page.evaluate(() => window.copies.length);
      await page.click('#copy');
      await page.waitForFunction(n => window.copies.length > n, prior);
      const copied = await page.evaluate(() => window.copies.at(-1));
      assert.ok(copied.includes(expected) && (!failure || copied.includes(detail)));
      for (const secret of [server.mobileKey, server.controlUrl.split('#control=')[1], sentinel]) {
        assert.ok(secret && !copied.includes(secret) && !layout.text.includes(secret), 'unexpected sensitive output');
      }
      console.log('OK', label, phase);
    }
    await run('wifi', 'wifi');
    for (const failure of failures) {
      await run('cell', failure.name, failure);
      await run('cell', 'retry-' + failure.name);
    }
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}

async function main() {
  const { start } = await import('../deploy/windows-probe/server.mjs');
  if (shots) await mkdir(shots, { recursive: true });
  const server = await start({ port: 0 });
  let desktop, safari;
  try {
    const url = new URL(server.controlUrl);
    assert.ok(url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port);
    const errors = [];
    desktop = await chromium.launch(chromiumOptions);
    const { page, link } = await openControl(desktop, server, url.origin, errors);
    await checkMobile(desktop, server, url.origin, link, 'Pixel 5', 360, 760, errors);
    safari = await webkit.launch();
    await checkMobile(safari, server, url.origin, link, 'iPhone 13', 390, 844, errors);
    await page.waitForFunction(() => document.querySelector('#count')?.textContent.includes('4 / 4'));
    if (shots) await page.screenshot({
      path: join(shots, 'control-4-of-4.png'), fullPage: true, maskColor: '#d9e6e2',
      mask: [page.locator('#qr'), page.locator('#mobileLink'), page.locator('#address')],
    });
    console.log('OK control 4 / 4');
    await checkMobile(safari, server, url.origin, link, 'iPhone SE', 320, 568, errors);
    assert.deepEqual(errors, []);
  } finally {
    await safari?.close();
    await desktop?.close();
    await server.close();
  }
}
// Avoid dumping URLs containing fragment credentials on failed navigations.
main().catch(e => {
  console.error(e.name, e.stack.split('\n').filter(x => x.includes('windows-probe-browser.cjs')).slice(0, 4));
  process.exitCode = 1;
});
