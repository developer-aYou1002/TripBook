// Phone library smoke test. The only accounts and trips are local fixtures.
const {signup,invite}=require('./pwa-login.cjs');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const assert=require('node:assert/strict');
const {webkit,chromium,devices}=require('playwright');
(async()=>{
 const server=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,PORT:'0',TRIPBOOK_ADMIN:require('node:crypto').randomBytes(28).toString('hex'),TRIPBOOK_TEST_INVITE:invite}});
 let browser;
 try{
   const line=await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Preview failed')})]);
   const url=line[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
   browser=process.argv.includes('--chromium')?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
   const p=await browser.newPage({...devices['iPhone 13'],deviceScaleFactor:1,viewport:{width:320,height:568}});
   const errors=[];
   p.on('pageerror',e=>errors.push(e.name));
   p.setDefaultTimeout(9000);
   const click=a=>p.locator('[data-a="'+a+'"]').first().click();
   const fits=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   const order=()=>p.evaluate(()=>portfolio().map(t=>[t.id,t.modified,t.archived]));
   await p.goto(url);await fits();await signup(p);await fits();
   await p.evaluate(()=>{
     const trip=normalize({...sample.trip,id:'coast',title:'沿海周末散步',destination:'北海',archived:true});
     put(trip);go('home');
   });
   const original=await order();
   await click('webFind');
   const field=p.locator('.web-find input');
   await field.fill('找不到的地名');await p.getByText('未找到旅行').waitFor();
   await field.fill('北海');await click('webChoose:coast');await fits();
   assert.equal(await p.locator('.pass-bottom strong').innerText(),'沿海周末散步');
   await click('active');await click('archived');
   assert.deepEqual(await order(),original,'search and archive browsing cannot modify trips');
   await click('bills:coast');await fits();
   assert.match(await p.locator('.card.summary').evaluate(n=>getComputedStyle(n).backgroundImage),/gradient/);
   await click('overview');await click('home');await click('files');
   for(const key of ['webprofile','webAccount','webStorage','webSync','websecurity','websessions','webSettings','webswitch','weblogout']){
     assert.ok(await p.locator('[data-a="'+key+'"]').first().isVisible(),key);
   }
   await fits();
   const rows=p.locator('#screen .profile-row');
   assert.ok(await rows.evaluateAll(nodes=>nodes.length>=5&&nodes.every(n=>n.offsetHeight>=44&&n.offsetHeight<=60&&n.scrollWidth===n.offsetWidth)));
   assert.deepEqual(await p.locator('.web-metrics b').allTextContents(),['2','4','0']);
   for(const [section,keys] of [['webStorage',['webbackups','webExport','import','webMove']],['webSettings',['install','example','about']]]){
     await click(section);
     for(const key of keys)assert.ok(await p.locator('#sheet [data-a="'+key+'"]').isVisible(),key);
     assert.ok(await p.locator('#sheet').evaluate(n=>n.scrollWidth===n.clientWidth));
     await click('close');
   }
   await click('webStorage');await click('webbackups');
   assert.ok(!await p.locator('#sheet').isVisible());
   await p.locator('#tb-sync').getByRole('button',{name:'关闭',exact:true}).click();
   await p.setViewportSize({width:390,height:844});await fits();
   assert.ok(await p.evaluate(()=>document.documentElement.scrollHeight<=innerHeight),'account home fits common phone');
   await p.setViewportSize({width:430,height:932});await fits();
   await click('home');await click('active');await click('open:nanao:A');
   await p.waitForURL('**/nanao.html*');await p.waitForFunction(()=>!!window.tripSync);
   await fits();const tabs=p.locator('.plan-switch button');
   assert.equal(await tabs.first().getAttribute('aria-pressed'),'true');
   await tabs.last().click();assert.equal(await tabs.last().getAttribute('aria-pressed'),'true');
   await p.setViewportSize({width:320,height:568});await fits();
   assert.deepEqual(errors,[]);
   console.log('OK library, shared controls, archive search, bill shortcut and both island routes at 320/430px');
 }finally{server.kill();await browser?.close()}
})().catch(e=>{console.error(e.message.slice(0,420),e.stack.split('\n').filter(t=>t.includes('pwa-pocket')).join(' '));process.exitCode=1});
