// node pwa/build.mjs && node tests/pwa-ai-chat.cjs [--chromium]
// The browser runs the shipped PWA and its validator. Every AI call is local.
const {signup,invite}=require('./pwa-login.cjs');
const {spawn}=require('node:child_process'),{randomBytes}=require('node:crypto');
const {once}=require('node:events'),assert=require('node:assert/strict'),path=require('node:path');
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const server=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,PORT:'0',TRIPBOOK_ADMIN:randomBytes(32).toString('hex'),TRIPBOOK_TEST_INVITE:invite}});
 let browser,p,release;
 const errors=[],sent=[];
 const capture=async name=>{
   if(process.env.TRIPBOOK_UI_PROOF)await p.screenshot({animations:'disabled',path:path.join(process.env.TRIPBOOK_UI_PROOF,'chat-'+name+'.png')});
 };
 try{
   const line=await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Preview failed')})]);
   const url=line[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
   browser=process.argv.includes('--chromium')?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
   p=await browser.newPage({...devices['iPhone 13'],serviceWorkers:'block',deviceScaleFactor:1,viewport:{width:390,height:844}});
   p.on('pageerror',e=>errors.push(e.message));
   p.on('dialog',d=>d.accept());
   p.setDefaultTimeout(7500);
   let reply='',wait=false,mode='shared';
   await p.route('**/*',async route=>{
     const req=route.request(),href=req.url();
     if(!href.startsWith(url)){errors.push('outside loopback');return route.abort()}
     if(href===url+'v1/ai/policy')return route.fulfill({json:{mode,ready:mode==='shared',revision:'v1'}});
     if(href!==url+'v1/ai/chat')return route.continue();
     if(!/^Bearer [\w-]{43}$/.test(req.headers().authorization||''))errors.push('missing session');
     const data=req.postDataJSON();
     if(!data.stream||!Array.isArray(data.messages))errors.push('expected stream');
     sent.push(data.messages);
     const frame=(text,end=null)=>'data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason:end}]})+'\n\n';
     const body=frame(reply.slice(0,4))+frame(reply.slice(4),'stop')+'data: [DONE]\n\n';
     if(wait)await new Promise(resolve=>release=resolve);
     return require('./pwa-ai-relay.cjs')(route,new Response(body,{headers:{'Content-Type':'text/event-stream'}}));
   });
   const dlg=p.locator('#tb-chat');
   const btn=name=>dlg.getByRole('button',{name,exact:true});
   const press=name=>btn(name).click();
   const open=async()=>{
     await p.locator('[data-a="webChat"]').first().click();
     await dlg.locator('.tc-source').filter({hasText:'管理员授权'}).waitFor();
   };
   const ask=async(q,text)=>{
     reply=text;await dlg.getByLabel('输入问题').fill(q);await press('发送');
     if(!wait)await p.waitForFunction(()=>!!document.querySelector('#tb-chat .tc-send[aria-label="发送"]'));
   };
   const propose=(q,summary,action)=>ask(q,summary+'\n@@TRIP@@\n'+JSON.stringify(action));
   const fits=async()=>assert.ok(await dlg.evaluate(d=>[d,...d.querySelectorAll('.tc-feed,.tc-head,.tc-footer,.tc-review')].every(node=>node.scrollWidth<=node.clientWidth+1)&&d.getBoundingClientRect().bottom<=innerHeight+1));
   await p.goto(url);await signup(p);await open();await fits();await capture('welcome');
   await press('AI 设置');await p.locator('#tb-ai-settings').getByText('完成',{exact:true}).click();
   await dlg.locator('.tc-caption').click();await dlg.getByLabel('到站预留').selectOption('120');await press('返回对话');
   await ask('深圳出发去汕头，两天怎么玩？','**第一天**逛老城，第二天去南澳岛。\n\n| 时间 | 安排 |\n| --- | --- |\n| 11 点 | 小公园 |\n| 14 点 | 去西堤公园 |');
   await dlg.locator('table').waitFor();await fits();
   assert.ok(sent[0][0].content.includes('至少预留 120 分钟'));
   await ask('适合去哪里拍照？','<img src="evil" onerror="window.X=1"> [链接](javascript:alert(1))');
   assert.equal(await dlg.locator('img,a,script').count(),0);
   assert.deepEqual(sent[1].map(v=>v.role),['system','user','assistant','user']);
   assert.ok(!sent[1][0].content.includes('南澳岛两天'));
   await press('新对话');
   const trip={type:'create',destination:'汕头市',title:'老城漫步',people:2,budget:860,start:'2027-01-01',
     days:[{start:'10:00',items:[{title:'小公园开埠区',category:'spot',minutes:100,cost:0},{title:'镇邦路午饭',category:'food',minutes:60,cost:100}]}]};
   await propose('帮我新建一次旅行，元旦两个人去汕头','建议从小公园开始，步行到镇邦路吃午饭。请核对安排。',trip);
   await btn('确认新建旅行').waitFor();await fits();await capture('create');
   assert.equal(sent.at(-1).length,2);
   assert.equal(await p.evaluate(()=>portfolio().some(t=>t.title==='老城漫步')),false);
   await press('确认新建旅行');await dlg.waitFor({state:'detached'});
   assert.equal(await p.evaluate(()=>current.title),'老城漫步');
   await open();await capture('trip');
   assert.equal(await dlg.locator('.tc-assistant').count(),0);
   const bill={type:'bill',title:'蚝烙和粿条',amount:128,day:1,payer:1,category:'food',item:''};
   const spend=()=>p.evaluate(()=>plan().entries.map(v=>v.amount));
   const add=()=>propose('第一天午饭，蚝烙和粿条 128 元，我付的，帮我记账','已整理好这笔消费，确认金额和付款人后再入账。',bill);
   await add();await btn('确认新增支出').waitFor();await capture('bill');
   assert.deepEqual(await spend(),[]);assert.equal(sent.at(-1).length,2);
   assert.ok(sent.at(-1)[0].content.includes('小公园开埠区'));
   await press('放弃');
   assert.ok(await p.evaluate(()=>!!window.chatPort('apply').error),'discard invalidates the save closure');
   assert.deepEqual(await spend(),[]);
   await add();await press('确认新增支出');await dlg.getByText(/已确认新增支出/).waitFor();
   assert.deepEqual(await spend(),[128]);
   const [first,second]=await p.evaluate(()=>plan().days[0].items.map(v=>v.id));
   const edit={type:'edit',day:1,changes:[{id:first,minutes:90},{id:second,minutes:50}]};
   const shorten=()=>propose('第一天每段缩短 10 分钟','午饭和逛街各缩短 10 分钟，给回程多留点时间。',edit);
   await shorten();await btn('确认调整日程').waitFor();await fits();await capture('edit');
   assert.ok(!sent.at(-1).some(v=>v.content.includes('已确认新增支出')||v.content.includes('@@TRIP@@')&&v.role!=='system'));
   await dlg.locator('summary').click();await dlg.getByRole('checkbox').last().uncheck();
   assert.ok(await btn('确认调整日程').isDisabled());
   await press('重新预览');await press('确认调整日程');await dlg.getByText(/已确认调整日程/).waitFor();
   assert.deepEqual(await p.evaluate(()=>plan().days[0].items.map(v=>v.duration)),[90,60]);
   await add();await btn('确认新增支出').waitFor();
   await p.evaluate(()=>mutate(plan=>{plan.days[0].items[0].duration=80}));
   await press('确认新增支出');await dlg.getByText(/行程已变化/).waitFor();assert.deepEqual(await spend(),[128]);
   // Permission changes can arrive after a preview. Stub just the status
   // projection so no second account or external server is needed.
   await add();await btn('确认新增支出').waitFor();
   await p.evaluate(()=>{
     const sync=window.TripSync;
     window.restoreSync=()=>{window.TripSync=sync};
     window.TripSync={...sync,status:id=>({...sync.status(id),viewers:1})};
   });
   await press('确认新增支出');await dlg.getByText(/当前旅行只读/).waitFor();
   await p.evaluate(()=>{restoreSync();PWAStore.setItem('@sync:'+current.id,'review')});
   await add();await dlg.getByText(/请先处理此旅行的同步冲突/).waitFor();
   await p.evaluate(()=>PWAStore.removeItem('@sync:'+current.id));
   assert.deepEqual(await spend(),[128]);
   await ask('不完整操作','请核对\n@@TRIP@@\n{"type":"bill"');
   assert.equal(await dlg.locator('.tc-review').count(),0);
   wait=true;
   await ask('请帮忙安排晚餐','延后到达的内容不应出现');
   for(let n=0;!release&&n<300;n++)await new Promise(r=>setTimeout(r,10));
   assert.ok(release,'pending request never reached the loopback mock');
   await press('停止生成');wait=false;release();await dlg.getByText(/已停止生成/).waitFor();
   await ask('如何安排晚餐？','晚餐可以试试牛肉火锅。');
   assert.ok(!sent.at(-1).some(v=>v.content.includes('请帮忙安排晚餐')));
   const before=sent.length;
   await ask('sk-'+randomBytes(20).toString('hex'),'never sent');
   await dlg.getByText(/输入里可能含有密钥/).waitFor();
   assert.equal(sent.length,before);
   await dlg.getByLabel('输入问题').fill('');
   await fits();await press('返回');await p.evaluate(()=>PWAStore.flush());
   await p.reload();await p.waitForFunction(()=>window.PWAStore&&window.openTripChat);
   await open();await press('历史对话');
   assert.equal(await dlg.locator('.tc-continue').count(),2);
   await dlg.getByRole('button',{name:'删除',exact:true}).first().click();
   assert.equal(await dlg.locator('.tc-continue').count(),1);
   await press('返回对话');await press('返回');
   await p.setViewportSize({width:320,height:568});
   await p.locator('[data-a="open:nanao"]').first().click();await p.waitForURL('**/nanao.html*');
   await p.locator('.plan-switch button').first().click();await open();await fits();await add();await btn('确认新增支出').waitFor();
   await fits();await press('确认新增支出');await dlg.getByText(/已确认新增支出/).waitFor();
   assert.equal(await p.evaluate(()=>state().entries.at(-1).amount),12800);
   await press('返回');await p.locator('.plan-switch button').last().click();await open();await fits();
   assert.equal(await dlg.locator('.tc-assistant').count(),0);
   assert.ok(await p.evaluate(()=>!PWAStore.getItem('@ai-chats').includes('@@TRIP@@')));
   // Switch from shared to personal on the same phone. A controllable
   // ReadableStream splits a Chinese UTF-8 character across callbacks.
   mode='personal';await p.evaluate(()=>TripAI.refresh());
   await press('AI 设置');
   const key='sk-'+randomBytes(20).toString('hex'),settings=p.locator('#tb-ai-settings');
   await settings.getByLabel('个人 DeepSeek API Key').fill(key);
   await settings.locator('[data-save="deepseek"]').click();
   await settings.getByText('已加密保存在本机',{exact:true}).waitFor();
   await settings.getByText('完成',{exact:true}).click();
   await dlg.locator('.tc-source').filter({hasText:'个人密钥'}).waitFor();
   await p.evaluate(key=>{
     const request=window.fetch;
     window.directCalls=0;
     window.fetch=(path,init)=>{
       if(path!=='https://api.deepseek.com/chat/completions')return request(path,init);
       if(init.headers.Authorization!=='Bearer '+key||!JSON.parse(init.body).stream||init.body.includes(key))throw Error('wrong mode');
       window.directCalls++;
       const encoder=new TextEncoder();
       const frame=(text,stop=null)=>'data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason:stop}]})+'\n\n';
       return Promise.resolve(new Response(new ReadableStream({start(send){
         const data=encoder.encode(frame('可以看日出。'));
         const split=data.findIndex(n=>n>127)+1;
         send.enqueue(data.slice(0,split));send.enqueue(data.slice(split));
         window.endReply=()=>{send.enqueue(encoder.encode(frame('建议提前查好天气。','stop')+'data: [DONE]\n\n'));send.close()};
         init.signal.addEventListener('abort',()=>{window.wasStopped=true;try{send.close()}catch{}},{once:true});
       }}),{headers:{'Content-Type':'text/event-stream'}}));
     };
   },key);
   const partial=async()=>{
     await dlg.getByLabel('输入问题').fill('明早可以做什么？');
     await press('发送');await dlg.getByText('可以看日出。',{exact:true}).waitFor();
     assert.ok(await btn('停止生成').isVisible());
   };
   await partial();await press('停止生成');await p.waitForFunction(()=>window.wasStopped);
   assert.equal(await dlg.getByText('可以看日出。',{exact:true}).count(),0);
   await partial();await p.evaluate(()=>endReply());
   await dlg.getByText('可以看日出。建议提前查好天气。',{exact:true}).waitFor();
   assert.equal(await p.evaluate(()=>directCalls),2);
   assert.ok(await p.evaluate(key=>PWAStore.keys().every(k=>!PWAStore.getItem(k)?.includes(key)),key));
   assert.deepEqual(errors,[]);
   console.log('OK PWA chat: shared and personal SSE, scope history, safe markup, create, billing, selective edit, stale write, cancel, island plans');
 }catch(e){
   if(p){await capture('failed');console.error(errors)}
   throw e;
 }finally{release?.();server.kill();await browser?.close()}
})().catch(e=>{console.error(e.message.slice(0,450),e.stack.split('\n').filter(line=>line.includes('pwa-ai-chat')).join(' '));process.exitCode=1});
