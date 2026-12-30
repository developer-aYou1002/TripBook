const {start}=require('./browser.cjs'),fs=require('fs'),assert=require('assert').strict;
async function test(w=360){
 const {p,browser,c,errors}=await start(w,'chrome','about:blank');
 try{
 await p.setViewportSize({width:w,height:w===360?620:810});p.setDefaultTimeout(2800);
 p.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,200))});
 await p.addInitScript(()=>{
   window.db=new Map();window.calls=0;window.activeKey=false;
   window.Native={keys:()=>JSON.stringify([...db.keys()]),read:k=>db.get(k),write:(k,v)=>{db.set(k,v);return true},remove:k=>db.delete(k),backupFailed:()=>false,
     aiHasKey:()=>window.activeKey,aiEditKey:()=>{window.activeKey=true;window.onDeepSeek({type:'key',ok:true,message:'保存成功'})},
     aiThinking:()=>window.deepMode===true,aiSetThinking:yes=>{window.deepMode=yes;return true},
     aiWebSearch:()=>window.onlineSearch===true,aiSetWebSearch:yes=>{window.onlineSearch=yes;return true},
     aiEraseKey:()=>{window.activeKey=false;window.onDeepSeek({type:'key',ok:true})},
     aiTest:id=>setTimeout(()=>onDeepSeek({type:'test',ok:true,message:'密钥有效',id}),40),
     aiRequest:(id,model,system,user,maxTokens)=>{
       window.calls++;window.last={id,model,system,user:JSON.parse(user),maxTokens};
       window.answer=(o,ok=true)=>onDeepSeek({type:'reply',id,ok,search:window.refs,content:typeof o==='string'?o:JSON.stringify(o),totalTokens:2164,message:ok?'':'余额不足'});
     },aiCancel:id=>window.cancelled=id};
 });
 const click=sel=>p.locator(sel).first().click();
 const act=k=>click('[data-a="'+k+'"]'),snap=async k=>{await p.waitForTimeout(140);await p.screenshot({path:'build/'+w+'-'+k+'.png'});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),w,k)};
 const answer=async o=>p.evaluate(o=>window.answer(o),o);
 const days=(price)=>[{start:'07:30',items:[{fixed:0,estimate:333,category:'rail'},{title:'车站到老街',category:'bus',duration:45,estimate:8,options:[['公交',45,8],['打车',20,38]]},{title:'街边小吃',category:'food',duration:35,estimate:price},{title:'住西堤路',category:'room',duration:30,estimate:300}]},{start:'09:00',items:[{title:'岛上散步',duration:180,estimate:0,category:'spot'},{title:'午餐',duration:55,estimate:88,category:'food'},{title:'回汕头站',category:'bus',duration:210,estimate:44}]}];
 const doc={title:'潮汕风味之旅',plans:[{title:'轻松漫游',summary:'给街边小吃和拍照多留些时间。',days:days(124)},{title:'节省预算',summary:'两人分着吃一份当地小吃。',days:days(74)}],verify:['到站后核对班次']};
 await p.goto('http://127.0.0.1:5219/index.html');await act('ai');await act('aiExample');await snap('planner');
 await act('aiSetup');await act('aiEditKey');await act('aiTest');await p.waitForTimeout(60);await act('aiModel:deepseek-v4-pro');
 const toggle=p.locator('[data-a=aiSearch]');
 const deep=p.locator('[data-a=aiThink]');
 assert.equal(await deep.getAttribute('aria-checked'),'false');
 await act('aiThink');assert.equal(await deep.getAttribute('aria-checked'),'true');
 assert.equal(await toggle.getAttribute('aria-checked'),'false');
 await act('aiSearch');assert.equal(await toggle.getAttribute('aria-checked'),'true');
 await act('close');await act('aiSetup');assert.equal(await toggle.getAttribute('aria-checked'),'true');await act('close');
 assert.equal(await p.evaluate(()=>DS.model()),'deepseek-v4-pro');
 await click('#aiForm [type=submit]');await snap('review');
 assert.equal(await p.evaluate(()=>calls),0);
 await act('aiSend');assert.equal(await p.evaluate(()=>last.model),'deepseek-v4-pro');assert.equal(await p.evaluate(()=>last.maxTokens),11196);await snap('busy');await act('aiCancel');await answer(doc);assert.equal(await p.evaluate(()=>db.size),1);
 await act('aiSend');await answer(' ');assert.equal(await p.evaluate(()=>db.size),1);
 await act('aiSend');await p.evaluate(()=>answer({},false));await p.waitForSelector('text=余额不足');
 assert.ok(await p.locator('.dsRoot').getByText(/已开启联网搜索/).count());
 await p.evaluate(()=>{window.refs={status:'used',sources:[
   {title:'游览公告<img src=x>',url:'https://example.org/trip'},
   {title:'duplicate',url:'https://example.org/trip'},
   {title:'query',url:'https://example.org/index?api_key=test'},
   {title:'blocked',url:'javascript:alert(1)'},{title:'local',url:'https://127.0.0.1/info'},
   {title:'hidden user',url:'https://name@example.org/info'}]};});
 await act('aiSend');await answer(doc);await snap('compared');
 const links=p.locator('.ds-web-sources a');
 assert.equal(await links.count(),1);
 assert.equal(await links.getAttribute('href'),'https://example.org/trip');
 assert.equal(await links.getAttribute('rel'),'noreferrer noopener');
 assert.equal(await links.locator('img').count(),0);
 assert.equal(await p.evaluate(()=>plannerScreens().search.sources.length),1);
 await act('aiView:1');assert.equal(await links.count(),1);
 await p.evaluate(()=>{window.refs={status:'unused',sources:[]}});
 assert.equal(await p.evaluate(()=>db.size),1);await act('aiSave:all');assert.equal(await p.evaluate(()=>db.size),2);
 assert.deepEqual(await p.evaluate(()=>[current.active,current.plans.length,day().items[0].estimate,day().items[0].lock]),[1,2,296,'07:54']);
 assert.ok(!await p.evaluate(()=>JSON.stringify([...db.values()]).includes('example.org/trip')));
 await act('day:0');await snap('saved');
 await p.evaluate(()=>mutate(p=>{const a=p.days[0].items[2];a.note='隐藏备注';p.entries.push({title:'私人实付',amount:12.34,item:a.id,payer:1,day:0})}));
 await act('aiRevise');await act('aiSay:2');await snap('edit');await act('aiReviewEdit');await act('aiSend');
 let sent=await p.evaluate(()=>last.user);assert(!/隐藏备注|私人实付|12.34|街边小吃|深圳北至汕头站高铁/.test(JSON.stringify(sent)));
 await answer({changes:[{op:'remove',itemId:'s0'}]});assert.equal(await p.evaluate(()=>day().items.length),4);
 await act('aiSend');await answer({changes:[{op:'update',itemId:'s1',fields:{selected:1}}],reason:'节省 25 分钟。'});
 await snap('diff');assert.equal(await p.evaluate(()=>day().items[1].selected),0);
 await act('aiApply');assert.equal(await p.evaluate(()=>day().items[1].selected),1);
 await act('undo');assert.equal(await p.evaluate(()=>day().items[1].selected),0);assert.equal(await p.evaluate(()=>plan().entries[0].amount),12.34);
 await act('day:1');await act('aiRevise');await act('aiSay:0');await act('aiReviewEdit');await act('aiSend');await answer({changes:[{op:'update',itemId:'s0',fields:{duration:420}}]});
 assert.equal(await p.locator('[data-a=aiApply]').isDisabled(),true);await act('aiLeave');
 await act('overview');await act('home');await act('ai');await act('aiDemo');await snap('demo');await act('aiBack');await act('aiSetup');await act('aiSearch');assert.equal(await toggle.getAttribute('aria-checked'),'false');await act('aiErase');await act('confirm');assert.equal(await p.evaluate(()=>DS.hasKey()),false);
 assert.deepEqual(errors,[]);console.log('v2 UI',w,'passed',await p.evaluate(()=>window.calls));
 }catch(e){console.error(e.message.slice(0,380));console.error((await p.locator('body').innerText()).slice(-550));process.exitCode=1}finally{await browser.close()}
}
test(+process.argv[2]||360)
