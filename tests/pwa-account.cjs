// Run node pwa/build.mjs && node tests/pwa-account.cjs [--chromium].
// All devices, trips and inboxes are synthetic. No deployed origin is used.
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {spawn}=require('node:child_process'),{randomBytes,randomInt}=require('node:crypto');
const {once}=require('node:events'),assert=require('node:assert/strict');
const path=require('node:path');
async function test(){
 const admin=randomBytes(32).toString('hex');
 const otp=String(randomInt(100000,1000000));
 const proc=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,PORT:0,TRIPBOOK_ADMIN:admin,TRIPBOOK_TEST_OTP:otp}});
 const failures=[],writes=new Map();
 let browser;
 try{
   const [line]=await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('Preview failed')})]);
   const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
   browser=process.argv.includes('--chromium')?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
   const page=async(width=375)=>{
     const p=await browser.newPage({...devices['iPhone 13'],viewport:{width,height:747},deviceScaleFactor:1});
     p.setDefaultTimeout(11000);writes.set(p,0);
     p.on('pageerror',e=>failures.push(e.name));
     p.on('request',r=>{
       if(r.url()===url+'v1/trip'&&r.method()==='PUT')writes.set(p,writes.get(p)+1);
       if(/^https?:/.test(r.url())&&!r.url().startsWith(url))failures.push('external');
       if(r.url().includes('@'))failures.push('private URL');
     });
     await p.goto(url);
     await p.waitForFunction(()=>window.TripSync&&navigator.serviceWorker.controller);
     return p;
   };
   const proof=async(p,name)=>{
     if(process.env.TRIPBOOK_UI_PROOF)await p.screenshot({animations:'disabled',path:path.join(process.env.TRIPBOOK_UI_PROOF,name+'.png')});
   };
   const sheet=p=>p.locator('#tb-sync');
   const ready=p=>p.waitForFunction(()=>!document.querySelector('#tb-sync[aria-busy]'));
   const check=async p=>{
     await ready(p);
     assert.ok(await p.evaluate(()=>{
       const body=document.querySelector('#tb-sync .ts-sheet');
       return !body||body.scrollWidth<=body.clientWidth+1;
     }),'sheet horizontal overflow');
   };
   const exact=(p,name)=>sheet(p).getByRole('button',{name,exact:true});
   const click=async(p,name,n=0)=>{
     await exact(p,name).nth(n).click();await check(p);
   };
   const go=async(p,name)=>{
     await p.locator('[data-a="'+name+'"]').first().click();
     await check(p);
   };
   const home=async p=>{
     await p.evaluate(()=>PWAStore.flush());
     await p.goto(url);await p.waitForFunction(()=>window.TripSync&&window.tripOffline);
   };
   const sync=async p=>{await p.locator('.web-sync').first().click();await check(p)};
   const status=p=>sheet(p).locator('[role=status]').innerText();
   const files=async p=>{await go(p,'files');await go(p,'webAccount')};
   const close=p=>click(p,'关闭');
   const account=async(p,email,device,bad=false)=>{
     await files(p);
     if(bad)await proof(p,'login');
     await sheet(p).getByLabel('邮箱地址').fill(email);
     await click(p,'发送验证码');
     const code=sheet(p).locator('[autocomplete=one-time-code]');
     if(bad){
       await code.fill('000000');await click(p,'验证并登录');
       assert.match(await status(p),/验证码/);
     }
     await code.fill(otp);
     await sheet(p).getByLabel('本机名称').fill(device);
     await click(p,'验证并登录');
     await sheet(p).getByText(email,{exact:true}).first().waitFor();
     assert.ok(await p.evaluate(async email=>{
       const db=await new Promise((ok,no)=>{
         const r=indexedDB.open('tripbook-creator-v1');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
       });
       const rec=await new Promise((ok,no)=>{
         const r=db.transaction('private').objectStore('private').get('account');
         r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
       });
       db.close();
       return rec&&rec.key.extractable===false&&rec.box.byteLength>43&&!JSON.stringify(rec).includes(email)&&
         !PWAStore.keys().some(k=>PWAStore.getItem(k).includes(email));
     },email));
   };
   const a=await page(320),b=await page(390),guest=await page(360);
   const email='traveler@example.test',member='guest@example.test';
   // Keep an old anonymous owner link, then explicitly associate it.
   await go(a,'files');await go(a,'example');await go(a,'confirm');
   const id=await a.evaluate(()=>portfolio().find(t=>t.kind==='custom').id);
   await home(a);await sync(a);await click(a,'发起共享');
   await sheet(a).locator('select').selectOption(id);
   await sheet(a).getByLabel('设备名称').fill('主手机');await sheet(a).locator('[type="password"]').fill(admin);
   await click(a,'确认并共享');await close(a);
   await account(a,email,'主手机',true);
   await click(a,'绑定到账号');await click(a,'确认绑定');
   assert.match(await status(a),/已绑定/);
   await click(a,'开启云同步');
   await sheet(a).locator('select').selectOption('nanao');
   await click(a,'确认开启');await click(a,'‹ 返回');
   await proof(a,'cloud');
   assert.equal(await exact(a,'管理共享').count(),2);
   await click(a,'立即备份');await sheet(a).locator('select').selectOption(id);await click(a,'确认备份');
   await click(a,'云端备份 · 3');await proof(a,'versions');
   assert.equal(await exact(a,'恢复副本').count(),3);
   await click(a,'恢复副本');await click(a,'确认恢复');
   assert.equal(await a.evaluate(()=>allTrips.size),3);
   await click(a,'云端备份 · 3');await click(a,'删除');await click(a,'确认删除');
   assert.equal(await exact(a,'恢复副本').count(),2);
   await close(a);
   console.log('OK · OTP, encrypted login, legacy owner binding, cloud creation, backup history, independent copy and delete');
   await account(b,email,'备用手机');
   assert.equal(await exact(b,'恢复到本机').count(),2);
   await click(b,'恢复到本机');await click(b,'确认恢复');
   await click(b,'恢复到本机');await click(b,'确认恢复');
   assert.equal(await exact(b,'恢复到本机').count(),0);
   assert.equal(await b.evaluate(()=>allTrips.size),3);
   await click(b,'管理共享');await click(b,'仅本机解绑');await click(b,'确认解绑');await close(b);
   await go(b,'webAccount');await click(b,'恢复到本机');await click(b,'确认恢复');
   await close(b);
   assert.equal(await b.evaluate(()=>allTrips.size),4);
   const other=await b.evaluate(()=>portfolio().find(t=>t.kind==='custom').id);
   await b.evaluate(id=>{
     const raw=tripSync.snapshot(id),t=JSON.parse(raw);
     t.title='新手机上的旅行';
     t.plans[0].entries.push({id:'entry34',item:'',title:'车票',category:'bus',amount:35.79,day:0,payer:0,memo:'换机测试'});
     tripSync.apply(id,raw,JSON.stringify(t));
   },other);
   const manual=async(p,title)=>{
     await home(p);await sync(p);
     const card=sheet(p).locator('section').filter({hasText:title});
     await card.getByRole('button',{name:'立即同步',exact:true}).click();await check(p);
   };
   await manual(b,'新手机上的旅行');await close(b);
   await manual(a,/周末漫游|新手机上的旅行/);await close(a);
   assert.equal(await a.evaluate(id=>allTrips.get(id).title,id),'新手机上的旅行');
   assert.equal(await a.evaluate(id=>allTrips.get(id).plans[0].entries.at(-1).amount,id),35.79);
   console.log('OK · both trip kinds, owner restoration, safe detach and cross-device sync');
   await go(a,'open:'+id);await go(a,'webShareTrip');
   await click(a,'改发只读邀请');
   const invite=await sheet(a).locator('.ts-ticket code').textContent();
   await close(a);
   await guest.goto(url+'join#t='+invite);
   await sheet(guest).getByLabel('设备名称').fill('旅伴的手机');await click(guest,'加入旅行');assert.match(await status(guest),/只读/);await close(guest);
   const visitor=await guest.evaluate(()=>portfolio().find(t=>t.kind==='custom').id);
   await guest.evaluate(id=>{
     const raw=tripSync.snapshot(id),t=JSON.parse(raw);t.title='游客本机修改';
     tripSync.apply(id,raw,JSON.stringify(t));
   },visitor);
   await sync(guest);await click(guest,'立即同步');assert.match(await status(guest),/只读/);
   assert.equal(writes.get(guest),0);
   await close(guest);
   await account(guest,member,'同行设备');
   assert.equal(await exact(guest,'恢复到本机').count(),0);
   // Race the grant with binding: the viewer has not pulled the new role.
   await click(guest,'绑定到账号');
   const manage=async()=>{
     await sync(a);
     await sheet(a).locator('section').filter({hasText:'新手机上的旅行'}).getByRole('button',{name:'管理共享'}).click();
     await click(a,'管理设备');
   };
   await manage();await proof(a,'members');
   await click(a,'允许编辑');await click(a,'确认更改');await close(a);
   await click(guest,'确认绑定');await close(guest);
   await home(guest);await sync(guest);await click(guest,'立即同步');await close(guest);
   assert.equal(writes.get(guest),0);
   assert.ok(await guest.evaluate(()=>portfolio().some(t=>t.archived&&t.title.startsWith('游客本机修改'))));
   await guest.evaluate(id=>{
     const raw=tripSync.snapshot(id),t=JSON.parse(raw);t.title='授权后修改';
     tripSync.apply(id,raw,JSON.stringify(t));
   },visitor);
   await sync(guest);await click(guest,'立即同步');await close(guest);
   assert.equal(writes.get(guest),1);
   console.log('OK · anonymous viewer invitation, viewer-only edit stays local, member binding and editor grant');
   await home(a);await files(a);await click(a,'登录设备');
   await click(a,'远程退出');await click(a,'确认退出');
   await close(a);
   await home(b);await files(b);
   await sheet(b).getByLabel('邮箱地址').waitFor();
   assert.equal(await b.evaluate(()=>TripSync.status().count),0);
   assert.equal(await b.evaluate(()=>allTrips.size),4);
   await close(b);
   await home(a);
   const backupId=await a.evaluate(id=>portfolio().find(t=>t.kind==='custom'&&t.id!==id).id,id);
   await go(a,'open:'+backupId);await go(a,'webShareTrip');
   assert.equal(await sheet(a).locator('input[type=password]').count(),0);
   await click(a,'确认并共享');
   assert.match(await status(a),/邮箱账号/);
   await close(a);
   await home(a);await files(a);await click(a,'退出登录');await click(a,'确认退出');
   assert.equal(await a.evaluate(()=>TripSync.status().count),0);
   assert.equal(await a.evaluate(()=>allTrips.size),3);
   await close(a);
   await go(guest,'files');await guest.context().setOffline(true);await go(guest,'webAccount');
   await click(guest,'退出登录');await click(guest,'仅清除本机登录');
   assert.equal(await guest.evaluate(()=>TripSync.status().count),0);
   assert.equal(await guest.evaluate(()=>allTrips.size),3);
   assert.deepEqual(failures,[]);
   console.log('OK · remote sign-out, local and offline sign-out preserve all local trips and remove account grants');
 }finally{
   await browser?.close();proc.kill();
 }
}
test().catch(e=>{console.error(e.name,e.message.split('\n')[0],e.stack.split('\n').filter(l=>l.includes('pwa-account.cjs')).slice(-3));process.exitCode=1});
