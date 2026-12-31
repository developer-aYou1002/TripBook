// node build.mjs && node tests/sync.cjs
// Exercise both packaged WebViews offline. Each tab owns its own independent
// mock SQLite store, including across navigation into the island editor.
const {start}=require('./browser.cjs');
const assert=require('node:assert/strict');
const path=require('node:path');
const url='https://appassets.androidplatform.net/';
const json=JSON.stringify,parse=JSON.parse;
const changed=(s,f)=>{const v=parse(s);f(v);return json(v)};
const snapshot=(p,id)=>p.evaluate(id=>tripSync.snapshot(id),id);
const plan=async(p,...args)=>parse(await p.evaluate(args=>tripSync.plan(...args),args));
const apply=async(p,...args)=>parse(await p.evaluate(args=>tripSync.apply(...args),args));
const join=(p,wire)=>apply(p,'','',wire);
const saved=(p,id)=>p.evaluate(id=>JSON.parse(Native.read('tb_'+id)),id);
const update=(p,id,change)=>p.evaluate(({id,change})=>{
  const next=normalize(allTrips.get(id));
  Object.assign(next,change);
  put(normalize(next));
},{id,change});
const bill=(id,amount)=>({id,item:'',title:'午饭',category:'food',amount,day:0,payer:0,memo:'一起吃'});
const seaBill=(id,amount)=>({id,item:'extra-food',amount,payer:'me',day:'01-01',memo:'午餐'});

