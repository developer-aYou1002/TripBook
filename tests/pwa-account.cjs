// Run node pwa/build.mjs && node tests/pwa-account.cjs [--chromium].
// All devices, trips and credentials are synthetic. No deployed origin is used.
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {spawn}=require('node:child_process'),{randomBytes}=require('node:crypto');
const {once}=require('node:events'),assert=require('node:assert/strict');
const path=require('node:path');
async function test(){
 const ticket=randomBytes(10).toString('hex').toUpperCase();
 const admin=randomBytes(32).toString('hex');
 const unique=()=>randomBytes(17).toString('hex');
 const password=unique(),updated=unique(),replacement=unique();
 const privateValues=new Set([password,updated,replacement]);
 const proc=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,PORT:0,TRIPBOOK_TEST_INVITE:ticket,TRIPBOOK_ADMIN:admin}});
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
       if(r.url().includes('@')||[...privateValues].some(x=>r.url().includes(x)))failures.push('private URL');
       if(r.url().includes('/v1/auth/')){
         if(!r.url().startsWith(url+'v1/auth/')||r.url().includes('?'))failures.push('foreign auth');
         if(r.url().endsWith('/send')||r.url().endsWith('/verify'))failures.push('old auth');
       }
     });
     await p.goto(url);
     await p.waitForFunction(()=>document.querySelector(".ts-gate")&&navigator.serviceWorker.controller);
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
   const fill=(p,label,text)=>sheet(p).getByLabel(label,{exact:true}).fill(text);
   const recovery=async(p)=>{
     const item=sheet(p).locator('.ts-rescue code');
     await item.waitFor();
     const code=await item.textContent();
     assert.ok(/^[A-Z0-9]{4}(?:-[A-Z0-9]{4}){7}$/.test(code));
     privateValues.add(code);
     await p.keyboard.press('Escape');
     assert.ok(await item.isVisible());
     await click(p,'隐藏恢复码');assert.ok(!(await item.textContent()));
     await click(p,'查看恢复码');assert.ok((await item.textContent())===code);
     await click(p,'我已保存，继续');
     assert.ok(!await p.evaluate(code=>document.body.innerText.includes(code),code));
     return code;
   };
   const checkVault=async(p,username)=>{
     await sheet(p).getByText(username,{exact:true}).first().waitFor();
     assert.ok(await p.evaluate(async secrets=>{
       const db=await new Promise((ok,no)=>{
         const r=indexedDB.open('tripbook-creator-v1');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
       });
       const rec=await new Promise((ok,no)=>{
         const r=db.transaction('private').objectStore('private').get('account');
         r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
       });
       db.close();
       if(!rec||rec.key.extractable!==false||rec.box.byteLength<43)return false;
       const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:rec.iv,additionalData:new TextEncoder().encode(location.origin)},rec.key,rec.box);
       const profile=JSON.parse(new TextDecoder().decode(clear));
       return !('password' in profile||'recoveryCode' in profile||'email' in profile)&&
         !secrets.some(value=>JSON.stringify(rec).includes(value)||PWAStore.keys().some(k=>PWAStore.getItem(k).includes(value)));
     },[username,...privateValues]));
   };
   const account=async(p,username,device,register=false,checkFields=false,registration=ticket,joining=false)=>{
     await sheet(p).getByLabel('用户名',{exact:true}).waitFor();
     assert.ok(await p.evaluate(()=>!window.TripSync&&!window.PWAStore&&!window.tripSync));
     if(checkFields)await proof(p,'login');
     if(register)await click(p,'注册');
     if(checkFields)await proof(p,'register');
     await fill(p,'用户名',username);
     const submit=register?'注册并登录':'登录账号';
     if(checkFields){
       await fill(p,'密码','abcdefgh');await click(p,submit);
       assert.match(await status(p),/10/);
       await fill(p,'密码',password);await fill(p,'确认密码','different');
       await click(p,submit);assert.match(await status(p),/不一致/);
       await click(p,'显示密码');
       assert.equal(await sheet(p).getByLabel('密码',{exact:true}).getAttribute('type'),'text');
       await click(p,'隐藏密码');
     }
     await fill(p,'密码',password);
     if(register)await fill(p,'确认密码',password);
     if(checkFields){
       await click(p,submit);assert.match(await status(p),/20 位/);
       await fill(p,'注册邀请码','A'.repeat(20));
       const sent=p.waitForRequest(req=>req.url()===url+'v1/auth/register');
       await click(p,'检查注册连接');
       const probe=await sent;
       assert.deepEqual(probe.postDataJSON(),{probe:'connection'});
       assert.equal(probe.headers().authorization,undefined);
       assert.match(await status(p),/连接正常/);
       assert.equal(await sheet(p).getByLabel('用户名',{exact:true}).inputValue(),username);
       assert.equal(await sheet(p).getByLabel('注册邀请码',{exact:true}).inputValue(),'A'.repeat(20));
       await p.evaluate(()=>{
         const send=window.fetch;
         window.fetch=async (...args)=>{
           if(String(args[0]).endsWith('/auth/register')){
             window.fetch=send;
             return new Response('<html>blocked-private</html>',{status:403});
           }
           return send(...args);
         };
       });
       await click(p,submit);
       const denial=await status(p);
       assert.match(denial,/注册请求被拒绝.*403/);
       assert.ok(!/blocked-private|没有权限/.test(denial));
       await click(p,submit);
       assert.match(await status(p),/注册邀请码无效/);
     }
     if(register)await fill(p,'注册邀请码',registration.toLowerCase());
     await sheet(p).locator('details summary').click();
     await fill(p,'本机名称',device);await click(p,submit);
     const code=register?await recovery(p):'';
     await p.waitForFunction(()=>window.TripSync&&window.PWAStore);
     if(!joining){await files(p);await checkVault(p,username)}
     return code;
   };
   const a=await page(320),b=await page(390),guest=await page(360);
   const user='旅人_Wave-35',member='同行人35';
   const firstCode=await account(a,user,'主手机',true,true);
   await close(a);await go(a,'webprofile');
   await fill(a,'昵称','追风');await click(a,'列车');await click(a,'保存资料');
   await a.locator('.web-identity strong').getByText('追风').waitFor();
   await go(a,'webcodes');await click(a,'生成注册邀请码');await click(a,'完成');
   await click(a,'撤销');await click(a,'确认撤销');
   assert.equal(await exact(a,'撤销').count(),0);
   await click(a,'生成注册邀请码');
   const registration=await sheet(a).locator('.ts-ticket code').innerText();
   privateValues.add(registration);
   await close(a);
   await go(a,'files');await go(a,'webSettings');await go(a,'example');await go(a,'confirm');
   const id=await a.evaluate(()=>portfolio().find(t=>t.kind==='custom').id);
   await home(a);await sync(a);await click(a,'发起共享');
   await sheet(a).locator('select').selectOption(id);
   await sheet(a).getByLabel('设备名称').fill('主手机');assert.equal(await sheet(a).locator('[type="password"]').count(),0);
   await click(a,'确认并共享');await close(a);
   await files(a);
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
   console.log('OK · registration, encrypted login, profile, code issue and cancellation, cloud creation, backup history, independent copy and delete');
   await account(b,user,'备用手机');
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
   assert.equal(new URL(guest.url()).hash,'');
   await account(guest,member,'同行设备',true,false,registration,true);
   assert.equal(await guest.evaluate(()=>TripSync.profile().isAdmin),false);
   assert.equal(await guest.evaluate(()=>TripSync.status().count),0);
   await sheet(guest).getByLabel('设备名称').fill('旅伴的手机');await click(guest,'加入旅行');assert.match(await status(guest),/只读/);await close(guest);
   const visitor=await guest.evaluate(()=>portfolio().find(t=>t.kind==='custom').id);
   await guest.evaluate(id=>{
     const raw=tripSync.snapshot(id),t=JSON.parse(raw);t.title='游客本机修改';
     tripSync.apply(id,raw,JSON.stringify(t));
   },visitor);
   await sync(guest);await click(guest,'立即同步');assert.match(await status(guest),/只读/);
   assert.equal(writes.get(guest),0);
   await close(guest);
   await files(guest);
   assert.equal(await exact(guest,'恢复到本机').count(),0);
   assert.equal(await exact(guest,'绑定到账号').count(),0);
   const manage=async()=>{
     await sync(a);
     await sheet(a).locator('section').filter({hasText:'新手机上的旅行'}).getByRole('button',{name:'管理共享'}).click();
     await click(a,'管理设备');
   };
   await manage();await proof(a,'members');
   await click(a,'允许编辑');await click(a,'确认更改');await close(a);
   await close(guest);
   await home(guest);await sync(guest);await click(guest,'立即同步');await close(guest);
   assert.equal(writes.get(guest),0);
   assert.ok(await guest.evaluate(()=>portfolio().some(t=>t.archived&&t.title.startsWith('游客本机修改'))));
   await guest.evaluate(id=>{
     const raw=tripSync.snapshot(id),t=JSON.parse(raw);t.title='授权后修改';
     tripSync.apply(id,raw,JSON.stringify(t));
   },visitor);
   await sync(guest);await click(guest,'立即同步');await close(guest);
   assert.equal(writes.get(guest),1);
   console.log('OK · login-gated viewer invitation, viewer-only edit stays local, member binding and editor grant');
   await home(a);await files(a);await click(a,'登录设备');
   await click(a,'远程退出');await click(a,'确认退出');
   await close(a);
   const locked=async p=>{
     await sheet(p).getByLabel('用户名',{exact:true}).waitFor();
     assert.ok(await p.evaluate(()=>!window.TripSync&&!window.PWAStore&&!window.tripSync));
   };
   await b.reload();await locked(b);
   await home(a);
   const backupId=await a.evaluate(id=>portfolio().find(t=>t.kind==='custom'&&t.id!==id).id,id);
   await go(a,'open:'+backupId);await go(a,'webShareTrip');
   assert.equal(await sheet(a).locator('input[type=password]').count(),0);
   await click(a,'确认并共享');
   assert.match(await status(a),/云端账号/);
   await close(a);
   await home(a);await files(a);await click(a,'退出登录');
   // Logout replaces the page. Measure only once the login sheet has reopened.
   await exact(a,'确认退出').click();await locked(a);await check(a);
   await go(guest,'files');await guest.context().setOffline(true);await go(guest,'webAccount');
   await click(guest,'退出登录');await exact(guest,'仅清除本机登录').click();await locked(guest);await check(guest);
   await account(a,user,'主手机');
   await account(b,user,'备用手机');
   assert.equal(await a.evaluate(()=>allTrips.size),3);
   assert.equal(await b.evaluate(()=>allTrips.size),4);
   assert.equal(await b.evaluate(()=>TripSync.profile().nickname),'追风');
   await click(a,'修改密码');
   await fill(a,'当前密码',unique());await fill(a,'新密码',updated);await fill(a,'确认密码',updated);
   await click(a,'确认修改');assert.match(await status(a),/当前密码错误/);
   await fill(a,'当前密码',password);await click(a,'确认修改');
   const secondCode=await recovery(a);
   assert.ok(secondCode!==firstCode);await checkVault(a,user);
   await click(a,'更新恢复码');await fill(a,'当前密码',updated);await click(a,'生成新恢复码');
   const thirdCode=await recovery(a);assert.ok(thirdCode!==secondCode);await close(a);
   await close(b);await b.reload();await locked(b);
   await fill(b,'用户名',user.toLowerCase());await fill(b,'密码',password);await click(b,'登录账号');
   assert.match(await status(b),/密码错误/);
   await click(b,'忘记密码');
   await fill(b,'恢复码',secondCode);await fill(b,'新密码',replacement);await fill(b,'确认密码',replacement);
   await click(b,'重置密码');assert.match(await status(b),/恢复码/);
   await fill(b,'恢复码',thirdCode.toLowerCase().replaceAll('-',' '));await click(b,'重置密码');
   const latest=await recovery(b);assert.ok(latest!==thirdCode);
   await fill(b,'密码',replacement);await click(b,'登录账号');await files(b);await checkVault(b,user);
   assert.equal(await exact(b,'恢复到本机').count(),1);
   await a.reload();await locked(a);
   console.log('OK · password change, invalidation, code rotation, recovery, retained cloud and local journeys');
   assert.deepEqual(failures,[]);
   console.log('OK · remote sign-out, local and offline sign-out preserve all local trips and remove account grants');
 }finally{
   await browser?.close();proc.kill();
 }
}
test().catch(e=>{console.error(e.name,e.message.slice(0,140),e.stack.split('\n').filter(l=>l.includes('pwa-account.cjs')).slice(-3));process.exitCode=1});
