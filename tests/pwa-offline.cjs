// node pwa/build.mjs && node tests/pwa-offline.cjs [--chromium]
// The default server is ephemeral. This test never creates a shared trip.
const {signup,invite}=require('./pwa-login.cjs');
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {spawn}=require('node:child_process'),{randomBytes}=require('node:crypto');
const {once}=require('node:events'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{pathToFileURL}=require('node:url');
async function main(){
 const errors=[],tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tb-web-'));
 let proc, browser;
 try{
   let url;
   if(!url){
     proc=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,PORT:0,TRIPBOOK_TEST_INVITE:invite,TRIPBOOK_ADMIN:randomBytes(32).toString('hex')}});
     const line=await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('preview failed')})]);
     url=line[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
   }
   const chrome=process.argv.includes('--chromium');
   browser=chrome?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
   const ctx=await browser.newContext({...devices['iPhone 13'],deviceScaleFactor:1,acceptDownloads:true});
   const p=await ctx.newPage();p.setDefaultTimeout(12000);
   p.on('pageerror',e=>errors.push(e.message));
   const click=a=>p.locator('[data-a="'+a+'"]').first().click();
   // TripSync is published before the encrypted AI settings are read. The
   // library scripts (including portfolio) run only after that async step.
   const ready=()=>p.waitForFunction(()=>window.PWAStore&&window.TripSync&&window.tripSync&&
     !document.documentElement.classList.contains('tb-locked')&&navigator.serviceWorker.controller&&window.tripOffline);
   const save=async a=>{
     const [file]=await Promise.all([p.waitForEvent('download'),click(a)]);
     const out=path.join(tmp,file.suggestedFilename());await file.saveAs(out);return out;
   };
   await p.goto(url);await signup(p);await ready();
   for(const width of [320,375,390,430]){
     await p.setViewportSize({width,height:780});
     assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   }
   await click('install');await click('close');await click('files');await click('webSettings');await click('example');await click('confirm');
   const id=await p.evaluate(()=>portfolio().find(t=>t.kind==='custom').id);
   await click('open:'+id);await click('ledger');await click('bill');
   await p.fill('#fields [name=title]','离线午餐');await p.fill('#fields [name=amount]','16.25');
   await p.click('#fields [type=submit]');
   await p.waitForFunction(()=>plan().entries.some(x=>x.title==='离线午餐'&&x.amount===16.25));
   await p.evaluate(()=>PWAStore.flush());
   await ctx.setOffline(true);
   await p.reload();await ready();await click('open:'+id);await click('ledger');
   await p.getByText('离线午餐',{exact:false}).first().waitFor();
   await click('bill');await p.fill('#fields [name=title]','海边公交');await p.fill('#fields [name=amount]','7.08');
   await p.click('#fields [type=submit]');await p.evaluate(()=>PWAStore.flush());
   const tab=async name=>{
     await p.locator('.web-receipts [data-review="'+name+'"]').click();
     await panel.locator('.ts-review').waitFor();
   };
   const panel=p.locator('#tb-sync');
   const choose=label=>panel.getByRole('button',{name:label,exact:true}).click();
   const width=async()=>assert.ok(await panel.locator('.ts-sheet').evaluate(x=>x.scrollWidth<=x.clientWidth+1));
   const restore=async title=>{
     await tab('trash');await width();
     assert.match(await panel.innerText(),new RegExp(title));
     await choose('恢复这笔');await choose('确认恢复');
     await panel.getByText(/已恢复这笔费用/).waitFor();await choose('关闭');
     await tab('history');await width();
     assert.match(await panel.innerText(),/恢复账目/);await choose('关闭');
   };
   await p.setViewportSize({width:320,height:690});
   assert.match(await p.locator('.web-queue').innerText(),/仅保存在本机/);
   await click('bill');await p.fill('#fields [name=title]','再乘公交');await p.fill('#fields [name=amount]','7.08');
   await p.click('#fields [type=submit]');
   await tab('duplicates');await width();
   assert.match(await panel.innerText(),/海边公交.*再乘公交/);await choose('关闭');
   assert.equal(await p.evaluate(()=>plan().entries.length),3);
   const last=await p.evaluate(()=>plan().entries.at(-1).id);
   await click('billEdit:'+last);await click('billRemove:'+last);await click('confirm');
   await p.evaluate(()=>PWAStore.flush());await p.reload();await ready();await click('open:'+id);await click('ledger');
   await restore('再乘公交');
   assert.equal(await p.evaluate(()=>plan().entries.filter(x=>x.amount===7.08).length),2);
   await click('overview');await click('home');await click('open:nanao');
   await p.waitForURL('**/nanao.html*');await ready();
   await p.click('[data-select-plan=A]');await p.click('[data-select-plan=B]');
   await p.click('.dock a[href="#budget"]');
   for(const memo of ['小吃','甜点']){
     await p.fill('#amount','12.50');await p.fill('#memo',memo);await p.click('#submitExpense');
   }
   await tab('duplicates');await width();assert.match(await panel.innerText(),/小吃.*甜点/);await choose('关闭');
   p.once('dialog',dialog=>dialog.accept());
   await p.locator('.entry-actions button.danger').first().click();
   await restore('甜点');
   assert.equal(await p.evaluate(()=>state().entries.filter(x=>x.amount===1250).length),2);
   await p.click('.book-home');await p.waitForURL('**/index.html');await ready();
   const records=()=>p.evaluate(()=>portfolio().map(t=>[t.id,t.plans?.[0]?.entries.at(-1)?.amount]));
   const original=await records();assert.ok(original.some(([key,x])=>key===id&&x===7.08));
   const cache=await p.evaluate(async()=>await Promise.all((await caches.keys()).map(async n=>(await (await caches.open(n)).keys()).map(r=>new URL(r.url).pathname))));
   assert.equal(cache.length,1);assert.equal(cache[0].length,6);assert.ok(cache[0].every(s=>!s.startsWith('/v1/')));
   await ctx.setOffline(false);
   await click('files');await click('webStorage');const file=await save('webExport');
   const data=JSON.parse(fs.readFileSync(file,'utf8'));
   assert.equal(Object.keys(data.values).length,2);
   for(const value of Object.values(data.values))assert.ok(JSON.parse(value).journal.events.some(e=>e.type==='restore'));
   assert.deepEqual(Object.keys(data).sort(),['format','values','version']);
   await p.setInputFiles('#pick',file);await click('confirm');
   await p.waitForFunction(()=>allTrips.size===4);await p.reload();await ready();
   assert.equal((await records()).length,4);
   for(const [key,amount] of original)assert.deepEqual((await records()).find(([k])=>k===key),[key,amount]);
   await click('open:'+id);await click('export:'+id);const html=await save('saveHtml:'+id);
   const independent=await browser.newPage();independent.on('pageerror',e=>errors.push(e.message));
   await independent.goto(pathToFileURL(html).toString());await independent.locator('[data-a="ledger"]').waitFor();
   assert.equal(await independent.evaluate(()=>!window.TripSync&&!window.PWAStore&&plan().entries.at(-1).amount===7.08),true);
   assert.deepEqual(errors,[]);
   console.log('OK',chrome?'Chromium':'WebKit','offline restart, both island plans, ledger, backups as independent copies, portable HTML and public-only cache');
 }finally{await browser?.close();proc?.kill();fs.rmSync(tmp,{recursive:true,force:true})}
}
main().catch(e=>{console.error(e);process.exitCode=1});
