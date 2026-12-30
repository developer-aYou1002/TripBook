// node pwa/build.mjs && node tests/pwa-ai-planner.cjs [--chromium]
// Ephemeral accounts and a loopback server. No external request can leave the browser.
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {spawn}=require('node:child_process'),{randomBytes}=require('node:crypto');
const {once}=require('node:events'),assert=require('node:assert/strict'),path=require('node:path');
const trip={title:'汕头与南澳岛',plans:[
  ['海岛慢游','住青澳湾，清早去海边看日出。','南澳大桥与长山尾灯塔','青澳湾民宿',380,90],
  ['老城逛吃','住小公园，先逛骑楼，次日上岛。','小公园开埠区','西堤路酒店',260,120]
].map(([title,summary,first,room,estimate,duration])=>({title,summary,days:[
  {start:'07:54',items:[{fixed:0},{title:first,duration:90,estimate:30,note:'同行人的备注'},
    {title:room,category:'room',estimate,duration:40}]},
  {start:'12:00',items:[{title:'青澳湾沙滩',duration,estimate:20},
    {title:'返回汕头站',category:'bus',duration:165,estimate:40}]}
]}))};
const change=(itemId,duration)=>({reason:'调整游玩时间，保留返程预留。',changes:[{op:'update',itemId,fields:{duration}}]});
(async()=>{
 const invite=randomBytes(10).toString('hex').toUpperCase();
 const proc=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,PORT:0,TRIPBOOK_TEST_INVITE:invite,TRIPBOOK_ADMIN:randomBytes(32).toString('hex')}});
 const personal=randomBytes(16).toString('hex');
 let browser,p,mode='personal',reply=trip,hold,directCount=0;
 const calls=[],errors=[],modes=[];
 try{
   const [line]=await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('Preview failed')})]);
   const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
   browser=process.argv.includes('--chromium')?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
   p=await browser.newPage({...devices['iPhone 13'],serviceWorkers:'block',deviceScaleFactor:1,viewport:{width:390,height:844},locale:'zh-CN'});
   p.setDefaultTimeout(8500);
   p.on('pageerror',e=>errors.push(e.name+': '+e.message.slice(0,100)));
   p.on('dialog',d=>d.accept());
   await p.route('**/*',async route=>{
     const req=route.request(),target=req.url();
     const direct=target==='https://api.deepseek.com/chat/completions';
     const headers=direct?{'Access-Control-Allow-Origin':new URL(url).origin,'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'POST'}:{};
     if(direct){
       if(req.method()==='OPTIONS')return route.fulfill({headers,status:204});
       if(mode!=='personal'||req.headers().authorization!=='Bearer '+personal)errors.push('wrong personal credentials');
       directCount++;
     }else{
       if(!target.startsWith(url)){errors.push('unexpected network destination');return route.abort()}
       if(JSON.stringify(req.headers()).includes(personal)||req.postData()?.includes(personal))errors.push('personal key left the device for the TripBook server');
       if(!target.startsWith(url+'v1/ai/'))return route.continue();
       if(req.method()!=='POST'||!/^Bearer [\w-]{43}$/.test(req.headers().authorization||''))errors.push('missing account session');
     }
     if(target.endsWith('/policy'))return route.fulfill({json:{mode,ready:mode==='shared',revision:'v1'}});
     if(!direct&&(mode!=='shared'||!target.endsWith('/chat'))){errors.push('unexpected AI endpoint');return route.abort()}
     const body=req.postDataJSON(),input=JSON.parse(body.messages.at(-1).content);
     if(body.tools?.[0]?.type==='deepseek_web_search'){
       assert.equal(body.model,'deepseek-flash');
       assert.equal(body.thinking.type,'disabled');
       assert.deepEqual(Object.keys(input).sort(),['date','dayCount','destination','origin']);
       const source={type:'url',title:'景区游览提醒',url:'https://visit.example.org/notices'};
       const message={content:'留意节日客流及现场通告。',server_tool_calls:[{calls:[
         {type:'deepseek_web_search',status:'completed',sources:[source]}]}]};
       return require('./pwa-ai-relay.cjs')(route,Response.json({choices:[{finish_reason:'stop',message}]}));
     }
     if(body.messages.length===3){
       assert.equal(body.model,'deepseek-v4-pro');
       assert.equal(JSON.parse(body.messages[1].content).web_reference,'留意节日客流及现场通告。');
     }
     if(body.stream!==false||body.response_format?.type!=='json_object'||![2,3].includes(body.messages.length))errors.push('invalid planner request');
     calls.push(input);modes.push([body.thinking.type,body.max_tokens]);
     const content=JSON.stringify(typeof reply==='function'?reply(input):reply);
     if(hold)await hold;
     const response={choices:[{finish_reason:'stop',message:{content}}],usage:{total_tokens:2016}};
     if(!direct)return require('./pwa-ai-relay.cjs')(route,Response.json(response));
     return route.fulfill({headers,json:response});
   });
   const at=s=>p.locator(s).first(),act=k=>at('[data-a="'+k+'"]'),go=k=>act(k).click();
   const sheet=p.locator('#tb-sync'),press=name=>sheet.getByRole('button',{name,exact:true}).click();
   const submit=()=>at('#aiForm [type=submit]').click();
   const chip=name=>at('.tb-ai-modes button[data-ai-mode="'+name+'"]');
   const quick=async(name,on)=>{
     const b=chip(name);
     assert.equal(await b.getAttribute('aria-pressed'),String(!on));
     await b.click();
     await p.locator('.tb-ai-modes [data-ai-mode="'+name+'"][aria-pressed="'+on+'"]').waitFor();
     assert.equal(await p.evaluate(k=>k==='web'?TripAI.webSearch():TripAI.thinking(),name),on);
   };
   const snapshot=()=>p.evaluate(()=>JSON.stringify(current));
   const check=async name=>{
     const overflow=await p.evaluate(()=>Array.from(document.querySelectorAll('html,.dsRoot,.aiBox,.dsPlan,#na-planner[open],#na-planner[open] .na-content'))
       .filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className||n.tagName));
     assert.deepEqual(overflow,[],name);
     if(process.env.TRIPBOOK_UI_PROOF)await p.screenshot({animations:'disabled',path:path.join(process.env.TRIPBOOK_UI_PROOF,'iphone-'+name+'.png')});
   };
   await p.goto(url);
   const password=randomBytes(12).toString('hex');
   await press('注册');
   for(const [name,value] of [['用户名','海边散步'],['密码',password],['确认密码',password],['注册邀请码',invite]])
     await sheet.getByLabel(name,{exact:true}).fill(value);
   await press('注册并登录');await press('我已保存，继续');
   await go('ai');await go('aiExample');
   assert.equal(await p.evaluate(()=>typeof window.Native),'undefined');
   const preferences=at('#aiForm textarea');
   await preferences.fill('住一晚，保留返程高铁');
   mode='shared';await p.evaluate(()=>TripAI.refresh());
   assert.equal(await preferences.inputValue(),'住一晚，保留返程高铁');
   assert.ok(await preferences.evaluate(n=>n===document.activeElement));
   await preferences.blur();await p.evaluate(()=>scrollTo(0,0));
   if(process.env.TRIPBOOK_UI_PROOF)await at('#toast').waitFor({state:'hidden'});
   await check('plan');
   await p.setViewportSize({width:320,height:640});await check('plan-small');
   await quick('thinking',true);
   assert.equal(await preferences.inputValue(),'住一晚，保留返程高铁');
   await check('plan-modes-small');
   await go('aiFixed:0');
   const fixed=at('#fields [name=what]');
   await fixed.fill('深圳北至汕头站');
   mode='personal';await p.evaluate(()=>TripAI.refresh());
   assert.equal(await fixed.inputValue(),'深圳北至汕头站');
   await at('#fields [type=submit]').click();
   await submit();await at('.dsDetail').waitFor();
   assert.equal(await act('aiSend').count(),0);
   await go('aiSetup');
   await at('#tb-ai-settings [data-model="deepseek-v4-pro"]').click();
   await at('#tb-ai-settings [data-opt=close]').click();
   await p.locator('.dsTeam').filter({hasText:'V4 Pro'}).waitFor();
   mode='shared';await p.evaluate(()=>TripAI.refresh());await act('aiSend').waitFor();
   assert.equal(calls.length,0);
   await at('.dsDetail summary').click();await quick('thinking',false);
   assert.ok(await at('.dsDetail').evaluate(el=>el.open));
   await at('.dsDetail summary').click();
   let release;hold=new Promise(resolve=>{release=resolve});
   await Promise.all([p.waitForRequest(r=>r.url().endsWith('/v1/ai/chat')),go('aiSend')]);
   await go('aiCancel');release();hold=null;
   assert.equal(await p.evaluate(()=>allTrips.size),1);
   const toggleWeb=async on=>{
     await go('aiSetup');
     await at('#tb-ai-settings [data-opt=web]').click();
     await p.waitForFunction(value=>TripAI.webSearch()===value,on);
     await at('#tb-ai-settings [data-opt=close]').click();
   };
   assert.equal(modes.at(-1)[0],'disabled');
   await quick('thinking',true);await quick('web',true);
   await p.setViewportSize({width:390,height:844});
   await go('aiBack');await submit();
   await act('aiSend').evaluate(el=>el.scrollIntoView({block:'center'}));
   assert.equal(await chip('thinking').getAttribute('aria-pressed'),'true');
   await check('plan-quick');
   await p.setViewportSize({width:320,height:640});
   await p.locator('.dsBilling').filter({hasText:'联网搜索'}).waitFor();
   await go('aiSend');await act('aiSave:all').waitFor();
   assert.deepEqual(modes.at(-1),['enabled',modes.at(-2)[1]+4096]);
   const reference=at('.ds-web-sources a');
   assert.equal(await reference.getAttribute('href'),'https://visit.example.org/notices');
   assert.equal(await reference.getAttribute('rel'),'noreferrer noopener');
   assert.equal(calls.at(-1).target,'17:30');
   assert.equal(calls.at(-1).fixed[0].title,'深圳北至汕头站');
   assert.equal(await p.evaluate(()=>allTrips.size),1);
   await check('plan-compare-small');
   await p.setViewportSize({width:390,height:844});await check('plan-compare');
   await reference.evaluate(el=>el.scrollIntoView({block:'center'}));await check('web-reference');
   await toggleWeb(false);
   assert.ok(await reference.isVisible(),'a completed plan retains its sources when settings change');
   await at('[name=syncMode]').selectOption('local');await go('aiView:1');
   assert.equal(await at('[name=syncMode]').inputValue(),'local');
   await go('aiSave:all');await act('aiRevise').waitFor();
   const original=await snapshot(),t=JSON.parse(original);
   assert.ok(!original.includes('visit.example.org'));
   assert.equal(t.plans.length,2);assert.equal(t.active,1);
   assert.ok(t.plans.every(v=>v.days[0].items[0].lock==='07:54'&&v.departure==='19:00'&&v.buffer===90));
   assert.equal(await p.evaluate(()=>!!TripSync.status(current.id).waiting||!!TripSync.status(current.id).count),false);

   await go('aiRevise');await at('[name=revDay]').selectOption('0');
   assert.ok(await at('[name=chosen]').isDisabled());
   await go('aiSay:0');
   const words=await at('#aiWords').inputValue();
   await quick('thinking',false);
   assert.equal(await at('#aiWords').inputValue(),words);
   await check('plan-edit');
   await go('aiReviewEdit');reply=change('s0',1);await go('aiSend');
   await p.getByText(/没有授权调整/).first().waitFor();
   assert.doesNotMatch(JSON.stringify(calls.at(-1)),/深圳北至汕头站|同行人的备注/);
   assert.equal(await snapshot(),original);
   reply=change('s1',75);await go('aiSend');await act('aiApply').waitFor();
   assert.equal(await snapshot(),original);await check('plan-change');
   await go('aiApply');
   assert.equal(await p.evaluate(()=>day().items[1].duration),75);
   await go('undo');assert.deepEqual(JSON.parse(await snapshot()).plans,t.plans);
   await go('day:1');await go('aiRevise');await go('aiSay:1');await go('aiReviewEdit');
   reply=change('s0',210);await go('aiSend');await act('aiApply').waitFor();
   assert.ok(await act('aiApply').isDisabled(),'return buffer must be protected');
   await go('aiLeave');await go('overview');await go('home');

   reply=trip;mode='personal';await go('ai');await go('aiExample');await submit();
   await go('aiSetup');
   await at('#tb-ai-settings [data-opt=deepseek] input').fill(personal);
   await at('#tb-ai-settings [data-save=deepseek]').click();
   await at('#tb-ai-settings [data-reset=deepseek]').waitFor();
   await at('#tb-ai-settings [data-opt=close]').click();
   await quick('thinking',true);await go('aiSend');
   await go('aiView:1');assert.equal(modes.at(-1)[0],'enabled');await go('aiSave:one');await act('aiRevise').waitFor();
   assert.equal(await p.evaluate(()=>current.plans.length===1&&plan().title==='老城逛吃'),true);
   assert.ok(await p.evaluate(()=>TripSync.status(current.id).waiting||TripSync.status(current.id).count));
   assert.equal(directCount,1);
   assert.ok(await p.evaluate(secret=>PWAStore.keys().every(k=>!PWAStore.getItem(k)?.includes(secret)),personal));
   mode='shared';
   await go('home');await go('open:nanao');await at('#na-edit').waitFor();
   await at('#na-compare').click();await check('island-compare');await at('#na-planner .na-header button').click();
   reply=input=>{
     const s=input.selected.find(x=>x.minutes>x.min);
     return {changes:[{id:s.id,minutes:Math.max(s.min,s.minutes-10)}],reason:'适当缩短停留时间。'};
   };
   for(const key of ['A','B']){
     if(key==='B')await p.setViewportSize({width:320,height:640});
     await at('[data-select-plan="'+key+'"]').click();
     await at('#na-edit').click();
     const before=await p.evaluate(()=>JSON.stringify(model));
     const planner=p.locator('#na-planner');
     await planner.getByText('早点结束').click();
     await planner.getByText('生成建议').waitFor();
     await quick('thinking',key==='B');
     await chip('thinking').evaluate(el=>el.scrollIntoView({block:'center'}));
     await check('island-edit-'+key);
     await planner.getByRole('button',{name:'AI 设置'}).click();
     await at('#tb-ai-settings [data-opt=close]').click();
     assert.match(await planner.locator('textarea').inputValue(),/20 分钟/);
     await planner.getByText('生成建议').click();await planner.getByText('确认应用').waitFor();
     assert.deepEqual(modes.at(-1),key==='A'?['disabled',1200]:['enabled',5296]);
     assert.equal(await p.evaluate(()=>JSON.stringify(model)),before);
     await planner.getByText('确认应用').click();
     assert.notEqual(await p.evaluate(()=>JSON.stringify(model)),before);
     await at('.dock a[href="#top"]').click();
   }
   assert.equal(directCount,1);
   assert.deepEqual(errors,[]);
   console.log('OK PWA planner: drafts, admin and personal keys, cancellation, compare, local/cloud, locked edits, return buffer, undo and both island itineraries');
 }catch(e){
   if(errors.length)console.error(errors);
   throw e;
 }finally{proc.kill();await browser?.close()}
})().catch(e=>{console.error(e.message.slice(0,420),e.stack.split('\n').filter(s=>s.includes('pwa-ai-planner')).join(' '));process.exitCode=1});