async function test(){
 const {p,browser,c,errors}=await start(390,'chrome','about:blank');
 try{
   const guest=await c.newPage();
   guest.on('pageerror',e=>errors.push(e.message));
   await c.route('**/*',route=>{
     const u=new URL(route.request().url()),name=u.pathname.slice(1);
     if(u.origin+'/'===url&&['index.html','nanao.html'].includes(name))
       return route.fulfill({path:path.join(__dirname,'../android/assets',name),contentType:'text/html; charset=utf-8'});
     return route.abort();
   });
   await c.addInitScript(()=>{
     window.Native={
       keys:()=>JSON.stringify(Object.keys(sessionStorage)),read:k=>sessionStorage.getItem(k),
       write:(k,v)=>{sessionStorage.setItem(k,v);return true},remove:k=>{sessionStorage.removeItem(k);return true},
       mobile:s=>{window.screenState=JSON.parse(s)},backupFailed:()=>false
     };
     localStorage.removeItem('seeded');
   });
   await p.goto(url+'index.html');
   await guest.goto(url+'index.html');
   assert.deepEqual(errors,[]);
   assert.equal(await p.evaluate(()=>tripSync.safe('')),true);
   await p.evaluate(()=>{
     const t=normalize({...sample.trip,id:'first',archived:true,active:1,lockedPlan:1,cover:'data:image/jpeg;base64,QUJD'});
     t.hidden='LOCAL_ONLY';t.plans[0].days[0].items[1].photo='data:image/jpeg;base64,REVG';
     put(t);
   });
   const base=await snapshot(p,'first');
   assert.doesNotMatch(base,/LOCAL_ONLY|first|photo|cover|archived|base64|active|lockedPlan/);
   assert.equal(parse(base).id,'shared');assert.equal(parse(base).modified,0);
   const {id,snapshot:second}=await join(guest,base);
   assert.notEqual(id,'first');assert.equal(second,base);
   assert.equal((await saved(guest,id)).cover,'');
   const initial=await plan(p,'first',base,base);
   assert.equal(initial.status,'same');assert.equal(initial.local,initial.merged);
   for(const malformed of ['{"__proto__":{}}','null','{}','[]','not json',
     changed(base,x=>x.apiKey='must-reject'),changed(base,x=>x.cover='data:image/jpeg;base64,REVG'),
     changed(base,x=>x.title='invalid\ud800'),
     changed(base,x=>x.plans[0].entries=[{...bill('bad',5),item:'dangling'}]),
     changed(base,x=>x.plans[0].entries=[bill('collision',1),bill('collision',2)]),
     changed(base,x=>x.plans[0].days[0].items[0].duration=-1)]){
     await assert.rejects(()=>join(guest,malformed));
     await assert.rejects(()=>plan(guest,id,base,malformed));
   }
   assert.equal(await guest.evaluate(()=>allTrips.size),2);
   console.log('OK · minimal payload, fresh IDs, strict rejection of invalid remote data');

   const left=changed(base,t=>{
     t.plans[0].entries.push(bill('local',12.35));t.plans[0].days[0].items[0].note='从北口进站';
   });
   const right=changed(base,t=>{
     t.plans[0].entries.push(bill('guest',7.02));t.plans[0].days[0].items[0].duration=55;
     t.plans[1].checks[0].done=true;
   });
   await update(p,'first',{plans:parse(left).plans.map((row,i)=>{
     if(i===0)row.days[0].items[1].photo='data:image/jpeg;base64,REVG';
     return row;
   })});
   await update(guest,id,{plans:parse(right).plans});
   const a=await plan(p,'first',base,right),b=await plan(guest,id,base,left);
   assert.equal(a.status,'merge');assert.equal(a.merged,b.merged);
   const t=parse(a.merged);
   assert.equal(t.plans[0].days[0].items[0].duration,55);
   assert.equal(t.plans[0].days[0].items[0].note,'从北口进站');
   assert.equal(t.plans[1].checks[0].done,true);
   assert.deepEqual(t.plans[0].entries.map(e=>e.amount),[7.02,12.35]);
   await assert.rejects(()=>apply(p,'first',base,a.merged));
   assert.equal(await snapshot(p,'first'),left);
   await apply(p,'first',left,a.merged);
   const original=await saved(p,'first');
   assert.equal(original.active,1);assert.equal(original.lockedPlan,1);assert.equal(original.archived,true);
   assert.equal(original.cover,'data:image/jpeg;base64,QUJD');
   assert.equal(original.plans[0].days[0].items[1].photo,'data:image/jpeg;base64,REVG');
   assert.equal((await plan(guest,id,right,a.merged)).status,'pull');
   assert.equal((await plan(guest,id,base,base)).status,'push');
   await guest.evaluate(id=>{goTrip(id);actions.editTrip(id)},id);
   assert.equal(await guest.evaluate(()=>tripSync.safe()),false);
   await assert.rejects(()=>apply(guest,id,right,a.merged));
   await guest.evaluate(()=>{actions.close();mutate(p=>p.days[0].start='07:15')});
   await assert.rejects(()=>apply(guest,id,right,a.merged));
   await guest.evaluate(()=>actions.undo());
   const undone=await snapshot(guest,id);
   assert.equal(parse(undone).journal.events.length,2);
   const reconciled=await plan(guest,id,right,a.merged);
   assert.equal(reconciled.status,'merge');
   await apply(guest,id,undone,reconciled.merged);
   await apply(p,'first',a.merged,reconciled.merged);
   a.merged=reconciled.merged;
   assert.deepEqual(await guest.evaluate(()=>[undo.length,redo.length,current.plans[0].entries.length]),[0,0,2]);
   assert.equal(await snapshot(guest,id),await snapshot(p,'first'));
   console.log('OK · independent concurrent bills, fields, local photos, edits in flight and stale writes');

   // Both devices edited two conflicting fields and added a bill. Move only
   // the ledger boundary; the unsolved fields must survive process restarts.
   const mine=changed(base,t=>{t.title='山';t.budget=300;t.plans[0].entries.push(bill('z',35))});
   const theirs=changed(base,t=>{t.title='海';t.budget=400;t.plans[0].entries.push(bill('a',80))});
   const peerBillId=(await join(guest,mine)).id;
   const blocked=await plan(guest,peerBillId,base,theirs);
   assert.equal(blocked.status,'conflict');assert.equal(blocked.conflicts.length,2);
   const {upload,download,base:prior}=blocked.partial;
   assert.equal(parse(upload).title,'海');assert.equal(parse(download).title,'山');
   for(const snapshot of [upload,download,prior]){
     assert.deepEqual(parse(snapshot).plans[0].entries.map(e=>e.amount),[80,35]);
   }
   // Losing the response to a successful upload doesn't duplicate money.
   const retry=await plan(guest,peerBillId,base,upload);
   assert.equal(retry.partial.upload,'');assert.equal(retry.partial.download,download);
   await apply(guest,peerBillId,mine,download);
   const compare=await plan(guest,peerBillId,prior,upload);
   assert.equal(compare.partial,undefined);assert.equal(compare.conflicts.length,2);
   const choices=Object.fromEntries(compare.conflicts.map(c=>[c.key,c.local==='山'?'local':'remote']));
   const picked=await plan(guest,peerBillId,prior,upload,json(choices));
   assert.equal(picked.status,'merge');assert.equal(parse(picked.merged).title,'山');
   assert.equal(parse(picked.merged).budget,400);assert.equal(parse(picked.merged).plans[0].entries.length,2);
   const edited=changed(prior,t=>{t.plans[0].entries[0].amount=105;t.plans[0].entries.push(bill('s',7))});
   const also=changed(prior,t=>{t.plans[0].entries[0].amount=88;t.plans[0].entries.push(bill('t',15))});
   const editId=(await join(guest,edited)).id,conf=await plan(guest,editId,prior,also);
   assert.equal(conf.conflicts.length,1);
   assert.deepEqual(parse(conf.partial.upload).plans[0].entries.map(e=>e.amount),[88,35,7,15]);
   assert.deepEqual(parse(conf.partial.download).plans[0].entries.map(e=>e.amount),[105,35,7,15]);
   assert.deepEqual(parse(conf.partial.base).plans[0].entries.map(e=>e.amount),[80,35,7,15]);
   console.log('OK · independent ledger, replay, same bill conflict, mixed per-field choices');
   const info=(p,id,raw='')=>p.evaluate(([id,raw])=>JSON.parse(tripSync.review(id,raw)),[id,raw]);
   const modify=(page,id,op)=>page.evaluate(({id,op})=>{
     const t=normalize(allTrips.get(id)),rows=t.plans[0].entries;
     window.Native.author=()=>op.who;
     if(op.del)rows.splice(rows.findIndex(e=>e.id===op.del),1);
     if(op.entry)rows.push(op.entry);
     if(op.title)t.title=op.title;
     put(normalize(t),true);
   },{id,op});
   const j1=(await join(guest,base)).id,j2=(await join(p,base)).id;
   await modify(guest,j1,{who:'阿青',entry:bill('c1',18),title:'看日出'});
   await modify(p,j2,{who:'阿兰',entry:bill('c2',18),title:'逛老街'});
   const leftJ=await snapshot(guest,j1),rightJ=await snapshot(p,j2);
   assert.equal((await info(guest,j1,base)).pending,1);
   const whole=await plan(guest,j1,base,rightJ,json({whole:'local'}));
   assert.equal(whole.status,'push');assert.equal(whole.local,leftJ);
   assert.equal(parse(whole.merged).title,'看日出');assert.equal(parse(whole.merged).journal.events.length,5);
   const stage=await plan(guest,j1,base,rightJ);
   assert.equal(stage.conflicts.length,1);assert.ok(stage.partial.upload&&stage.partial.download);
   await apply(guest,j1,leftJ,stage.partial.download);
   const both=await info(guest,j1,stage.partial.base);
   assert.equal(both.pending,0);assert.equal(both.dirty,true);
   assert.equal(both.history.length,3);assert.equal(both.duplicates.length,1);
   assert.deepEqual([...new Set(both.history.map(e=>e.who))].sort(),['阿兰','阿青']);
   const again=await plan(guest,j1,stage.partial.base,stage.partial.upload);
   assert.equal(again.partial,undefined);
   await modify(guest,j1,{who:'阿青',del:'c1'});
   const removedJ=await snapshot(guest,j1),bin=await info(guest,j1,stage.partial.base);
   assert.equal(bin.pending,1);assert.equal(bin.trash.length,1);assert.equal(bin.duplicates.length,0);
   const trashMerge=await plan(guest,j1,stage.partial.base,stage.partial.upload);
   const trashPeer=(await join(p,trashMerge.partial.upload)).id;
   const restoreKey=bin.trash[0].key;
   const archival=await apply(p,'','',removedJ,true);
   await p.evaluate(([id,key])=>tripSync.recover(id,key),[archival.id,restoreKey]);
   assert.equal((await saved(p,archival.id)).syncCopy,true);
   const removalId=(await join(p,removedJ)).id;
   await p.evaluate(id=>{
     const t=normalize(allTrips.get(id));t.plans.shift();t.active=0;put(t,true);
   },removalId);
   assert.equal((await info(p,removalId)).trash.length,0);
   await assert.rejects(()=>p.evaluate(([id,key])=>tripSync.recover(id,key),[removalId,restoreKey]));

   assert.equal((await info(p,trashPeer)).trash[0].key,restoreKey);
   const recover=(page,id,key)=>page.evaluate(([id,key])=>tripSync.recover(id,key),[id,key]);
   await recover(guest,j1,restoreKey);await assert.rejects(()=>recover(guest,j1,restoreKey));
   assert.equal((await info(guest,j1)).trash.length,0);
   assert.deepEqual(parse(await snapshot(guest,j1)).plans[0].entries.map(e=>e.amount),[18,18]);
   await assert.rejects(()=>join(p,changed(removedJ,t=>t.journal.events.find(e=>e.bill).bill.amount=-12)));
   assert.equal(await guest.evaluate(id=>!!T.envelope(allTrips.get(id)).trip.journal,j1),false);
   console.log('OK · activity across devices, independent deletes, recover only once, duplicate and pending counts');

   const edit=changed(a.merged,t=>t.plans[0].entries[0].amount=1.99);
   await update(guest,id,{plans:parse(edit).plans});
   const del=changed(a.merged,t=>t.plans[0].entries.shift());
   const edit2=changed(a.merged,t=>t.plans[0].entries[0].amount=2.99);
   for(const remote of [del,edit2]){
     const conflict=await plan(guest,id,a.merged,remote);
     assert.equal(conflict.status,'conflict');assert.equal(conflict.merged,'');
     assert.match(conflict.summary,/账本/);
   }
   await apply(guest,id,edit,del,true);
   assert.equal(await guest.evaluate(()=>[...allTrips.values()].find(t=>t.archived&&t.title.includes("同步前副本")).plans[0].entries[0].amount),1.99);
   const peer=await apply(guest,'','',edit2,true);
   const archived=await saved(guest,peer.id);
   assert.equal(archived.archived,true);
   assert.match(archived.title,/同行人副本/);
   assert.equal(archived.plans[0].entries[0].amount,2.99);
   assert.equal(await snapshot(guest,id),del);
   const noPhoto=changed(a.merged,t=>t.plans[0].days[0].items.splice(1,1));
   assert.equal((await plan(p,'first',a.merged,noPhoto)).status,'conflict');
   await assert.rejects(()=>apply(p,'first',a.merged,noPhoto));
   const reorders=[1,2].map(n=>changed(a.merged,t=>{
     const items=t.plans[0].days[0].items;items.unshift(...items.splice(n,1));
   }));
   await update(guest,id,{plans:parse(reorders[0]).plans});
   assert.equal((await plan(guest,id,a.merged,reorders[1])).status,'conflict');
   const moved=changed(a.merged,t=>{
     const [first,second]=t.plans[0].days;
     second.items.push(first.items.shift());
   });
   const deleted=changed(a.merged,t=>t.plans[0].days[0].items.shift());
   for(const [local,remote] of [[deleted,moved],[moved,deleted]]){
     await update(guest,id,{plans:parse(local).plans});
     const result=await plan(guest,id,a.merged,remote);
     assert.equal(result.status,'conflict');assert.equal(result.merged,'');
     assert.match(result.summary,/移至第 2 天/);assert.match(result.summary,/已删除/);
   }
   const movedWithBill=await plan(guest,id,a.merged,edit);
   assert.equal(movedWithBill.status,'merge');
   assert.equal(parse(movedWithBill.merged).plans[0].entries[0].amount,1.99);
   assert.equal(parse(movedWithBill.merged).plans[0].days[1].items.at(-1).id,'sun-train');
   // Copying a plan retains item IDs. A local-only photo added afterwards
   // belongs to the original, even when its copy moves to the same index.
   const copied=changed(base,t=>t.plans[1]={...t.plans[0],title:'备选路线'});
   const copyId=(await join(guest,copied)).id;
   const photoTrip=parse(copied);
   photoTrip.plans[0].days[0].items[0].photo='data:image/jpeg;base64,QUJD';
   await update(guest,copyId,{plans:photoTrip.plans});
   const removed=changed(copied,t=>t.plans.shift());
   assert.equal((await plan(guest,copyId,copied,removed)).status,'conflict');
   await assert.rejects(()=>apply(guest,copyId,copied,removed));
   await apply(guest,copyId,copied,removed,true);
   assert.equal((await saved(guest,copyId)).plans[0].days[0].items[0].photo,'');
   assert.ok(await guest.evaluate(()=>[...allTrips.values()].some(t=>t.archived&&t.plans?.[0].days[0].items[0].photo)));
   console.log('OK · delete/edit, cross-day move/delete, same-field and order conflicts, archived pre-sync copy');

   // A collaborator can reorder or remove plans. Keep the lock on the
   // original title across reorder, and require reconciliation for deletion.
   const lockedId=(await join(guest,base)).id;
   await guest.evaluate(id=>put(normalize({...allTrips.get(id),active:1,lockedPlan:1})),lockedId);
   const reversed=changed(base,t=>t.plans.reverse());
   assert.equal(await snapshot(guest,lockedId),base);
   await apply(guest,lockedId,base,reversed);
   assert.equal((await saved(guest,lockedId)).lockedPlan,0);
   const lost=changed(reversed,t=>t.plans.shift());
   assert.equal((await plan(guest,lockedId,reversed,lost)).status,'conflict');
   await assert.rejects(()=>apply(guest,lockedId,reversed,lost));
   assert.equal((await saved(guest,lockedId)).lockedPlan,0);
   console.log('OK · legacy device lock is private, follows reorder and protects against remote deletion');
   // Legacy locks are never published automatically, even after an upgrade.
   // A shared decision overrides a different device's private selection.
   const otherId=(await join(guest,base)).id;
   await guest.evaluate(id=>put(normalize({...allTrips.get(id),active:0,lockedPlan:0})),otherId);
   const sharedB=changed(base,t=>t.planLock='1');
   assert.equal((await plan(guest,otherId,base,sharedB)).status,'pull');
   await apply(guest,otherId,base,sharedB);
   assert.equal((await saved(guest,otherId)).lockedPlan,1);
   assert.equal((await saved(guest,otherId)).active,1);
   assert.equal(await snapshot(guest,otherId),sharedB);
   const unlocked=changed(sharedB,t=>t.planLock='none');
   await apply(guest,otherId,sharedB,unlocked);
   assert.equal((await saved(guest,otherId)).lockedPlan,undefined);
   assert.equal((await saved(guest,otherId)).active,1);
   await update(guest,otherId,{active:0});
   assert.equal(await snapshot(guest,otherId),unlocked);
   for(const invalid of ['2','A','',-1,null,true,'00'])
     await assert.rejects(()=>join(guest,changed(base,t=>t.planLock=invalid)));
   // A different conflict should not block an unambiguous plan lock.
   const thirdId=(await join(guest,base)).id;
   await update(guest,thirdId,{title:'第一天'});
   const blockedTitle=await plan(guest,thirdId,base,changed(sharedB,t=>t.title='周末'));
   assert.equal(blockedTitle.status,'conflict');
   assert.equal(parse(blockedTitle.partial.download).planLock,'1');
   assert.equal(parse(blockedTitle.partial.base).planLock,'1');
   assert.equal(blockedTitle.partial.upload,'');
   // A concurrent resize must never silently repoint a lock by index.
   const fourthId=(await join(guest,base)).id;
   await guest.evaluate(id=>actions.planLock(id,'0'),fourthId);
   const removedFirst=changed(base,t=>t.plans.shift());
   assert.equal((await plan(guest,fourthId,base,removedFirst)).status,'conflict');
   const wholeSelection=await plan(guest,otherId,unlocked,changed(sharedB,t=>t.plans.reverse()),json({whole:'local'}));
   assert.equal(parse(wholeSelection.merged).planLock,'none');
   console.log('OK · explicit lock and unlock, private browsing, invalid keys, unrelated conflicts and deletion');
   const sea=await snapshot(p,'nanao');
   const partner=(await join(guest,sea)).id;
   const island=changed(sea,t=>{
     const s=t.data.A.schedule;
     s.custom['custom-sun']={group:'island1',title:'亲水',note:'别下海',duration:45,custom:true};
     s.order.island1=['island1-0','custom-sun','island1-1'];
   });
   const dirty=changed(sea,t=>t.data.A.secret='LOCAL_ONLY');
   await assert.rejects(()=>join(guest,dirty));
   await p.evaluate(t=>{
     const model=JSON.parse(t).data;
     model.active='A';model.lockedPlan='A';model.A.secret='LOCAL_ONLY';
     model.B.schedule.custom['custom-lost']={group:'day1',title:'LOCAL_ONLY',note:'',duration:25,custom:true};
     const old=allTrips.get('nanao');
     put(normalize({...old,data:model,undo:JSON.parse(t).data}));
   },sea);
   assert.equal(await snapshot(p,'nanao'),sea);
   await p.goto(url+'nanao.html?id=nanao&tab=budget');
   await guest.goto(url+'nanao.html?id='+partner+'&tab=budget');
   assert.deepEqual(errors,[]);
   assert.equal(await p.evaluate(()=>tripSync.safe('other')),false);
   assert.equal(await p.evaluate(()=>tripSync.safe('nanao')),true);
   assert.equal(await snapshot(p,'nanao'),sea);
   await apply(p,'nanao',sea,island);
   assert.equal((await saved(p,'nanao')).data.lockedPlan,'A');
   assert.equal((await saved(guest,partner)).data.lockedPlan,undefined);
   assert.equal(await p.evaluate(()=>window.advancedSchedule('island1').steps[1].title),'亲水');
   await apply(p,'nanao',island,sea);
   assert.equal(await snapshot(p,'nanao'),sea);
   const taxi=changed(sea,t=>t.data.A.schedule.legs['island1-1']={mode:'taxi',minutes:{}});
   const busTime=changed(sea,t=>t.data.A.schedule.edits['island1-1']={duration:158});
   const otherTime=changed(sea,t=>t.data.A.schedule.edits['island1-3']={duration:134});
   await apply(p,'nanao',sea,taxi);
   assert.equal((await plan(p,'nanao',sea,busTime)).status,'conflict');
   assert.equal((await plan(p,'nanao',sea,otherTime)).status,'merge');
   await apply(p,'nanao',taxi,sea);
   const dinner=changed(sea,t=>{t.data.A.entries.push(seaBill('owner',856));t.data.A.checks.push('ticket1')});
   await apply(p,'nanao',sea,dinner);
   assert.equal(await p.evaluate(()=>model.active),'A');
   assert.equal(await p.evaluate(()=>window.nativeLedger().count),1);
   assert.equal(await snapshot(p,'nanao'),dinner);
   // An edit immediately after a pull must still write to the actual store.
   await p.evaluate(()=>{state().entries.push({id:'tea',amount:1500,item:'extra-food',day:'01-01',payer:'both',memo:'茶'});persist()});
   assert.equal((await saved(p,'nanao')).data.A.entries.length,2);
   const third=changed(sea,t=>{t.data.A.entries.push(seaBill('partner',123));t.data.A.checks.push('stay');t.data.B.train='19:58'});
   const seaResult=await plan(p,'nanao',sea,third);
   assert.equal(seaResult.status,'merge');
   assert.equal(parse(seaResult.merged).data.A.entries.length,3);
   assert.deepEqual(parse(seaResult.merged).data.A.checks,['stay','ticket1']);
   await apply(p,'nanao',seaResult.local,seaResult.merged);
   await apply(guest,partner,sea,seaResult.merged);
   assert.equal(await guest.evaluate(()=>model.B.train),'19:58');
   await guest.evaluate(()=>{model.A.entries=model.A.entries.filter(e=>e.id!=='tea');persist()});
   const removedSea=await info(guest,partner,seaResult.merged);
   assert.equal(removedSea.pending,1);assert.equal(removedSea.trash.length,1);
   await recover(guest,partner,removedSea.trash[0].key);
   assert.equal((await info(guest,partner)).trash.length,0);
   assert.equal(await guest.evaluate(()=>model.A.entries.filter(e=>e.id==='tea').length),1);
   const archivedIsland=await apply(guest,'','',seaResult.merged,true);
   assert.equal((await saved(guest,archivedIsland.id)).syncCopy,true);
   await p.goto(url+'index.html');
   assert.equal(await snapshot(p,'nanao'),seaResult.merged);
   assert.equal((await saved(p,'nanao')).undo.active,'B');
   assert.deepEqual(errors,[]);
   console.log('OK · island both plans, foreground refresh, independent local tab, persisted follow-up edit and library re-entry');
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1});
