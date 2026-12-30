// node pwa/build.mjs && node tests/pwa-ai-policy.cjs [--chromium]
// Ephemeral local accounts. Only the three authorization endpoints are mocked.
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {spawn}=require('node:child_process'),{randomBytes}=require('node:crypto');
const {once}=require('node:events'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
 const ticket=randomBytes(10).toString('hex').toUpperCase();
 const proc=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,PORT:0,TRIPBOOK_TEST_INVITE:ticket,TRIPBOOK_ADMIN:randomBytes(32).toString('hex')}});
 const errors=[],issued=[],users=[];
 let browser,configured=true,version=1,issue=0,afterRead,report;
 try{
   const [line]=await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('Preview failed')})]);
   const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
   browser=process.argv.includes('--chromium')?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
   const go=(p,key)=>p.locator('[data-a="'+key+'"]').first().click();
   const sheet=p=>p.locator('#tb-sync');
   const press=(p,name)=>sheet(p).getByRole('button',{name,exact:true}).click();
   const wait=(p,s)=>sheet(p).locator('.ts-ai-state').filter({hasText:s}).waitFor();
   const fits=async p=>{
     assert.ok(await p.evaluate(()=>Array.from(document.querySelectorAll('#tb-sync .ts-sheet,#tb-sync .ts-main,#tb-sync .ts-card,#tb-sync .ts-ai-members,.profile-row'))
       .every(n=>n.scrollWidth<=n.clientWidth+1)&&document.documentElement.scrollWidth<=innerWidth+1));
   };
   const proof=async(p,name)=>{
     if(process.env.TRIPBOOK_UI_PROOF)await p.screenshot({animations:'disabled',path:path.join(process.env.TRIPBOOK_UI_PROOF,name+'.png')});
   };
   const device=async (username,invite)=>{
     // Route interception on WebKit requires a worker-free page.
     const p=await browser.newPage({...devices['iPhone 13'],serviceWorkers:'block',deviceScaleFactor:1,viewport:{width:390,height:844}});
     p.setDefaultTimeout(9000);p.on('pageerror',e=>errors.push(e.name));
     p.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))errors.push('foreign network')});
     await p.addInitScript(()=>{
       const interval=window.setInterval;
       window.setInterval=(fn,ms,...rest)=>{
         if(ms===30000)window.triggerPolicyTimer=fn;
         return interval(fn,ms,...rest);
       };
     });
     const me={username,nickname:username,mode:'personal'};
     await p.route('**/v1/ai/**',async route=>{
       const req=route.request(),action=req.url().split('/').at(-1),body=req.postDataJSON();
       issued.push([username,action]);
       if(req.method()!=='POST'||!/^Bearer [\w-]{43}$/.test(req.headers().authorization||''))errors.push('no session');
       if(action!=='assign'&&JSON.stringify(body)!=='{}')errors.push('unexpected payload');
       const fail=status=>route.fulfill({status,json:{error:'untrusted_private_value'}});
       if(issue)return fail(issue);
       if(action==='policy'){
         const data={mode:me.mode,ready:configured&&me.mode==='shared',revision:String(version),...report};
         const hold=afterRead;afterRead=undefined;
         if(hold)await hold();
         return route.fulfill({json:data});
       }
       if(me!==users[0]){errors.push('ordinary user attempted to read member directory');return fail(403)}
       if(action==='assign'){
         if(Object.keys(body).sort().join(',')!=='mode,profileId,revision')errors.push('incorrect fields');
         if(body.revision!==String(version))return fail(409);
         users.find(x=>x.profileId===body.profileId).mode=body.mode;version++;
       }else if(action!=='users')return fail(404);
       return route.fulfill({json:{configured,revision:String(version),users}});
     });
     await p.goto(url);
     const pass=randomBytes(12).toString('hex');
     await press(p,'注册');
     for(const [field,value] of [['用户名',username],['密码',pass],['确认密码',pass],['注册邀请码',invite]])
       await sheet(p).getByLabel(field,{exact:true}).fill(value);
     await press(p,'注册并登录');await press(p,'我已保存，继续');
     await p.waitForFunction(()=>window.TripSync&&window.PWAStore);
     me.profileId=await p.evaluate(()=>TripSync.profile().profileId);
     users.push(me);
     assert.ok(!issued.some(([name])=>name===username),'home must not wait for policy');
     await go(p,'files');
     await p.locator('#web-ai-state').filter({hasText:'自行配置'}).waitFor();
     return p;
   };
   const a=await device('沿海散步',ticket);
   await go(a,'webcodes');await press(a,'生成注册邀请码');
   const registration=await sheet(a).locator('.ts-ticket code').innerText();
   await press(a,'关闭');
   const b=await device('旅人小雨',registration);
   assert.equal(await b.evaluate(()=>TripSync.profile().isAdmin),false);
   const before=await b.evaluate(()=>PWAStore.keys().map(k=>[k,PWAStore.getItem(k)]));
   users.push({profileId:'10027',nickname:'海风',username:'沿岸漫游',mode:'shared'});
   await go(a,'webaipolicy');await wait(a,'自行配置');
   await fits(a);await proof(a,'iphone-ai-members');
   const row=sheet(a).locator('.ts-ai-members .ts-strip').filter({hasText:users[1].username});
   const assign=()=>row.getByRole('button').click();
   await assign();await press(a,'取消');
   assert.ok(issued.every(([,action])=>action!=='assign'));
   await assign();version++;
   await press(a,'确认授权');
   await sheet(a).locator('.ts-status').filter({hasText:'设置已有变化'}).waitFor();
   assert.equal(users[1].mode,'personal');
   await assign();await press(a,'确认授权');
   await row.getByText('撤销').waitFor();
   assert.equal(users[1].mode,'shared');
   await b.evaluate(()=>window.triggerPolicyTimer());
   await b.locator('#web-ai-state').filter({hasText:'管理员提供'}).waitFor();
   await go(b,'webaipolicy');await wait(b,'管理员提供');
   assert.equal(await sheet(b).locator('.ts-ai-members').count(),0);
   await fits(b);await proof(b,'iphone-ai-policy');
   await a.setViewportSize({width:320,height:568});
   users.push({profileId:'10070',username:'stepping_over_a_long_id',nickname:'<script>无效</script>',mode:'personal'});
   for(let i=0;i<20;i++)users.push({username:'测试用户'+i,profileId:String(11000+i),mode:'personal'});
   configured=false;version++;await press(a,'刷新');
   await sheet(a).getByText('请先在 Windows 管理页设置管理员密钥。').waitFor();
   assert.ok(await sheet(a).getByText('<script>无效</script>').isVisible());
   assert.equal(await sheet(a).locator('script').count(),0);
   assert.equal(await sheet(a).locator('.ts-ai-members .ts-strip').count(),20);
   await press(a,'显示更多账号');
   assert.equal(await sheet(a).locator('.ts-ai-members .ts-strip').count(),users.length);
   await a.evaluate(()=>window.triggerPolicyTimer());
   assert.equal(await sheet(a).locator('.ts-ai-members .ts-strip').count(),users.length);
   assert.ok(await sheet(a).getByRole('button',{name:'授权'}).first().isDisabled());
   await fits(a);await press(b,'刷新');await wait(b,'共享未就绪');
   await assign();await press(a,'确认撤销');
   await row.getByText('授权',{exact:true}).waitFor();assert.equal(users[1].mode,'personal');
   await b.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await wait(b,'自行配置');
   await b.context().setOffline(true);await wait(b,'离线待核对');
   await b.context().setOffline(false);await wait(b,'自行配置');
   issue=404;await press(b,'刷新');await wait(b,'服务待升级');
   assert.doesNotMatch(await sheet(b).innerText(),/untrusted_private_value/);
   issue=503;await press(b,'刷新');await wait(b,'暂未确认');
   issue=0;
   let release,seen;
   const pending=new Promise(r=>release=r),started=new Promise(r=>seen=r);
   afterRead=()=>{seen();return pending};
   await press(b,'刷新');await started;
   configured=true;users[1].mode='shared';version++;
   await b.evaluate(()=>window.dispatchEvent(new Event('online')));await wait(b,'管理员提供');
   release();await b.waitForTimeout(180);
   assert.equal(await sheet(b).locator('.ts-ai-state').innerText(),'管理员提供','old response cannot roll back access');
   // A new server can return a personal report without a directory lookup.
   report={mapMode:'personal',mapReady:false,limits:{deepseek:20,amap:100,threshold:80},
     usage:{day:'2026-12-30',month:'2026-12',todayDeepseek:17,todayAmap:0,deepseek:31,amap:0,weather:0,places:0,lbs:0,tokens:792},
     warnings:['DeepSeek 今日接近上限 · 17/20']};
   await press(b,'刷新');await wait(b,'我的用量');
   assert.match(await sheet(b).innerText(),/17 \/ 20/);
   assert.equal(await sheet(b).locator('.ts-ai-members').count(),0);
   await sheet(b).locator('.ts-api-more summary').click();
   await b.evaluate(()=>window.triggerPolicyTimer());await fits(b);
   assert.ok(await sheet(b).locator('.ts-api-more[open]').isVisible());
   await press(b,'关闭');await go(b,'home');
   const n=issued.length;
   await b.evaluate(()=>window.triggerPolicyTimer());
   assert.equal(issued.length,n,'no polling outside account UI');
   assert.deepEqual(await b.evaluate(()=>PWAStore.keys().map(k=>[k,PWAStore.getItem(k)])),before);
   assert.deepEqual(errors,[]);
   console.log('OK AI policy: admin grant, revision conflict, revoke, member refresh, offline, stale reply, old server, 320px layout and local data');
 }finally{proc.kill();await browser?.close()}
})().catch(e=>{console.error(e.message.slice(0,360),e.stack.split('\n').filter(t=>t.includes('pwa-ai-policy')).join(' '));process.exitCode=1});
