const {start}=require('./browser.cjs');
const assert=require('node:assert/strict');
async function checkSplit(page,native){
 const result=await page.evaluate(native=>{
   const original=state().entries, names=splitNames(), results=[];
   const previousTab=native?window.nativeLedger().tab:null;
   if(native)window.islandLedgerAction('il:tab:aa');
   try{
     for(const [me,other,common] of [[10001,0,1001],[0,10001,1001],[101,100,1],[0,0,11],[0,0,0]]){
       const entries=[{payer:'me',amount:me},{payer:'other',amount:other},{amount:common}].filter(e=>e.amount);
       state().entries=entries.map((e,i)=>({...e,id:'split-'+i,item:'extra-food',day:'01-02',memo:''}));
       showSplit();
       const rule=byId('splitRule').textContent, transfer=byId('splitResult').hidden?'':byId('splitResult').textContent;
       const rows=Array.from(byId('splitPeople').children,r=>r.textContent);
       const data=native?window.nativeLedger():null;
       results.push({rule,transfer,rows,nativeRule:data?.rule,nativeTransfer:data&&data.transfer+data.amount});
     }
     // Cover both payers, all cent parities, missing payer in old backups, and mixed shared bills.
     for(const me of [0,1,2,10001])for(const other of [0,1,2,10001])for(const shared of [0,1,2,1001]){
       const entries=[{payer:'me',amount:me},{payer:'other',amount:other},
         {payer:'both',amount:shared},{amount:12}].filter(e=>e.amount);
       const before=JSON.stringify(entries);
       const {paid,due,balance}=splitTotals(entries);
       const total=me+other+shared+12;
       if(balance!==me-Math.ceil((me+other)/2)||paid[0]-due[0]!==balance||paid[1]-due[1]!==-balance||
          paid[0]+paid[1]!==total||due[0]!==Math.ceil(total/2)||due[1]!==Math.floor(total/2)||
          JSON.stringify(entries)!==before)throw Error('Incorrect AA split '+before);
     }
   }finally{
     state().entries=original;showSplit();
     if(native)window.islandLedgerAction('il:tab:'+previousTab);
   }
   return {names,results};
 },native);
 const {names:[a,b],results}=result;
 assert.deepEqual(results.map(r=>r.transfer),[b+' 补给 '+a+'¥50',a+' 补给 '+b+'¥50.01','已平摊，无需补款','已平摊，无需补款','']);
 assert.deepEqual(results[0].rows,[a+'已付 ¥105.01应摊 ¥55.01',b+'已付 ¥5.01应摊 ¥55.01']);
 assert.ok(results[0].rule.includes(a)&&results[0].rule.includes('垫付'));
 if(native)for(const r of results){
   assert.equal(r.nativeRule,r.rule);
   if(r.transfer)assert.equal(r.nativeTransfer,r.transfer);
 }
}
(async()=>{
const {p,browser,c,errors}=await start(390,'chrome','about:blank');
const url='http://127.0.0.1:5219/nanao.html?id=nanao';
try{
p.on('console',msg=>{if(msg.type()==='error')console.log('ERROR',msg.text().slice(0,180))});
c.addInitScript(()=>{
 if(!window.localStorage.getItem('tb_nanao'))window.localStorage.setItem('tb_nanao',JSON.stringify({id:'nanao',title:'汕头 · 南澳岛',kind:'nanao',origin:'深圳北',destination:'汕头',start:'2027-01-01',people:2,budget:1800}))
});
const log=console.log;
const click=s=>p.locator(s).first().click();
const dump=()=>p.evaluate(()=>Array.from(document.querySelectorAll('button,input,a,select')).filter(b=>b.getBoundingClientRect().width).map(b=>[b.id,b.innerText.trim().slice(0,14),b.getAttributeNames().filter(a=>a.startsWith('data-')).map(k=>k+'='+b.getAttribute(k)).join(',')].filter(Boolean).join(' ')));
const state=()=>p.evaluate(()=>JSON.parse(window.localStorage.getItem('tb_nanao')));
await p.goto(url+'&plan=A');
await p.waitForTimeout(260);
const variables=await p.evaluate(()=>[typeof window.tripBack,model?.active,typeof IslandHost,typeof returnForecast,typeof statusLocal]);
log(variables);
log((await state()).data?.active);
await checkSplit(p,true);
await click('[data-select-plan=B]');
log((await state()).data?.active);
await checkSplit(p,true);
await click('#toDay0');
await click('#day1-add');await p.fill('#activityTitle','下午茶');await p.fill('#editDuration','25');await p.selectOption('#editMode','lock');await p.fill('#editEarliest','15:05');
await click('#scheduleForm button[type=submit]');
const schedule=(await state()).data.B.schedule;
log('added',JSON.stringify(schedule).slice(0,350));
assert(JSON.stringify(schedule).includes('下午茶'));
await click('.dock a[href="#top"]');await click('#openTransit');await click('[data-leg="day2-1"][data-mode="taxi"]');await click('#closeTransit');
log('taxi',JSON.stringify((await state()).data.B.schedule).slice(-340));
await click('.dock a[href="#budget"]');
await p.fill('#amount','68.55');
await p.fill('#memo','元旦用餐 QA');
await click('#submitExpense');
log('entries', (await state()).data.B.entries);
log('status',await p.locator('#ledgerMessage').innerText());
// Locking or unlocking must not submit or wipe a pending expense.
await p.fill('#amount','12.76');
p.once('dialog',d=>d.accept());await click('#islandPlanBudget button');
assert.equal(await p.inputValue('#amount'),'12.76');await p.fill('#amount','');
assert.equal((await state()).data.lockedPlan,'B');
await p.goto(url+'&plan=A');
assert.equal((await state()).data.active,'B','a deep link cannot override a lock');
await click('[data-select-plan=A]'); // Playwright cancels an unhandled confirmation.
assert.equal((await state()).data.active,'B');
const swap=await p.evaluate(()=>{
 const view=islandScreens();
 islandAction('islandPlanLock:A');const changed=islandScreens();
 islandAction('islandPlanUnlock');const freed=islandScreens();
 islandAction('islandPlanLock:B');
 return [view.locked,changed.active,changed.locked,changed.other,freed.locked,freed.active];
});
assert.deepEqual(swap,[true,'A',true,'方案 B 另有 1 笔 ¥68.55，未计入',false,'A']);
assert.equal((await state()).data.B.entries[0].amount,6855);
await click('#openBackup');
const download=async(sel,name)=>{const event=p.waitForEvent('download');await click(sel);const d=await event;await d.saveAs('tests/'+name);return d.suggestedFilename()};
log(await download('#saveBackup','island-saved.json'));
log(await download('#saveHtml','island-saved.html'));
await click('#closeBackup');
p.once('dialog',d=>d.accept());await click('#islandPlanHome button');
assert.equal((await state()).data.lockedPlan,undefined);
assert.equal((await state()).data.active,'B');
p.once('dialog',d=>d.accept());
await p.goto(url+'&plan=A');
await click('#openBackup');
for(const ext of ['json','html']){
await p.setInputFiles('#backupFile','tests/island-saved.'+ext);
await p.waitForSelector('#applyBackup');
await Promise.all([p.waitForNavigation(),click('#applyBackup')]);
let saved=await state();
log('import',ext,saved.data.active,saved.undo?.active);
assert.equal(saved.data.active,'B');assert.equal(saved.data.lockedPlan,'B');assert.equal(saved.undo.active,'A');
await click('#openBackup');await click('#undoBackup');
await Promise.all([p.waitForNavigation(),click('#applyBackup')]);
saved=await state();
assert.equal(saved.data.active,'A');assert.equal(saved.data.lockedPlan,undefined);assert.equal(saved.undo,undefined);
await click('#openBackup');
}
await click('#closeBackup');
await p.goto(url+'&tab=budget');
assert.equal(await p.evaluate(()=>document.body.dataset.page),'budget');
await p.goto(url+'&tab=export');
await p.waitForSelector('#backupDialog[open]');
await click('#closeBackup');
assert.deepEqual(errors,[]);
await click('.book-home');
await p.waitForURL('**/index.html');log('back',p.url());
const self=await browser.newPage();
const selfErrors=[];
self.on('pageerror',e=>selfErrors.push(e.message));
await self.goto(require('node:url').pathToFileURL(require('node:path').resolve('tests/island-saved.html')).href);
assert.equal(await self.evaluate(()=>model.B.entries[0].amount),6855);
assert.equal(await self.evaluate(()=>typeof IslandHost),'undefined');
await checkSplit(self,false);
assert.equal(await self.evaluate(()=>model.lockedPlan),'B');
self.once('dialog',d=>d.accept());await self.click('#islandPlanHome button');
await self.reload();
assert.equal(await self.evaluate(()=>model.lockedPlan),undefined,'the latest unlock wins over the HTML snapshot');
self.once('dialog',d=>d.accept());await self.click('[data-select-plan=A]');
assert.match(await self.innerText('#islandPlanHome'),/方案 B 另有 1 笔 ¥68.55，未计入/);
assert.deepEqual(selfErrors,[]);log('HTML standalone verified');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
