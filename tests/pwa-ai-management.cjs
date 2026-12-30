// node pwa/build.mjs && node tests/pwa-ai-management.cjs [--chromium]
// Real account gate and AMap validation. The two upstream services are mocked.
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {spawn}=require('node:child_process'),{randomBytes}=require('node:crypto');
const {once}=require('node:events'),assert=require('node:assert/strict'),path=require('node:path');
const {invite}=require('./pwa-login.cjs');
(async()=>{
 const proc=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,PORT:0,TRIPBOOK_TEST_INVITE:invite,TRIPBOOK_ADMIN:randomBytes(32).toString('hex')}});
 let browser;
 try{
   const [line]=await once(proc.stdout,'data');
   const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
   browser=process.argv.includes('--chromium')?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
   const p=await browser.newPage({...devices['iPhone 13'],deviceScaleFactor:1,serviceWorkers:'block',viewport:{width:390,height:844}});
   p.setDefaultTimeout(8500);
   const shot=async name=>{
     if(process.env.TRIPBOOK_UI_PROOF)await p.screenshot({animations:'disabled',path:path.join(process.env.TRIPBOOK_UI_PROOF,'iphone-'+name+'.png')});
   };
   const go=a=>p.locator('[data-a="'+a+'"]').first().click();
   const sheet=p.locator('#tb-sync'),chat=p.locator('#tb-chat'),settings=p.locator('#tb-ai-settings');
   const press=(label,root=sheet)=>root.getByRole('button',{name:label,exact:true}).click();
   const fits=async()=>assert.ok(await p.evaluate(()=>Array.from(document.querySelectorAll(
     '#tb-sync .ts-sheet,#tb-sync .ts-card,#tb-sync .ts-api-controls,#tb-sync .ts-api-totals,.profile-row,#tb-ai-settings,.tc-context'))
     .every(x=>x.scrollWidth<=x.clientWidth+1)&&document.documentElement.scrollWidth<=innerWidth+1));
   const usage={day:'2026-12-30',month:'2026-12',deepseek:153,amap:642,todayDeepseek:16,todayAmap:42,
       tokens:81529,weather:121,places:244,lbs:277};
   const limits={deepseek:20,amap:200,threshold:80};
   const report={limits,usage,warnings:['DeepSeek 今日接近上限 · 16/20']};
   const me={...report,mode:'shared',mapMode:'shared',username:'海岸旅人'};
   const peer={...report,usage:{...usage,deepseek:0,todayDeepseek:0,tokens:0,weather:0,places:0,lbs:0,amap:0,todayAmap:0},mode:'personal',mapMode:'personal',username:'小满',profileId:'9001',warnings:[]};
   const third={...peer,mode:'shared',username:'山间散步',profileId:'9002'};
   const roster={configured:true,mapConfigured:true,...report,users:[me,peer,third],limits:{...limits,monthlyDeepseek:3000,weather:5000,places:5000,lbs:150000}};
   const failures=[],assigns=[],consent=[],calls=[];
   const adminMap=randomBytes(16).toString('hex'),ownMap=randomBytes(16).toString('hex'),ownAI='sk-'+randomBytes(24).toString('hex');
   const forbid=text=>[adminMap,ownAI,ownMap].some(k=>text.includes(k));
   let rev=1,quota='',revoke=false;
   const {createMapRelay}=await import('../deploy/windows-server/amap.mjs');
   const weather=u=>({status:'1',...(u.searchParams.get('extensions')==='base'?
     {lives:[{city:'南澳县',temperature:'21',weather:'多云',reporttime:'2026-12-30 10:00'}]}:
     {forecasts:[{city:'南澳县',casts:[{date:'2026-12-31',dayweather:'晴',nightweather:'多云',daytemp:'23',nighttemp:'17'}]}]})});
   const relay=createMapRelay({fetchImpl:async href=>{
     const u=new URL(href);if(u.searchParams.get('key')!==adminMap)failures.push('incorrect shared map key');
     return Response.json(weather(u));
   }});
   p.on('pageerror',e=>failures.push(e.name));
   p.on('dialog',d=>{consent.push(d.message());return d.accept()});
   await p.route('**/*',async route=>{
     const req=route.request(),u=new URL(req.url()),op=u.pathname.split('/').at(-1);
     const here=req.url().startsWith(url),personal=u.origin==='https://api.deepseek.com',map=u.origin==='https://restapi.amap.com';
     if(here&&!u.pathname.startsWith('/v1/ai/'))return route.continue();
     if(!here&&!personal&&!map){failures.push('wrong host');return route.abort()}
     const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST','access-control-allow-headers':'authorization,content-type'};
     if(req.method()==='OPTIONS')return route.fulfill({headers,status:204});
     const auth=req.headers().authorization||'';
     if(map){
       calls.push('personalMap');
       if(auth||u.searchParams.get('key')!==ownMap||me.mapMode!=='personal')failures.push('personal map credentials');
       return route.fulfill({headers,json:weather(u)});
     }
     if(personal?auth!=='Bearer '+ownAI:!/^Bearer [\w-]{43}$/.test(auth))failures.push('transport credentials');
     const body=req.postDataJSON();
     if(forbid(req.postData())||req.postData().includes(auth.slice(7)))failures.push('credential in payload');
     const revision=String(rev),json=x=>route.fulfill({headers,json:x});
     if(op==='policy')return json({...me,ready:me.mode==='shared',mapReady:me.mapMode==='shared',revision});
     if(op==='users')return json({...roster,revision});
     if(op==='assign'){
       assigns.push(body);
       if(body.revision!==revision)return route.fulfill({status:409,json:{error:'policy_changed'}});
       if(body.profileId!==peer.profileId)failures.push('wrong account');
       for(const field of ['mode','mapMode','limits'])if(Object.hasOwn(body,field))peer[field]=body[field];
       return json({...roster,revision:String(++rev)});
     }
     if(op==='amap'){
       calls.push('sharedMap');
       if(!here||me.mapMode!=='shared'||u.search||Object.hasOwn(body.params,'key'))failures.push('shared map credentials');
       if(revoke){me.mapMode='personal';return route.fulfill({status:403,json:{error:'forbidden'}})}
       const reply=await relay({account:'test',key:adminMap,body,valid:()=>true,charge:async()=>quota!=='map'});
       if(reply.status!==(quota==='map'?429:200))failures.push('map relay rejected '+reply.status);
       return route.fulfill({status:reply.status,contentType:'application/json',body:await reply.text()});
     }
     if(personal!==(me.mode==='personal')||(!personal&&op!=='chat'))failures.push('incorrect DeepSeek source');
     calls.push(personal?'personalAI':'sharedAI');
     if(quota==='ai')return route.fulfill({status:429,json:{error:'quota_exceeded'}});
     const tools=body.messages.some(m=>m.role==='tool'),ask=body.tools&&!tools;
     const delta=ask?{tool_calls:[{index:0,id:'tool1',type:'function',function:{name:'amap_weather',arguments:'{"city":"440523"}'}}]}:
       {content:'模拟预报 · 南澳县明天白天晴，夜间多云，17–23 ℃。建议带一件薄外套。'};
     const reply={choices:[{delta,finish_reason:ask?'tool_calls':'stop'}]};
     return route.fulfill({headers,contentType:'text/event-stream',body:'data: '+JSON.stringify(reply)+'\n\ndata: [DONE]\n\n'});
   });
   await p.goto(url);await press('注册');
   const password=randomBytes(12).toString('hex');
   for(const [field,value] of [['用户名',me.username],['密码',password],['确认密码',password],['注册邀请码',invite]])
     await sheet.getByLabel(field,{exact:true}).fill(value);
   await press('注册并登录');await press('我已保存，继续');
   await p.waitForFunction(()=>window.TripAI&&window.tripSync);
   me.profileId=await p.evaluate(()=>TripSync.profile().profileId);
   await go('files');await go('webaipolicy');
   const openEditor=async()=>press('管理 小满');
   await sheet.getByText('用量概览').waitFor();await fits();await shot('admin');
   await openEditor();await sheet.getByLabel('高德 来源').selectOption('shared');
   await sheet.getByLabel('高德 日限').fill('60');await sheet.getByLabel('高德 日限').blur();
   await shot('editor');await press('‹ 返回');
   await sheet.locator('.ts-api-more summary').click();
   assert.match(await sheet.innerText(),/121 \/ 5,000/);
   await p.setViewportSize({width:320,height:615});await fits();await openEditor();
   await fits();
   const mode=sheet.getByLabel('高德 来源'),limit=sheet.getByLabel('高德 日限');
   await mode.selectOption('shared');await limit.fill('1000001');await press('保存更改');
   assert.equal(assigns.length,0);await sheet.getByText(/日限请填写/).waitFor();
   await limit.fill('21');await press('保存更改');await press('取消');
   assert.equal(assigns.length,0);assert.equal(await limit.inputValue(),'21');
   await press('保存更改');await press('确认保存');
   await sheet.getByText('DeepSeek 自配　高德 共享').waitFor();
   assert.deepEqual(assigns.at(-1),{profileId:peer.profileId,revision:'1',mapMode:'shared',limits:{deepseek:20,amap:21}});
   await openEditor();await sheet.getByLabel('DeepSeek 来源').selectOption('shared');await press('保存更改');
   rev++;await press('确认保存');await sheet.getByText(/授权或额度已变化/).waitFor();assert.equal(peer.mode,'personal');
   await openEditor();await sheet.getByLabel('DeepSeek 来源').selectOption('shared');await press('保存更改');await press('确认保存');
   await sheet.getByText(/已更新「小满」/).waitFor();
   assert.deepEqual(assigns.at(-1),{profileId:peer.profileId,revision:'3',mode:'shared'});
   await press('关闭');await p.setViewportSize({width:390,height:844});await go('webChat');
   const maps=settings.getByRole('switch',{name:/高德联查/});
   const close=()=>settings.locator('[data-opt=close]').click();
   await chat.locator('.tc-live').waitFor();await fits();
   await chat.locator('.tc-maps').click();await settings.locator('.tas-live').waitFor();
   await settings.locator('[data-opt=refresh]:enabled').waitFor();await settings.locator('[data-opt=close]').blur();await shot('settings');
   assert.equal(await maps.getAttribute('aria-checked'),'true');
   assert.ok(!await settings.getByLabel('高德 Web 服务 Key').isVisible());
   await maps.click();await p.waitForFunction(()=>!TripAI.tools());await close();
   await p.reload();await go('webChat');
   await chat.locator('.tc-maps').filter({hasText:'已关闭'}).waitFor();
   await chat.locator('.tc-maps').click();await maps.click();await p.waitForFunction(()=>TripAI.tools());await close();
   await chat.getByLabel('输入问题').fill('帮我查一下南澳县明天的天气和气温。');
   await press('发送',chat);
   await chat.getByText(/南澳县 · 多云/).waitFor();await fits();await shot('chat');
   assert.ok(calls.includes('sharedMap')&&calls.includes('sharedAI'));
   assert.ok(consent.some(x=>x.includes('管理员的高德额度')));
   await press('返回',chat);
   const reset=async(d,m)=>{
     me.mode=d;me.mapMode=m;rev++;calls.length=0;
     await p.evaluate(()=>TripAI.refresh());
   };
   const talk=()=>p.evaluate(async()=>{try{return await TripAI.chat({messages:[{role:'user',content:'南澳县天气'}]})}catch(e){return e.message}});
   await reset('personal','personal');await p.evaluate(()=>TripAI.settings());
   for(const [id,key] of [['amap',ownMap],['deepseek',ownAI]]){
     await settings.locator('[data-opt='+id+'] input').fill(key);await settings.locator('[data-save='+id+']').click();
     await settings.locator('[data-reset='+id+']').waitFor();
   }
   await close();
   for(const [d,m] of [['personal','shared'],['shared','personal'],['personal','personal']]){
     await reset(d,m);const result=await talk();
     assert.ok(result.facts?.[0].includes('多云'));
     assert.deepEqual(calls,[d+'AI',m+'Map',m+'Map',d+'AI']);
   }
   await reset('shared','shared');quota='ai';assert.match(await talk(),/共享调用已达上限/);
   quota='map';assert.match((await talk()).facts.join(' '),/高德共享调用已达上限/);
   quota='';revoke=true;calls.length=0;assert.match(await talk(),/变化/);assert.ok(!calls.includes('personalMap'));
   assert.equal(forbid(await p.evaluate(()=>document.body.innerHTML+JSON.stringify(PWAStore.keys().map(k=>PWAStore.getItem(k))))),false);
   assert.deepEqual(failures,[]);
   console.log('OK dual API management, daily caps, warnings, sticky pause, four routing modes, Windows AMap validator, revoke, quotas, 320px');
 }finally{proc.kill();await browser?.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
