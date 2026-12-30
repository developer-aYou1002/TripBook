// Run node pwa/build.mjs first. Synthetic credentials and intercepted API requests only.
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {spawn}=require('node:child_process'),{randomBytes}=require('node:crypto');
const {once}=require('node:events'),assert=require('node:assert/strict'),path=require('node:path');
const {invite}=require('./pwa-login.cjs');
(async()=>{
 const pwd=randomBytes(18).toString('hex'),key='sk-'+randomBytes(19).toString('hex'),map=randomBytes(16).toString('hex');
 const proc=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,PORT:0,TRIPBOOK_TEST_INVITE:invite,TRIPBOOK_ADMIN:randomBytes(32).toString('hex')}});
 let browser;
 try{
   const [line]=await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('Preview failed')})]);
   const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
   const names=['海岛散步','晴天小路'];
   for(const username of names){
     const res=await fetch(url+'v1/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},
       body:JSON.stringify({username,password:pwd,inviteCode:invite,device:'预览机'})});
     assert.equal(res.status,200);
   }
   browser=process.argv.includes('--chromium')?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
   const p=await browser.newPage({...devices['iPhone 13'],serviceWorkers:'block',deviceScaleFactor:1,viewport:{width:390,height:844}});
   p.setDefaultTimeout(8000);
   const shot=async name=>{if(process.env.TRIPBOOK_UI_PROOF)await p.screenshot({animations:'disabled',path:path.join(process.env.TRIPBOOK_UI_PROOF,name+'.png')})};
   const hits=[],problems=[];
   let mode='personal',allow=true,authCheck=true,fault=0,round=0;
   p.on('pageerror',e=>problems.push(e.name));
   p.on('dialog',d=>allow?d.accept():d.dismiss());
   p.on('request',r=>{
     if(r.url().startsWith(url)&&JSON.stringify([r.url(),r.headers(),r.postData()]).includes(key))problems.push('personal key reached host');
   });
   await p.route('**/*',async route=>{
     const req=route.request(),endpoint=new URL(req.url());
     if(req.url().startsWith(url)&&!endpoint.pathname.startsWith('/v1/ai/'))return route.continue();
     const direct=endpoint.origin==='https://api.deepseek.com',isMap=endpoint.origin==='https://restapi.amap.com';
     const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST','access-control-allow-headers':'authorization,content-type'};
     if(!direct&&!isMap&&!req.url().startsWith(url)){problems.push('unexpected endpoint');return route.abort()}
     if(req.method()==='OPTIONS')return route.fulfill({headers});
     if(isMap){
       if(endpoint.searchParams.get('key')!==map||req.headers().authorization)problems.push('map credential');
       return route.fulfill({headers,json:{status:'0',info:'test'}});
     }
     const auth=req.headers().authorization;
     if(direct?auth!=='Bearer '+key:!/^Bearer [\w-]{43}$/.test(auth||''))problems.push('wrong credential');
     if(endpoint.pathname.endsWith('/policy')&&authCheck===null)return route.abort();
     if(endpoint.pathname.endsWith('/policy'))return route.fulfill({status:authCheck?200:503,json:{mode,ready:mode==='shared',revision:'7'}});
     hits.push(endpoint.pathname);
     if(endpoint.pathname.endsWith('/models')){
       if(req.method()!==(direct?'GET':'POST'))problems.push('incorrect method');
       return route.fulfill({headers,json:{data:[{id:'deepseek-v4-pro'}]}});
     }
     if(fault===403)return route.fulfill({status:403,headers,json:{error:'hidden_internal_error'}});
     const body=req.postDataJSON();
     if(body.model!=='deepseek-v4-pro'||JSON.stringify(body).includes(key)||JSON.stringify(body).includes(map))problems.push('invalid body');
     if(!body.stream)return route.fulfill({headers,json:{choices:[{message:{content:'{}'},finish_reason:'stop'}],usage:{total_tokens:97}}});
     const chunk=(delta,finish_reason=null)=>'data: '+JSON.stringify({choices:[{delta,finish_reason}]})+'\r\n\r\n';
     const useTools=body.tools&&round++===0;
     const data=useTools?
       chunk({tool_calls:[{index:0,id:'tk1',type:'function',function:{name:'amap_weather',arguments:'{"city":'}}]})+
       chunk({tool_calls:[{index:0,function:{arguments:'"汕头"}'}}]},'tool_calls'):
       chunk({content:'你好'})+chunk({content:'，南澳'},'stop');
     return route.fulfill({headers,contentType:'text/event-stream',body:': Keep alive\n\n'+data+(fault===1?'':'data: [DONE]\n\n')});
   });
   const go=a=>p.locator('[data-a="'+a+'"]').first().click(),sheet=p.locator('#tb-sync');
   const login=async name=>{
     await sheet.getByLabel('用户名',{exact:true}).fill(name);await sheet.getByLabel('密码',{exact:true}).fill(pwd);
     await sheet.getByRole('button',{name:'登录账号'}).click();
     await p.waitForFunction(()=>!!window.TripAI);
   };
   const setup=p.locator('#tb-ai-settings'),status=setup.locator('[role=status]');
   const waitMsg=async s=>status.filter({hasText:s}).waitFor();
   const save=async (type,value)=>{
     await setup.locator('[data-opt="'+type+'"] input').fill(value);await setup.locator('[data-save="'+type+'"]').click();
   };
   const logout=async()=>{
     await go('files');await go('webswitch');
     await sheet.getByRole('button',{name:'退出并切换'}).click();
     await sheet.getByLabel('用户名',{exact:true}).waitFor();
     assert.ok(await p.evaluate(()=>!window.TripAI&&!window.PWAStore));
   };
   const talk=()=>p.evaluate(async()=>{
     try{return (await TripAI.chat({messages:[{role:'user',content:'汕头天气'}]})).content}catch(e){return e.message}
   });
   await p.goto(url);await login(names[0]);await shot('home');
   await go('files');await go('webAiSetup');
   await setup.getByText('自行配置',{exact:true}).waitFor();await shot('key-form');
   await setup.locator('[data-model="deepseek-v4-pro"]').click();
   await save('deepseek',key);await waitMsg('已加密');
   await save('amap',key);await waitMsg('请使用高德');
   await save('amap',map);await waitMsg('已加密');
   await setup.locator('[data-opt=probe]').click();await waitMsg('已连接');
   assert.deepEqual(hits,['/models']);
   await setup.locator('[data-opt=close]').click();await p.reload();
   await p.waitForFunction(()=>window.TripAI?.personal()&&TripAI.tools());
   const stored=await p.evaluate(async()=>{
     const db=await new Promise(ok=>{const r=indexedDB.open('tripbook-creator-v1');r.onsuccess=()=>ok(r.result)});
     const all=await new Promise(ok=>{const r=db.transaction('private').objectStore('private').getAll();r.onsuccess=()=>ok(r.result)});
     db.close();
     return {encrypted:all.some(r=>r.box&&r.key&&!r.key.extractable),data:JSON.stringify([all,localStorage,sessionStorage,PWAStore.keys().map(k=>PWAStore.getItem(k)),document.documentElement.outerHTML])};
   });
   assert.ok(stored.encrypted&&!stored.data.includes(key)&&!stored.data.includes(map));
   allow=false;assert.match(await talk(),/取消/);assert.equal(hits.length,1);
   allow=true;assert.equal(await talk(),'你好，南澳');assert.equal(round,2);
   assert.deepEqual(hits.slice(-2),['/chat/completions','/chat/completions']);
   assert.equal(await p.evaluate(async()=>(await TripAI.request({system:'输出 json',user:'测试',maxTokens:100})).totalTokens),97);
   authCheck=null;allow=false;
   assert.match(await talk(),/已取消/);allow=true;
   assert.equal(await talk(),'你好，南澳');
   allow=false;assert.match(await talk(),/已取消/);authCheck=true;allow=true;
   fault=1;assert.match(await talk(),/不完整/);fault=0;
   mode='shared';const n=hits.length;
   assert.match(await talk(),/已变化/);assert.equal(hits.length,n);
   await go('files');await go('webAiSetup');await setup.getByText('管理员提供',{exact:true}).waitFor();
   await setup.locator('[data-opt=probe]').click();await waitMsg('已连接');await shot('key-shared');
   await p.setViewportSize({width:320,height:620});
   assert.ok(await setup.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   await setup.locator('[data-opt=close]').click();
   assert.equal(await talk(),'你好，南澳');assert.deepEqual(hits.slice(-2),['/v1/ai/models','/v1/ai/chat']);
   fault=403;assert.match(await talk(),/已变化/);fault=0;
   const after=hits.length;
   authCheck=false;assert.match(await talk(),/变化|确认/);assert.equal(hits.length,after);
   authCheck=null;assert.match(await talk(),/确认/);assert.equal(hits.length,after);
   authCheck=true;mode='personal';await logout();await login(names[1]);
   assert.ok(await p.evaluate(()=>!TripAI.personal()&&!TripAI.tools()&&TripAI.model()==='deepseek-flash'));
   await logout();await login(names[0]);
   assert.ok(await p.evaluate(()=>TripAI.personal()&&TripAI.tools()&&TripAI.model()==='deepseek-v4-pro'));
   await go('files');await go('webAiSetup');await setup.getByText('自行配置',{exact:true}).waitFor();
   await setup.locator('[data-reset=deepseek]').click();await waitMsg('已从本机移除');
   await p.reload();await p.waitForFunction(()=>window.TripAI?.tools());
   assert.equal(await p.evaluate(()=>TripAI.personal()),false);
   assert.deepEqual(problems,[]);
   console.log('OK direct vs relay, tool round-trip, consent, truncation, revoke, offline policy, encrypted isolation, deletion');
 }finally{await browser?.close();proc.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
