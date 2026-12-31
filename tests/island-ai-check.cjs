const {start}=require('./browser.cjs'),fs=require('fs'),assert=require('assert').strict,http=require('http'),{createHash}=require('crypto');
const read=n=>fs.readFileSync('src/'+n,'utf8'),old=read('nanao-base.html'),hash=s=>"'sha256-"+createHash('sha256').update(s).digest('base64')+"'";
const pre=read('storage.js')+'\n'+read('island-pre.js'),post=read('deepseek.js')+'\n'+read('island-post.js')+'\n'+read('island-ai.js');
const content=old.replace('</head>','<style id="islandLoading">body{visibility:hidden}</style></head>').replace('script-src ','script-src '+hash(pre)+' '+hash(post)+' ')
 .replace('<script id="code-portable">',()=>'<script>'+pre+'</script><script id="code-portable">')
 .replace(/<\/body><\/html>\s*$/,()=>'<script>'+post+'</script></body></html>');
const server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});res.end(content)});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const {p,browser,errors}=await start(375,'chrome','about:blank');
 try{
 p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,140))});
 await p.addInitScript(()=>{
  window.record=JSON.stringify({id:'nanao',title:'南澳岛',kind:'nanao',people:2,start:'2027-01-01',budget:1800});
  window.Native={read:()=>record,write:(k,v)=>{window.record=v;return true},aiHasKey:()=>window.has===true,aiEditKey:()=>{window.has=true;onDeepSeek({type:'key',ok:true})},
    aiCancel:()=>window.cancelled=true,aiRequest:(id,model,system,user,limit)=>{window.last=JSON.parse(user);window.done=x=>onDeepSeek({id,ok:true,type:'reply',search:window.lookup,content:JSON.stringify(x),totalTokens:200});if(window.response)window.done(window.response)}};
 });
 const snap=async n=>{await p.waitForTimeout(200);await p.screenshot({path:'build/island-ai-'+n+'.png'});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),await p.evaluate(()=>innerWidth))};
 const click=s=>p.locator(s).first().click();
 const edit=()=>click('#na-edit'),send=()=>click('#na-planner .na-actions .na-main'),close=()=>click('#na-planner .na-header button'),choose=i=>click('#na-planner .na-chips button:nth-child('+i+')');
 const save=()=>p.evaluate(()=>JSON.stringify(model));
 await p.goto('http://127.0.0.1:'+server.address().port+'/nanao.html?id=nanao');
 await snap('home');
 const initial=await save();
 await click('#na-compare');await snap('compare');
 assert.equal(await save(),initial);
 await close();await edit();await send();await choose(3);await snap('edit');
 await p.evaluate(()=>window.response={changes:[{id:1,minutes:40}],break:{after:1,kind:'短休',minutes:10},reason:'原地休息 <img src=b>'});
 await p.evaluate(()=>window.lookup={status:'used',sources:[{title:'南澳出行提示',url:'https://example.org/notice'}]});
 await send();await snap('preview');
 assert.equal(await p.locator('#na-planner .ds-web-sources a').getAttribute('href'),'https://example.org/notice');
 await p.evaluate(()=>window.lookup={status:'failed',sources:[]});
 console.log('request',await p.evaluate(()=>window.last));
 assert.equal(await save(),initial);
 await send();assert(await p.evaluate(()=>model.B.schedule.edits['day1-3'].duration===40));
 assert.equal(await p.evaluate(()=>Object.keys(model.B.schedule.custom).length),1);
 await p.evaluate(()=>replay(true));assert.equal(await save(),initial);
 await p.evaluate(()=>{state().steps.push('day1-3');state().entries.push({item:'coffee',memo:'隐藏备注',amount:10756});scheduleState().edits['day1-4']={mode:'lock',start:'14:45',note:'私密笔记'};state().names=['私人称呼','甲'];refreshPlanner();persist()});
 await snap('day');await click('#day1 .na-tune');await choose(1);
 await p.evaluate(()=>window.response={changes:[{id:99,minutes:10}],reason:'测试越界'});
 const saved=await save();await send();
 const outbound=await p.evaluate(()=>JSON.stringify(window.last));console.log('protected',outbound);
 assert(!/(隐藏备注|10756|私密笔记|私人称呼|镇邦美食街|骑楼下歇脚|小公园)/.test(outbound));
 assert((await p.locator('#na-planner').innerText()).includes('已拦截'));
 assert.equal(await save(),saved);await p.evaluate(()=>window.response=null);
 await send();await close();await p.waitForTimeout(140);
 assert.equal(await p.evaluate(()=>window.cancelled),true);
 await p.evaluate(()=>window.done({changes:[{id:1,minutes:28}],reason:'过期'}));assert.equal(await save(),saved);
 await click('#toDay1');await p.setViewportSize({width:320,height:570});await snap('small');await click('#day2 .na-tune');await choose(2);
 await p.evaluate(()=>window.response={changes:[{id:1,minutes:178}],reason:'测试误车'});
 await send();await snap('conflict');
 assert.match(await p.locator('#na-planner .ds-web-sources').innerText(),/未获得/);
 assert(await p.locator('#na-planner .na-actions .na-main').isDisabled());
 assert.equal(await save(),saved);await close();
 await click('.dock a[href="#top"]');await click('#na-compare');await click('#na-planner .na-block button');
 assert.equal(await p.evaluate(()=>model.active),'B','declined switch must keep the current ledger');
 await click('#na-compare');let message='';
 p.once('dialog',d=>{message=d.message();return d.accept()});
 await click('#na-planner .na-block button');
 assert.match(message,/方案 B · 1 笔 ¥107.56/);
 assert.equal(await p.evaluate(()=>model.active),'A');await click('#toDay1');await click('#island2 .na-tune');await snap('smallEdit');await choose(2);
 await p.evaluate(()=>window.response={changes:[{id:1,minutes:40}],reason:'测试清晨'});
 await send();await send();assert.equal(await p.evaluate(()=>model.A.schedule.edits['island2-0'].duration),40);
 assert.deepEqual(errors,[]);console.log('island AI test passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close())
