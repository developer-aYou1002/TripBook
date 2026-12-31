// node pwa/build.mjs && node tests/pwa-shared-lock.cjs [--chromium]
// Three independent browser profiles on a loopback-only server and ephemeral
// PostgreSQL. No live invitation, account, system clipboard, or remote data.
const {signup,invite}=require('./pwa-login.cjs');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {randomBytes}=require('node:crypto');
const assert=require('node:assert/strict');
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const server=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,PORT:'0',TRIPBOOK_ADMIN:randomBytes(28).toString('hex'),TRIPBOOK_TEST_INVITE:invite}});
 let browser;
 try{
   const line=await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Preview failed')})]);
   const url=line[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
   browser=process.argv.includes('--chromium')?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
   const errors=[];
   const ready=p=>p.waitForFunction(()=>window.TripSync&&window.PWAStore&&window.tripSync);
   const create=async()=>{
     const p=await browser.newPage({...devices['iPhone 13'],deviceScaleFactor:1});
     p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(12000);
     await p.goto(url);await signup(p);await ready(p);
     return p;
   };
   const owner=await create(),editor=await create();
   const click=(p,key)=>p.locator('[data-a="'+key+'"]').first().click();
   const tap=async(p,name)=>{
     await p.locator('#tb-sync').getByRole('button',{name,exact:true}).click();
     await p.waitForFunction(()=>!document.querySelector('#tb-sync[aria-busy]'));
   };
   const join=async(p,code,device)=>{
     await p.goto(url+'join#t='+code);
     await p.locator('#tb-sync').getByLabel('设备名称').fill(device);
     await tap(p,'加入旅行');
     assert.match(await p.locator('#tb-sync [role=status]').innerText(),/已加入/);
     await tap(p,'关闭');
     return p.evaluate(()=>[...allTrips.keys()].at(-1));
   };
   const ticket=async()=>{
     const code=await owner.locator('#tb-sync .ts-ticket code').innerText();
     await tap(owner,'关闭');
     return code;
   };
   const share=async id=>{
     await owner.locator('.web-sync').first().click();
     await tap(owner,'发起共享');
     await owner.locator('#tb-sync select').selectOption(id);
     await owner.locator('#tb-sync').getByLabel('设备名称').fill('出行人');
     await tap(owner,'确认并共享');await tap(owner,'邀请同行人');
     return join(editor,await ticket(),'同行人');
   };
   const choose=async(p,id,key)=>{
     await click(p,'planPicker:'+id);
     if(key!==undefined)await click(p,'planPicker:'+id+':'+key);
     await click(p,'confirm');
     await p.locator('#sheet').waitFor({state:'hidden'});
     await p.evaluate(()=>PWAStore.flush());
   };
   // Exercise the foreground poll used on a real phone. No test calls
   // engine.apply(), edits the sync base, or uses the manual Sync button.
   const foreground=async p=>{
     await p.waitForFunction(()=>!TripSync.status().busy);
     await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
     await p.waitForFunction(()=>!TripSync.status().busy);
   };
   const send=async(p,id)=>{
     await foreground(p);
     await p.waitForFunction(id=>TripSync.status(id).pending===0,id);
   };
   const sync=async(p,id,peer)=>{await send(p,id);await foreground(peer)};
   const state=(p,id)=>p.evaluate(id=>{
     const t=allTrips.get(id);
     return [t.active,t.lockedPlan??null,T.stats(t).actual,t.plans.map(q=>q.entries.map(e=>e.amount))];
   },id);
   await owner.evaluate(async()=>{
     const plans=['方案 A · 海边','方案 B · 老城'].map(title=>T.emptyPlan(2,title));
     plans[0].entries=[{id:'ferry',title:'过海轮渡',amount:2,category:'bus'}];
     plans[1].entries=[{id:'train',title:'高铁',amount:296,category:'rail'}];
     // The recorded lock predates 3.14 and belongs only to this phone.
     put(normalize({id:'duo',title:'同行双方案',start:'2027-01-01',plans,active:1,lockedPlan:1}));
     await PWAStore.flush();go('home');
   });
   const id=await share('duo');
   assert.equal(await owner.evaluate(()=>JSON.parse(tripSync.snapshot('duo')).planLock),undefined);
   assert.deepEqual(await state(editor,id),[0,null,200,[[2],[296]]]);
   await click(editor,'bills:'+id);
   await click(owner,'totals');await choose(owner,'duo');
   // Let the two foreground browsers run their real timers at least once.
   await editor.waitForFunction(()=>current?.lockedPlan===1,null,{timeout:30000});
   const original=[[2],[296]];
   assert.deepEqual(await state(editor,id),[1,1,29600,original]);
   await editor.locator('[data-a="billEdit:train"]').waitFor();
   assert.equal(await editor.locator('[data-a="billEdit:ferry"]').count(),0);
   await editor.reload();await ready(editor);
   assert.deepEqual(await state(editor,id),[1,1,29600,original]);
   console.log('OK · lock B on owner, editor foreground auto-pull, visible ledger rows and reopen');
   await click(owner,'home');await click(owner,'open:duo');await click(owner,'webShareTrip');
   await tap(owner,'改发只读邀请');
   const viewer=await create();
   const visitor=await join(viewer,await ticket(),'只读成员');
   assert.deepEqual(await state(viewer,visitor),[1,1,29600,original]);
   assert.equal(await viewer.evaluate(id=>TripSync.status(id).viewers,visitor),1);
   assert.ok(await viewer.evaluate(id=>{
     const before=tripSync.snapshot(id);
     try{actions.planLock(id,'0')}catch{}
     try{actions.planUnlock(id)}catch{}
     return tripSync.snapshot(id)===before;
   },visitor));
   assert.deepEqual(await state(viewer,visitor),[1,1,29600,original]);
   console.log('OK · late viewer joins on B and cannot change or unlock it');
   await click(owner,'ledger');await click(owner,'bill');
   await owner.fill('#fields [name=title]','两人午餐');await owner.fill('#fields [name=amount]','32.50');
   await click(editor,'totals');await choose(editor,id,'0');
   await sync(editor,id,owner);
   assert.deepEqual(await state(owner,'duo'),[1,1,29600,original]);
   assert.equal(await owner.inputValue('#fields [name=amount]'),'32.50');
   await owner.click('#fields [type=submit]');
   await owner.locator('#sheet').waitFor({state:'hidden'});
   await owner.evaluate(()=>PWAStore.flush());
   await sync(owner,'duo',editor);await foreground(viewer);
   const paid=[[2],[296,32.5]];
   for(const [p,key] of [[owner,'duo'],[editor,id],[viewer,visitor]])
     assert.deepEqual(await state(p,key),[0,0,200,paid]);
   await owner.locator('[data-a="billEdit:ferry"]').waitFor();
   await choose(owner,'duo');await sync(owner,'duo',editor);
   assert.deepEqual(await state(editor,id),[0,null,200,paid]);
   await click(editor,'bills:'+id);await click(editor,'overview');await click(editor,'switchPlan:1');
   await click(editor,'confirm');
   assert.deepEqual(await state(editor,id),[1,null,32850,paid]);
   await sync(editor,id,owner);
   assert.deepEqual(await state(owner,'duo'),[0,null,200,paid]);
   console.log('OK · change back to A, protect an open B receipt, merge, unlock and browse independently');
   // Concurrent offline choices must not silently replace each other, even
   // when one of them is the first plan (numeric index zero).
   for(const p of [owner,editor]){
     await p.context().setOffline(true);
     await p.waitForFunction(()=>TripSync.status().offline&&!TripSync.status().busy);
   }
   await choose(owner,'duo','1');await choose(editor,id,'0');
   await owner.context().setOffline(false);await send(owner,'duo');
   await editor.context().setOffline(false);await foreground(editor);
   await editor.waitForFunction(id=>TripSync.status(id).conflicts===1,id);
   assert.deepEqual(await state(owner,'duo'),[1,1,32850,paid]);
   assert.deepEqual(await state(editor,id),[0,0,200,paid]);
   await click(editor,'home');await editor.locator('.web-sync').first().click();
   await tap(editor,'处理冲突');
   const choice=editor.locator('#tb-sync .ts-choice');
   assert.equal(await choice.count(),1);
   assert.match(await choice.innerText(),/海边/);assert.match(await choice.innerText(),/老城/);
   await choice.getByRole('button').filter({hasText:'海边'}).click();
   await tap(editor,'确认并同步');await tap(editor,'关闭');
   await sync(editor,id,owner);
   assert.deepEqual(await state(owner,'duo'),[0,0,200,paid]);
   assert.deepEqual(await state(editor,id),[0,0,200,paid]);
   console.log('OK · simultaneous offline choices surface a named conflict; one click resolves it without moving bills');
   await click(owner,'overview');await click(owner,'home');
   const sea=await share('nanao');
   for(const [p,key] of [[owner,'nanao'],[editor,sea]]){
     await click(p,'totals');await click(p,'bills:'+key);await p.waitForURL('**/nanao.html*');await ready(p);
     p.on('dialog',dialog=>dialog.accept());
   }
   await editor.fill('#amount','88.35');
   assert.equal(await editor.evaluate(()=>tripSync.safe()),false,'island receipt blocks concurrent lock changes');
   await editor.click('#submitExpense');
   await editor.waitForFunction(()=>model.B.entries.length===1);
   assert.equal(await editor.evaluate(()=>tripSync.safe()),true);
   await sync(editor,sea,owner);
   await owner.click('#islandPlanBudget button');
   await sync(owner,'nanao',editor);
   assert.equal(await editor.evaluate(()=>model.lockedPlan),'B');
   await owner.fill('#memo','尚未完成的小票');
   await editor.click('.dock a[href="#top"]');await editor.click('[data-select-plan=A]');
   await sync(editor,sea,owner);
   assert.equal(await owner.evaluate(()=>model.lockedPlan),'B');
   assert.equal(await owner.inputValue('#memo'),'尚未完成的小票');
   await owner.fill('#memo','');await foreground(owner);
   const island=p=>p.evaluate(()=>[model.active,model.lockedPlan??null,model.A.entries.length,model.B.entries[0].amount]);
   assert.deepEqual(await island(owner),['A','A',0,8835]);
   assert.match(await owner.locator('#islandPlanBudget').innerText(),/方案 B.*88\.35/);
   await owner.click('#islandPlanBudget button');await sync(owner,'nanao',editor);
   assert.deepEqual(await island(editor),['A',null,0,8835]);
   await editor.reload();await ready(editor);
   assert.deepEqual(await island(editor),['A',null,0,8835]);
   console.log('OK · island invite, two-way replace, unlock, receipts stay in B across reload');
   assert.deepEqual(errors,[]);
 }finally{server.kill();await browser?.close()}
})().catch(e=>{console.error(e.message.slice(0,510),e.stack.split('\n').filter(t=>t.includes('pwa-shared-lock')).join(' '));process.exitCode=1});
