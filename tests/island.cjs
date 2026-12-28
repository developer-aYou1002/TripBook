const {start}=require('./browser.cjs');
const assert=require('node:assert/strict');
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
await click('[data-select-plan=B]');
log((await state()).data?.active);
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
await click('#openBackup');
const download=async(sel,name)=>{const event=p.waitForEvent('download');await click(sel);const d=await event;await d.saveAs('tests/'+name);return d.suggestedFilename()};
log(await download('#saveBackup','island-saved.json'));
log(await download('#saveHtml','island-saved.html'));
await click('#closeBackup');
await p.goto(url+'&plan=A');
await click('#openBackup');
for(const ext of ['json','html']){
await p.setInputFiles('#backupFile','tests/island-saved.'+ext);
await p.waitForSelector('#applyBackup');
await Promise.all([p.waitForNavigation(),click('#applyBackup')]);
let saved=await state();
log('import',ext,saved.data.active,saved.undo?.active);
assert.equal(saved.data.active,'B');assert.equal(saved.undo.active,'A');
await click('#openBackup');await click('#undoBackup');
await Promise.all([p.waitForNavigation(),click('#applyBackup')]);
saved=await state();
assert.equal(saved.data.active,'A'); assert.equal(saved.undo,undefined);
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
assert.deepEqual(selfErrors,[]);log('HTML standalone verified');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});