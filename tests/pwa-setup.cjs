// node pwa/build.mjs && node tests/pwa-setup.cjs [--chromium]
// Mock a nonstandard HTTPS origin. Only the local, disposable PGlite process
// receives requests. No public site, app account, or production DB is contacted.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {randomBytes}=require('node:crypto');
const {once}=require('node:events');
const fs=require('node:fs');
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {invite}=require('./pwa-login.cjs');

async function main(){
 const proc=spawn(process.execPath,['pwa/serve.mjs'],{env:{
   PORT:'0',TRIPBOOK_ADMIN:randomBytes(32).toString('hex'),TRIPBOOK_TEST_INVITE:invite
 }});
 let browser;
 try{
   const [line]=await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('Preview failed')})]);
   const api=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
   const user='测试旅伴',password=randomBytes(18).toString('hex');
   const register=await fetch(api+'/v1/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},
     body:JSON.stringify({username:user,password,inviteCode:invite,device:'隔离测试'})});
   assert.equal(register.status,200);
   const chrome=process.argv.includes('--chromium');
   browser=chrome?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
   const ctx=await browser.newContext({...devices['iPhone 13'],deviceScaleFactor:1,
     viewport:{width:320,height:700},acceptDownloads:true,serviceWorkers:'block'});
   // WebKit's SW registrations may bypass route interception. The dedicated
   // offline regression runs with a real worker on localhost.
   await ctx.addInitScript(()=>Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>{throw Error('Mock origin')}}}));
   const old='https://prior.test:54101',current='https://tripbook.fixture.nyat.app:54102';
   const errors=[],requests=[];
   let expected=old;
   await ctx.route('**/*',async route=>{
     const req=route.request(),u=new URL(req.url());
     if(u.origin!==expected||u.username||u.password||u.hash){
       errors.push('unexpected destination');return route.abort();
     }
     requests.push(req.method()+' '+u.pathname);
     const headers={};
     for(const key of ['authorization','content-type'])if(req.headers()[key])headers[key]=req.headers()[key];
     const res=await fetch(api+u.pathname+u.search,{method:req.method(),headers,body:req.postDataBuffer(),redirect:'error'});
     const out=Object.fromEntries(res.headers);
     for(const key of ['content-length','content-encoding','transfer-encoding','connection'])delete out[key];
     await route.fulfill({status:res.status,headers:out,body:Buffer.from(await res.arrayBuffer())});
   });
   const p=await ctx.newPage();p.setDefaultTimeout(14000);
   p.on('pageerror',e=>errors.push(e.message));
   const go=a=>p.locator('[data-a="'+a+'"]').first().click();
   const sheet=p.locator('#tb-sync');
   const press=name=>sheet.getByRole('button',{name,exact:true}).first().click();
   const ready=()=>p.waitForFunction(()=>window.PWAStore&&window.TripSync&&!document.querySelector('#tb-sync'));
   const login=async()=>{
     await sheet.getByLabel('用户名',{exact:true}).fill(user);
     await sheet.getByLabel('密码',{exact:true}).fill(password);
     await press('登录账号');await ready();
   };
   const openBackup=async(data,action='webMoveFile')=>{
     const [file]=await Promise.all([p.waitForEvent('filechooser'),go(action)]);
     await file.setFiles({name:'travel.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
     await p.locator('.web-import').waitFor();
     assert.ok(await p.evaluate(()=>document.querySelector('#sheet').scrollWidth<=innerWidth));
   };
   const checks=p.locator('.web-import input'),confirm=p.locator('#sheet [data-a=confirm]');
   await p.goto(old+'/');await login();
   await go('files');await go('webSettings');await go('example');await go('confirm');
   await go('files');await go('webAccount');await press('开启云同步');
   await sheet.locator('select').selectOption(await p.evaluate(()=>portfolio().find(t=>t.kind==='custom').id));
   await press('确认开启');await press('‹ 返回');await press('关闭');
   await go('files');
   await go('webStorage');
   const [download]=await Promise.all([p.waitForEvent('download'),go('webExport')]);
   const backup=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
   const local=Object.values(backup.values).map(JSON.parse).find(t=>t.kind==='custom');
   assert.equal(Object.keys(backup.values).length,2);
   backup.values.tb_local=JSON.stringify({...local,id:'local',title:'仅本机 <测试> & 账本',archived:true});
   backup.values.tb_other=JSON.stringify({...local,id:'other',title:'不选这份'});
   await p.evaluate(()=>PWAStore.flush());
   expected=current;
   await p.goto(current+'/#tripbook-setup');
   await sheet.getByText(/请核对新地址/).waitFor();
   assert.equal(p.url(),current+'/');
   assert.match(await sheet.innerText(),/nyat\.app:54102/);
   assert.ok(await p.evaluate(()=>!window.PWAStore&&!window.TripSync));
   await login();
   assert.equal(await p.evaluate(()=>allTrips.size),1);
   await go('webMove');await go('webMoveCloud');
   await press('恢复到本机');await press('确认恢复');await press('关闭');
   await p.waitForFunction(()=>allTrips.size===2&&TripSync.status().count===1);
   const original=await p.evaluate(()=>[...allTrips.keys()]);
   const before=requests.length;
   await go('webMove');await openBackup(backup);
   assert.equal(await checks.count(),4);
   assert.equal(await p.locator('.web-import input:checked').count(),2);
   assert.match(await p.locator('.web-import').innerText(),/仅本机 <测试> & 账本/);
   await checks.nth(3).uncheck();await checks.nth(2).uncheck();
   assert.ok(await confirm.isDisabled());
   await checks.nth(2).check();await confirm.click();
   await p.waitForFunction(()=>allTrips.size===3);
   assert.ok(await p.evaluate(ids=>ids.every(id=>allTrips.has(id))&&TripSync.status().count===1&&
     [...allTrips.values()].some(t=>t.archived&&t.title.includes('仅本机')&&t.id!=='local'),original));
   await go('dismissMove');await go('files');await go('webStorage');await go('webMove');
   await openBackup({...backup,version:2});
   assert.equal(await p.locator('.web-import input:checked').count(),1);
   await p.locator('#sheet [data-a=close]').first().click();
   await go('webStorage');await openBackup(backup,'import');
   assert.equal(await p.locator('.web-import input:checked').count(),4);
   await p.locator('#sheet [data-a=close]').first().click();
   assert.ok(!requests.slice(before).some(r=>r.startsWith('POST /v1/cloud/create')||r.startsWith('PUT /v1/trip')));
   await p.goto(current+'/');await ready();
   assert.equal(await p.evaluate(()=>allTrips.size),3);
   assert.equal(await p.locator('[data-a=webMove]').count(),0);
   await go('files');await go('webSettings');await go('about');assert.match(await p.locator('#sheet').innerText(),/3\.15\.0/);
   await p.goto(current+'/join#t='+'b'.repeat(22));
   await sheet.getByText('收到同行邀请',{exact:true}).waitFor();
   assert.ok(!requests.includes('POST /v1/join'));
   assert.deepEqual(errors,[]);
   console.log('OK',chrome?'Chromium':'WebKit','setup fragment, isolated origins, account restore, selective local-only import, ordinary root and invitations');
 }finally{await browser?.close();proc.kill()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
