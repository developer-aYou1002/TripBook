// node pwa/build.mjs && node tests/pwa-ai-modes.cjs [--chromium]
// Exercise the shipped UI and Windows relay with synthetic responses only.
const {signup,invite}=require('./pwa-login.cjs');
const {spawn}=require('node:child_process'),{randomBytes}=require('node:crypto');
const {once}=require('node:events'),assert=require('node:assert/strict'),path=require('node:path');
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const relay=require('./pwa-ai-relay.cjs');
(async()=>{
 const server=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,PORT:'0',TRIPBOOK_ADMIN:randomBytes(32).toString('hex'),TRIPBOOK_TEST_INVITE:invite}});
 let browser,release;
 try{
   const [line]=await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Preview failed')})]);
   const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
   browser=process.argv.includes('--chromium')?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
   const p=await browser.newPage({...devices['iPhone 13'],serviceWorkers:'block',deviceScaleFactor:1,viewport:{width:390,height:844}});
   p.setDefaultTimeout(9000);
   const failures=[],sent=[],consents=[],key='sk-'+randomBytes(24).toString('hex'),map=randomBytes(16).toString('hex');
   const opaque='ephemeral-'+randomBytes(8).toString('hex');
   let mode='shared',pause=false;
   p.on('pageerror',e=>failures.push(e.name));
   p.on('dialog',d=>{consents.push(d.message());return d.accept()});
   const capture=async name=>{
     if(process.env.TRIPBOOK_UI_PROOF)await p.screenshot({animations:'disabled',path:path.join(process.env.TRIPBOOK_UI_PROOF,'iphone-modes-'+name+'.png')});
   };
   await p.route('**/*',async route=>{
     const req=route.request(),href=req.url(),direct=href==='https://api.deepseek.com/chat/completions';
     const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'POST, GET'};
     if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
     if(href.startsWith('https://restapi.amap.com/')){
       if(new URL(href).searchParams.get('key')!==map||req.headers().authorization)failures.push('map credential');
       return route.fulfill({headers,json:{status:'0',info:'test'}});
     }
     if(!direct&&!href.startsWith(url)){failures.push('external request');return route.abort()}
     if(!direct&&!href.startsWith(url+'v1/ai/'))return route.continue();
     if(href.endsWith('/policy'))return route.fulfill({json:{mode,ready:mode==='shared',revision:'v11'}});
     if(direct!==(mode==='personal')||(direct&&req.headers().authorization!=='Bearer '+key))failures.push('wrong route');
     if(req.postData()?.includes(key)||req.postData()?.includes(map))failures.push('key in body');
     const body=req.postDataJSON();sent.push(body);
     if(!body.stream){
       const json={choices:[{finish_reason:'stop',message:{content:'{}',reasoning_content:opaque}}]};
       return direct?route.fulfill({headers,json}):relay(route,Response.json(json));
     }
     const chunk=(delta,finish_reason=null)=>'data: '+JSON.stringify({choices:[{delta,finish_reason}]})+'\n\n';
     const usingTools=body.tools&&!body.messages.some(m=>m.role==='tool');
     const event=usingTools?chunk({tool_calls:[{index:0,type:'function',id:'weather-1',function:{name:'amap_weather',arguments:'{"city":"汕头"}'}}]},'tool_calls'):
       chunk({content:'建议先逛汕头老城，再去南澳岛。'},'stop');
     const text=chunk({reasoning_content:opaque.slice(0,6)})+chunk({reasoning_content:opaque.slice(6)})+event+'data: [DONE]\n\n';
     if(pause)await new Promise(ok=>release=ok);
     return direct?route.fulfill({headers,contentType:'text/event-stream',body:text}):relay(route,new Response(text,{headers:{'Content-Type':'text/event-stream'}}));
   });
   const dlg=p.locator('#tb-chat'),settings=p.locator('#tb-ai-settings');
   const go=a=>p.locator('[data-a="'+a+'"]').first().click();
   const click=name=>dlg.getByRole('button',{name,exact:true}).click();
   const input=dlg.getByLabel('输入问题');
   const chip=n=>dlg.locator('[data-ai-mode="'+n+'"]');
   const active=async (deep,web)=>{
     await dlg.locator('[data-ai-mode=thinking][aria-pressed='+deep+']:enabled').waitFor();
     await dlg.locator('[data-ai-mode=web][aria-pressed='+web+']:enabled').waitFor();
   };
   const ready=()=>dlg.locator('.tc-send[aria-label="发送"]').waitFor();
   const open=async()=>{await go('webChat');await dlg.locator('.tc-source').filter({hasText:'管理员授权'}).waitFor()};
   const closeSettings=async()=>{await settings.locator('[data-opt=close]').click();await settings.waitFor({state:'detached'})};
   const plan=()=>p.evaluate(async()=>TripAI.request({system:'返回 JSON',user:JSON.stringify({destination:'汕头'}),maxTokens:4096}));
   const checkStorage=async()=>assert.ok(await p.evaluate(mark=>!document.body.innerText.includes(mark)&&
     PWAStore.keys().every(k=>!PWAStore.getItem(k).includes(mark)),opaque));
   const fits=async()=>assert.ok(await dlg.evaluate(d=>[d,...d.querySelectorAll('.tc-footer,.tc-composer,.tc-actions,.tb-ai-modes')].every(node=>node.scrollWidth<=node.clientWidth+1)&&
     [...d.querySelectorAll('[data-ai-mode]')].every(b=>b.getBoundingClientRect().height>=44&&b.getBoundingClientRect().bottom<=innerHeight)));
   await p.goto(url);await signup(p);await open();await active(false,false);
   const draft='元旦去汕头和南澳岛，怎么安排更轻松？';
   await input.fill(draft);await input.evaluate(el=>el.setSelectionRange(2,4));
   await chip('thinking').tap();await active(true,false);await chip('web').tap();await active(true,true);
   assert.equal(await input.inputValue(),draft);
   assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd]),[2,4]);
   assert.equal(sent.length,0);await input.evaluate(el=>{el.setSelectionRange(el.value.length,el.value.length);el.blur()});
   await fits();await capture('chat');
   await p.setViewportSize({width:320,height:416});
   await p.waitForFunction(()=>document.querySelector('#tb-chat').getBoundingClientRect().bottom<=innerHeight+1);
   await fits();await capture('small');
   await p.setViewportSize({width:390,height:844});
   await click('AI 设置');
   for(const opt of ['thinking','web'])assert.equal(await settings.locator('[data-opt='+opt+']').getAttribute('aria-checked'),'true');
   await settings.locator('[data-opt=close]').blur();await capture('settings');await settings.locator('[data-opt=thinking]').click();await closeSettings();
   await active(false,true);assert.equal(await input.inputValue(),draft);
   await click('深度思考');await active(true,true);pause=true;await click('发送');
   for(let i=0;!release&&i<400;i++)await new Promise(ok=>setTimeout(ok,15));
   assert.ok(release);assert.ok(await chip('thinking').isDisabled());assert.ok(await chip('web').isDisabled());
   assert.ok(!await p.evaluate(()=>TripAI.setThinking(false)||TripAI.setWebSearch(false)));
   assert.equal(sent[0].thinking.type,'disabled');assert.equal(sent[0].tools[0].type,'deepseek_web_search');
   assert.equal(sent[1].thinking.type,'enabled');assert.ok(consents.some(s=>s.includes('深度思考')&&s.includes('联网搜索')));
   assert.ok(await dlg.locator('.tc-assistant').filter({hasText:'正在深度思考'}).isVisible());
   pause=false;release();await ready();await active(true,true);await checkStorage();
   await click('返回');await p.reload();await open();await active(true,true);
   await click('联网搜索');await active(true,false);
   const n=sent.length;const result=await plan();assert.equal(result.content,'{}');assert.ok(!JSON.stringify(result).includes(opaque));
   assert.equal(sent.length,n+1);assert.equal(sent.at(-1).thinking.type,'enabled');assert.equal(sent.at(-1).response_format.type,'json_object');
   await click('AI 设置');await settings.getByLabel('高德 Web 服务 Key').fill(map);
   await settings.locator('[data-save=amap]').click();await p.waitForFunction(()=>TripAI.tools());await closeSettings();
   const withMap=async()=>{
     const start=sent.length;
     await input.fill('周末汕头天气如何？');await click('发送');await ready();
     assert.equal(sent.length,start+2);
     const [first,second]=sent.slice(start);
     assert.ok(!JSON.stringify(first).includes(opaque));
     assert.equal(first.thinking.type,'enabled');assert.equal(second.thinking.type,'enabled');
     assert.ok(first.messages.some(m=>m.content.includes('prior_dialogue')));
     assert.equal(first.messages.some(m=>m.role==='assistant'),false);
     const continuation=second.messages.find(m=>m.tool_calls);
     assert.ok(continuation?.reasoning_content===opaque);
     assert.equal(second.messages.at(-1).role,'tool');
     await checkStorage();
   };
   await withMap();
   mode='personal';await click('AI 设置');await settings.getByText('自行配置',{exact:true}).waitFor();
   await settings.getByLabel('个人 DeepSeek API Key').fill(key);await settings.locator('[data-save=deepseek]').click();
   await p.waitForFunction(()=>TripAI.personal());await closeSettings();
   await withMap();await plan();assert.equal(sent.at(-1).thinking.type,'enabled');
   await click('深度思考');await active(false,false);
   await input.fill('后天呢？');await click('发送');await ready();
   assert.equal(sent.at(-1).thinking.type,'disabled');assert.ok(!JSON.stringify(sent.at(-1)).includes(opaque));
   await checkStorage();
   await click('深度思考');await active(true,false);await click('返回');await go('files');await go('webswitch');
   await p.locator('#tb-sync').getByRole('button',{name:'退出并切换',exact:true}).click();
   await p.locator('#tb-sync').getByLabel('用户名',{exact:true}).waitFor();await signup(p);
   assert.equal(await p.evaluate(()=>TripAI.thinking()||TripAI.webSearch()||TripAI.personal()||TripAI.tools()),false);
   assert.deepEqual(failures,[]);
   console.log('OK modes: touches, draft, busy, settings, account scope, JSON, search, personal and shared map continuations');
 }finally{release?.();await browser?.close();server.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
