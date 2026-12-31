// Account boundary and real service worker replacement. Use --from-3140, --from-3130, --from-3120, --from-3111, --from-3110, --from-3100, --from-390, --from-380, --from-374, --from-373, --from-372, --from-371, --from-370 or --from-362 for
// an earlier source with account-scoped data (the default old source is 3.5).
// Run after node pwa/build.mjs. TRIPBOOK_PREVIOUS_WEB may point to the old
// build folder containing pwa-assets.json. Uses loopback and synthetic data.
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {spawn}=require('node:child_process'),{randomBytes}=require('node:crypto');
const {once}=require('node:events'),assert=require('node:assert/strict');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {invite}=require('./pwa-login.cjs');
async function main(){
 const proc=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,PORT:0,TRIPBOOK_TEST_INVITE:invite,TRIPBOOK_ADMIN:randomBytes(32).toString('hex')}});
 const previous=process.env.TRIPBOOK_PREVIOUS_WEB;
 const source=process.argv.find(x=>/^--from-(362|37[01234]|380|390|3100|3110|3111|3120|3130|3140)$/.test(x))?.slice(7);
 const scopedUpgrade=!!(previous&&source);
 let browser,proxy,upgrading=!!previous;
 try{
   const [line]=await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('Preview failed')})]);
   const api=line.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
   const pwd=randomBytes(18).toString('hex');
   const register=async username=>{
     const result=await fetch(api+'v1/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},
       body:JSON.stringify({username,password:pwd,inviteCode:invite,device:'测试机'})});
     assert.equal(result.status,200);
   };
   await register('海浪甲');await register('火车乙');
   let url=api;
   if(previous){
     const meta=JSON.parse(fs.readFileSync(path.join(previous,'pwa-assets.json')));
     proxy=http.createServer((req,res)=>{
       const name=req.url.split('?')[0].slice(1)||'index.html';
       if(upgrading&&meta.files.includes(name)){
         const data=fs.readFileSync(path.join(previous,'pwa',name));
         const type=name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.js')?'text/javascript':name.endsWith('.png')?'image/png':'application/manifest+json';
         res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-cache','X-TripBook-Build':meta.build});res.end(data);
       }else{
         const headers={...req.headers};delete headers.host;
         const out=http.request(api+req.url.slice(1),{method:req.method,headers},response=>{
           res.writeHead(response.statusCode,response.headers);response.pipe(res);
         });
         req.pipe(out);
       }
     }).listen(0,'127.0.0.1');await once(proxy,'listening');
     url='http://127.0.0.1:'+proxy.address().port+'/';
   }
   browser=process.argv.includes('--chromium')?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
   const ctx=await browser.newContext({...devices['iPhone 13'],deviceScaleFactor:1});
   const failures=[];
   ctx.on('page',page=>page.on('pageerror',e=>failures.push(e.name)));
   ctx.setDefaultTimeout(10000);
   let p=await ctx.newPage();
   const click=a=>p.locator('[data-a="'+a+'"]').first().click();
   const tap=name=>p.locator('#tb-sync').getByRole('button',{name,exact:true}).click();
   const fill=(name,value)=>p.locator('#tb-sync').getByLabel(name,{exact:true}).fill(value);
   const ready=()=>p.waitForFunction(()=>!!(window.TripSync&&window.tripOffline&&navigator.serviceWorker.controller));
   const locked=async page=>{
     await page.locator('#tb-sync').getByLabel('用户名',{exact:true}).waitFor();
     assert.ok(await page.evaluate(()=>!window.PWAStore&&!window.TripSync&&!window.tripSync&&!document.querySelector('dialog[open]')));
   };
   const login=async name=>{await fill('用户名',name);await fill('密码',pwd);await tap('登录账号');await ready()};
   const switchUser=async()=>{
     await click('files');await click('webswitch');await tap('退出并切换');await locked(p);
   };
   await p.goto(url);
   if(!upgrading||scopedUpgrade){await locked(p);await login('海浪甲')}
   else{
     await ready();await click('files');await click('webAccount');await login('海浪甲');
     await tap('关闭');
   }
   await p.evaluate(async()=>{
     const t=normalize({...sample.trip,id:'weekend',title:'甲的旧旅行'});
     t.plans[0].entries=[{id:'bill',item:'',title:'午餐',category:'food',amount:88.66,day:0,payer:0,memo:'旧版备注'}];
     put(normalize(t));await PWAStore.flush();
   });
   await click('files');await click('webAccount');await tap('开启云同步');
   await p.locator('#tb-sync select').selectOption('weekend');await tap('确认开启');
   await p.locator('#tb-sync').getByText('管理共享',{exact:true}).waitFor();await tap('关闭');
   if(scopedUpgrade){
     assert.equal(await p.evaluate(()=>typeof window.tripSync.review),source==='362'?'undefined':'function');
     await click('home');
     // Leave an unsynced legacy edit in the account's private database.
     await p.locator('.web-sync').first().click();await tap('管理共享');await tap('暂停自动同步');await tap('关闭');
     await ctx.setOffline(true);await p.goto(url);await ready();
     await p.evaluate(async()=>{
       const copy=normalize(allTrips.get('weekend'));copy.title='旧版离线修改';put(copy);await PWAStore.flush();
     });
     await ctx.setOffline(false);
     upgrading=false;
     await p.evaluate(async()=>await (await navigator.serviceWorker.getRegistration()).update());
     await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting);
     await p.close();p=await ctx.newPage();await p.waitForTimeout(600);await p.goto(url);

     await ready();
     // An older controller can also display the trips. Verify the new offline shell.
     await p.waitForFunction(async build=>{
       const reg=await navigator.serviceWorker.getRegistration();
       if(reg?.active?.state!=='activated'||reg.active!==navigator.serviceWorker.controller||reg.waiting)return false;
       const name='tripbook-shell-'+build;
       if(!(await caches.keys()).includes(name))return false;
       const response=await (await caches.open(name)).match('/index.html');
       return response?.headers.get('X-TripBook-Build')===build;
     },JSON.parse(fs.readFileSync('build/pwa-assets.json','utf8')).build);
     assert.equal(await p.evaluate(()=>typeof window.tripSync.review),'function');
     assert.deepEqual(await p.evaluate(()=>{const t=allTrips.get('weekend'),x=t.plans[0].entries[0];return [allTrips.size,x.amount,x.memo,t.title,TripSync.status().count,TripSync.status().pending]}),[2,88.66,'旧版备注','旧版离线修改',1,1]);
     await ctx.setOffline(true);await p.reload();await ready();await click('open:weekend');await click('ledger');
     await click('billEdit:bill');await click('billRemove:bill');await click('confirm');
     await p.click('[data-review="trash"]');await tap('恢复这笔');await tap('确认恢复');
     await p.locator('#tb-sync').getByText(/已恢复这笔费用/).waitFor();await tap('关闭');
     assert.deepEqual(await p.evaluate(()=>{const t=allTrips.get('weekend'),x=t.plans[0].entries[0];return [x.amount,x.memo,x.id,t.journal.events.map(e=>e.type)]}),[88.66,'旧版备注','bill',['restore','delete']]);
     await click('overview');await click('home');await ctx.setOffline(false);
     await p.locator('.web-sync').first().click();await tap('立即同步');
     await p.locator('#tb-sync [role=status]').getByText(/已上传|双方已同步/).waitFor();
     await tap('关闭');assert.equal(await p.evaluate(()=>TripSync.status().pending),0);
     assert.deepEqual(failures,[]);
     console.log('OK '+(source[0]+'.'+source.slice(1,-1)+'.'+source.at(-1))+' -> 3.15.0 worker refresh, account, paused grant, unsynced title, old receipt + memo, offline restart, restore and resync');
     return;
   }
   if(upgrading){
     upgrading=false;
     await p.evaluate(async()=>await (await navigator.serviceWorker.getRegistration()).update());
     await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting);
     await p.close();p=await ctx.newPage();await p.waitForTimeout(600);await p.goto(url);
     await p.locator('#tb-sync').getByText('发现旧版旅行库',{exact:true}).waitFor();
     assert.equal(await p.evaluate(()=>!!window.PWAStore||document.body.innerText.includes('甲的旧旅行')),false);
     await tap('关联到当前账号');await ready();
     assert.deepEqual(await p.evaluate(()=>{const x=allTrips.get('weekend').plans[0].entries[0];return [allTrips.size,x.amount,x.memo,TripSync.status().count]}),[2,88.66,'旧版备注',1]);
     console.log('OK · 3.5 worker replacement, migration approval, granted room, ledger and notes');
   }
   await ctx.setOffline(true);await p.reload();await ready();
   await p.evaluate(async()=>{
     const raw=tripSync.snapshot('weekend'),t=JSON.parse(raw);t.title='甲的离线旅行';
     tripSync.apply('weekend',raw,JSON.stringify(t));await PWAStore.flush();
   });
   assert.equal(await p.evaluate(()=>TripSync.status().pending),1);
   await click('files');await click('weblogout');await tap('仅清除本机登录');await locked(p);
   await ctx.setOffline(false);await login('火车乙');
   assert.deepEqual(await p.evaluate(()=>[allTrips.size,TripSync.status().count,TripSync.profile().migration]),[1,0,false]);
   await p.evaluate(async()=>{
     const t=normalize({...sample.trip,id:'weekend',title:'乙的私人旅行'});
     put(t);await PWAStore.flush();
   });
   await p.goto(url+'nanao.html?id=nanao');await ready();
   await p.click('.book-home');await p.waitForURL('**/index.html');await ready();
   const other=await ctx.newPage();await other.goto(url);await other.waitForFunction(()=>!!window.TripSync);
   await switchUser();await locked(other);await other.close();
   await login('海浪甲');
   assert.equal(await p.evaluate(()=>allTrips.get('weekend').title),'甲的离线旅行');
   await p.locator('.web-sync').first().click();await tap('立即同步');
   await p.locator('#tb-sync [role=status]').getByText(/已上传|双方已同步/).waitFor();
   await tap('关闭');assert.equal(await p.evaluate(()=>TripSync.status().pending),0);
   await switchUser();await login('火车乙');
   assert.equal(await p.evaluate(()=>allTrips.get('weekend').title),'乙的私人旅行');
   console.log('OK · offline sign-out and session renewal, same-ID trips isolated across accounts, other tab locked');
   const create=async(local,title)=>{
     await click('new');await p.fill('#fields input[name=title]',title);
     if(local)await p.selectOption('#fields select[name=syncMode]','local');
     await p.click('#fields [type=submit]');await p.waitForFunction(title=>current?.title===title,title);
     await p.evaluate(()=>PWAStore.flush());await click('home');
   };
   await ctx.setOffline(true);await create(true,'本机旅行');await create(false,'同步旅行');
   assert.equal(await p.evaluate(()=>TripSync.status().waiting),1);
   await p.reload();await ready();await ctx.setOffline(false);
   await p.waitForFunction(()=>TripSync.status().count===1&&TripSync.status().waiting===0);
   assert.deepEqual(await p.evaluate(()=>['本机旅行','同步旅行'].map(name=>TripSync.status(portfolio().find(t=>t.title===name).id).count)),[0,1]);
   assert.deepEqual(failures,[]);
   console.log('OK · opt-out and queued cloud creation after offline restart');
   // Simulate successful delivery with the response lost. The retry queue
   // must stop before navigating away, on reconnect and after process restart.
   await p.evaluate(()=>{
     const original=window.fetch;
     window.testRequests=0;
     window.fetch=async(...args)=>{
       const res=await original(...args);
       if(String(args[0]).endsWith('/v1/cloud/create')&&res.ok){
         window.testRequests++;throw Error('Response lost');
       }
       return res;
     };
   });
   await create(false,'核对云端');
   await p.waitForFunction(()=>window.testRequests===1&&!TripSync.status().busy);
   await p.evaluate(()=>window.dispatchEvent(new Event('online')));
   await p.waitForFunction(()=>!TripSync.status().busy);
   assert.equal(await p.evaluate(()=>window.testRequests),1);
   await p.reload();await ready();
   await p.locator('.web-sync').first().click();
   await p.locator('#tb-sync').getByText('核对云端旅行',{exact:true}).waitFor();
   assert.equal(await p.evaluate(()=>TripSync.status().waiting),1);
   await tap('保留本机并移除提醒');
   assert.equal(await p.evaluate(()=>TripSync.status().waiting),0);
   assert.deepEqual(failures,[]);
   console.log('OK · lost acknowledgement stops automatic creation across restart');
 }finally{await browser?.close();proxy?.close();proc.kill()}
}
main().catch(e=>{console.error(e.name,e.message.slice(0,240),e.stack.split('\n').filter(s=>s.includes('pwa-isolation.cjs')));process.exitCode=1});
