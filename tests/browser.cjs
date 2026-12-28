const {chromium, devices, webkit} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
async function start(width, engine, url) {
  const browser = engine === 'safari'
    ? await webkit.launch({headless:true})
    : await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_EXECUTABLE || undefined});
  const c = await browser.newContext({...devices['iPhone 13'], deviceScaleFactor:1,
    viewport:{width,height:width<680?844:960}, isMobile:width<680, locale:'zh-CN'});
  const p = await c.newPage(), errors = [];
  p.setDefaultTimeout(5000);
  p.on('pageerror', e=>{ errors.push(e.message); console.error(e.message.slice(0,180)); });
  await p.goto(url || 'about:blank');
  return {p,browser,c,errors};
}
module.exports={start};
