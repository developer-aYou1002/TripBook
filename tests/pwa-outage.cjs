// node pwa/build.mjs && node tests/pwa-outage.cjs [--chromium]
// Keep navigator.onLine true. Shut down the site's listener, not the browser's network.
// Only a disposable PostgreSQL-compatible pool and loopback address are used.
const { chromium, webkit, devices } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { Readable } = require('node:stream');
const { signup, invite } = require('./pwa-login.cjs');

async function test() {
  const { createTestPool } = await import('../neon/test-pool.ts');
  const { createApi } = await import('../neon/index.ts');
  const { digest, random } = await import('../neon/protocol.ts');
  const { createSite } = await import('../pwa/site.mjs');
  const { packAssets } = await import('../pwa/package.mjs');
  const pool = await createTestPool();
  async function query(sql, args) {
    const client = await pool.connect();
    try {
      return (await client.query(sql, args)).rows;
    } finally {
      client.release();
    }
  }
  const room = async () => {
    const rows = await query('SELECT revision,trip FROM tripbook.rooms');
    assert.equal(rows.length, 1);
    return { rev: Number(rows[0].revision), plan: JSON.parse(rows[0].trip).plans[0] };
  };
  let port = 0,
    server,
    browser;
  const errors = [];
  async function up() {
    const site = createSite(createApi(pool), packAssets());
    server = createServer(async (req, res) => {
      try {
        const init = { method: req.method, headers: req.headers };
        if (!['GET', 'HEAD'].includes(req.method)) {
          init.body = Readable.toWeb(req);
          init.duplex = 'half';
        }
        const out = await site.fetch(new Request('http://127.0.0.1:' + port + req.url, init));
        res.writeHead(out.status, Object.fromEntries(out.headers));
        res.end(Buffer.from(await out.arrayBuffer()));
      } catch (err) {
        errors.push(err.message);
        res.destroy();
      }
    }).listen(port, '127.0.0.1');
    await once(server, 'listening');
    port = server.address().port;
  }
  async function down() {
    if (!server?.listening) return;
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }
  try {
    await query(
      "INSERT INTO tripbook.registration_codes(id,digest,expires,remaining) VALUES($1,$2,clock_timestamp()+interval '1 day',1)",
      [random(), digest(invite)],
    );
    await up();
    const url = 'http://127.0.0.1:' + port + '/';
    const chrome = process.argv.includes('--chromium');
    browser = chrome
      ? await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE })
      : await webkit.launch();
    const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
    ctx.setDefaultTimeout(20000);
    ctx.on('page', (p) => p.on('pageerror', (err) => errors.push(err.message)));
    let p = await ctx.newPage();
    const ready = () =>
      p.waitForFunction(
        () => window.PWAStore && window.TripSync && navigator.serviceWorker.controller && window.tripOffline,
      );
    const click = (action) =>
      p
        .locator('[data-a="' + action + '"]')
        .first()
        .click();
    const fill = (name, value) => p.fill('#fields [name="' + name + '"]', value);
    const save = () => p.click('#fields [type=submit]');
    const reopen = async () => {
      await p.close();
      p = await ctx.newPage();
      await p.goto(url);
      await ready();
      assert.equal(await p.evaluate(() => navigator.onLine), true);
    };
    await p.goto(url);
    await signup(p);
    await ready();
    await click('new');
    await fill('title', '关服验证');
    await save();
    await p.waitForFunction(() => current?.title === '关服验证');
    const id = await p.evaluate(() => current.id);
    await click('home');
    await p.waitForFunction(() => TripSync.status().count === 1 && !TripSync.status().busy);
    const before = await room();
    await down();
    await assert.rejects(fetch(url + 'v1/health', { signal: AbortSignal.timeout(2000) }));
    await reopen();
    await click('open:' + id);
    await click('day:0');
    await click('add');
    await fill('title', '灯塔散步');
    await save();
    await click('overview');
    await click('bill');
    await fill('title', '渡船');
    await fill('amount', '7.08');
    await save();
    await p.waitForFunction(() => plan().entries.some((e) => e.amount === 7.08));
    await p.evaluate(() => PWAStore.flush());
    await click('ledger');
    assert.match(await p.locator('.web-queue').innerText(), /1 笔账目待上传/);
    await reopen();
    await click('open:' + id);
    function check(plan) {
      assert.equal(plan.days[0].items.at(-1).title, '灯塔散步');
      assert.deepEqual(
        plan.entries.map((e) => [e.title, e.amount]),
        [['渡船', 7.08]],
      );
    }
    check(await p.evaluate(() => plan()));
    assert.deepEqual(await room(), before);
    // No artificial online event: the next foreground poll must recover on its own.
    const pushed = p.waitForResponse(
      (r) => r.url() === url + 'v1/trip' && r.request().method() === 'PUT' && r.ok(),
      { timeout: 30000 },
    );
    await up();
    await pushed;
    await p.waitForFunction(() => !TripSync.status().busy);
    await click('ledger');
    assert.match(await p.locator('.web-queue').innerText(), /账目已同步/);
    const after = await room();
    check(after.plan);
    assert.equal(after.rev, before.rev + 1);
    assert.deepEqual(errors, []);
    console.log(
      'OK',
      chrome ? 'Chromium' : 'WebKit',
      'server stopped, two cached launches, itinerary + ledger saved, foreground sync resumed once',
    );
  } finally {
    await browser?.close();
    await down();
    await pool.end();
  }
}
test().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
