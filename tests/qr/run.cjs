// node tests/qr/run.cjs, with JDK 17 (JAVA_HOME), Playwright WebKit
// (PLAYWRIGHT_MODULE if outside node_modules), and ZXING_CORE_JAR set to
// com.google.zxing:core:3.5.3 (Maven Central). Use the same decoder as the Android app.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {webkit} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function test() {
  const jdk = path.resolve(process.env.JAVA_HOME, 'bin');
  const decoder = path.resolve(process.env.ZXING_CORE_JAR);
  const src = path.resolve(__dirname, '../../android/src');
  const lib = path.join(src, 'io/nayuki/qrcodegen');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tripbook-qr-'));
  const code = 'AbcdEF01_abc23-90efXYZ';
  const longHost = 'https://' + 'travel.'.repeat(30) + 'example.org:8443/join#t=' + code;
  const neon = 'https://br-spring-resonance-br6asvmx-tripbook.compute.c-6.ap-southeast-1.aws.neon.tech/join#t=' + code;
  const cases = [
    [217, 'https://trip.example/join#t=' + code],
    [212, neon],
    [175, neon],
    [212, longHost],
    [320, longHost],
    [233, 'https://xn--fsqu00a.example/%E8%A1%8C%E7%A8%8B/join#t=' + code]
  ];
  let browser;
  try {
    execFileSync(path.join(jdk, 'javac'), [
      '-encoding', 'UTF-8', '-cp', decoder, '-d', tmp,
      ...fs.readdirSync(lib).filter(f => f.endsWith('.java')).map(f => path.join(lib, f)),
      path.join(src, 'cn/niko/tripbook/InviteQr.java'),
      path.join(__dirname, 'Bitmap.java'), path.join(__dirname, 'InviteQrTest.java')
    ], {stdio:'inherit'});
    browser = await webkit.launch();
    const page = await browser.newPage({offline:true, deviceScaleFactor:Number(process.env.QR_DPR || 1)});
    const requests = [], errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', request => requests.push(request.resourceType()));
    await page.addScriptTag({path:path.resolve(__dirname, '../../pwa/qr.js')});
    for (const [i, [side, link]] of cases.entries()) {
      const ok = await page.evaluate(({link, side}) => {
        const svg = window.tripInviteQr(link);
        document.body.style.background = '#111';
        document.body.replaceChildren(svg);
        svg.style.width = svg.style.height = side + 'px';
        return svg instanceof SVGSVGElement && !svg.outerHTML.includes(link.split('#t=')[1])
            && typeof window.qrcodegen === 'undefined';
      }, {link,side});
      assert.ok(ok);
      await page.locator('svg').screenshot({path:path.join(tmp, i + '.png')});
    }
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
    execFileSync(path.join(jdk, 'java'), [
      '-Djava.awt.headless=true', '-cp', tmp + path.delimiter + decoder,
      'cn.niko.tripbook.InviteQrTest', ...cases.map(([, link]) => link)
    ], {cwd:tmp, stdio:'inherit'});
  } finally {
    await browser?.close();
    fs.rmSync(tmp, {recursive:true,force:true});
  }
}
test().catch(e => { console.error(e); process.exitCode = 1; });
