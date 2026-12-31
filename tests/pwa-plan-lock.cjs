// node pwa/build.mjs && node tests/pwa-plan-lock.cjs [--chromium]
// The local preview uses a temporary account and database.
const {signup,invite}=require('./pwa-login.cjs');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {randomBytes}=require('node:crypto');
const assert=require('node:assert/strict');
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const server=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,PORT:'0',TRIPBOOK_ADMIN:randomBytes(28).toString('hex'),TRIPBOOK_TEST_INVITE:invite}});
 let browser;
 try{
   const line=await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Preview failed')})]);
   const url=line[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
   browser=process.argv.includes('--chromium')?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
   const p=await browser.newPage({...devices['iPhone 13'],deviceScaleFactor:1,viewport:{width:390,height:844}});
   const errors=[];
   p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(10000);
   const click=a=>p.locator('[data-a="'+a+'"]').first().click();
   const confirm=async()=>{
     await click('confirm');
     await p.locator('#sheet').waitFor({state:'hidden'});
   };
   const shot=async name=>{
     await p.waitForTimeout(350);
     assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'fits phone');
     if(process.env.TRIPBOOK_PREVIEW)await p.screenshot({path:process.env.TRIPBOOK_PREVIEW+'/'+name+'.png'});
   };
   await p.goto(url);await signup(p);
   await p.evaluate(()=>{
     const a=T.emptyPlan(2,'方案 A · 住海边'),b=T.emptyPlan(2,'方案 B · 住老城');
     a.entries=[{id:'boat',title:'轮渡',amount:2,category:'bus'}];
     b.entries=[{id:'train',title:'往返高铁',amount:592,category:'rail'},{id:'room',title:'老城住宿',amount:320,category:'room'}];
     put(normalize({id:'duo',title:'元旦 · 汕头看海',start:'2027-01-01',active:1,plans:[a,b],modified:Date.now()+50}));
     go('home');
   });
   const state=()=>p.evaluate(()=>{
     const t=allTrips.get('duo');
     return [t.active,t.lockedPlan??null,T.stats(t).actual,t.plans.map(p=>p.entries.length)];
   });
   const b=[1,1,91200,[1,2]],a=[0,0,200,[1,2]];
   await click('totals');await click('planPicker:duo');await confirm();
   assert.deepEqual(await state(),b);
   await p.reload();await p.waitForFunction(()=>window.TripSync&&window.PWAStore);
   await click('totals');await p.locator('.plan-scope.pinned').waitFor();
   await shot('iphone-totals');
   assert.match(await p.locator('.plan-scope.pinned').innerText(),/住海边.*1 笔.*¥2/);
   await click('planPicker:duo');await click('planPicker:duo:0');
   await shot('iphone-switch');
   await click('close');assert.deepEqual(await state(),b);
   await click('bills:duo');await shot('iphone-book');
   await click('planPicker:duo');await click('planPicker:duo:0');await confirm();
   assert.deepEqual(await state(),a);
   await p.locator('[data-a="billEdit:boat"]').waitFor();
   await click('overview');await click('switchPlan:1');
   assert.deepEqual(await state(),a);
   await confirm();assert.deepEqual(await state(),b);
   await click('planPicker:duo');await confirm();
   assert.deepEqual(await state(),[1,null,91200,[1,2]]);
   await click('home');await click('totals');
   await click('planPicker:nanao');await confirm();
   await click('bills:nanao');await p.waitForURL('**/nanao.html*');
   await p.waitForFunction(()=>window.TripSync&&window.PWAStore);
   assert.equal(await p.evaluate(()=>model.lockedPlan),'B');
   await p.fill('#amount','296');await p.click('#submitExpense');
   await p.waitForFunction(()=>model.B.entries.length===1);
   await p.click('.book-home');await p.waitForURL('**/index.html*');
   await click('totals');await click('planPicker:nanao');await click('planPicker:nanao:A');await confirm();
   assert.match(await p.locator('.plan-scope.pinned').innerText(),/方案 B.*1 笔.*296/);
   await click('bills:nanao');await p.waitForURL('**/nanao.html*');
   await p.waitForFunction(()=>window.TripSync&&window.PWAStore);
   assert.deepEqual(await p.evaluate(()=>[model.active,model.lockedPlan,model.B.entries[0].amount]),['A','A',29600]);
   await p.setViewportSize({width:320,height:680});await shot('iphone-island');
   assert.deepEqual(errors,[]);
   console.log('OK plan locks: independent totals, reopen, cancel, switch, zero index, unlock and island bridge');
 }finally{server.kill();await browser?.close()}
})().catch(e=>{console.error(e.message.slice(0,510),e.stack.split('\n').filter(t=>t.includes('pwa-plan-lock')).join(' '));process.exitCode=1});
