// node pwa/build.mjs && node tests/pwa-lookup.cjs [--chromium]
// The local preview uses a temporary account and database.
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
   const p=await browser.newPage({...devices['iPhone 13'],deviceScaleFactor:1,viewport:{width:320,height:660}});
   const errors=[];
   p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(10000);
   const click=a=>p.locator('[data-a="'+a+'"]').first().click();
   const dialog=p.locator('dialog.tb-find[open]'),status=p.locator('.tb-lookup-result:visible');
   const choose=name=>dialog.getByRole('button',{name,exact:true}).click();
   const open=async()=>{
     await p.locator('[data-bill-find]:visible').click();
     await dialog.waitFor();
     assert.ok(await dialog.evaluate(el=>Array.from(el.querySelectorAll('input,select,button')).every(x=>x.getBoundingClientRect().height>=42)), 'lookup tap targets');
     assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1),'lookup fits phone width');
   };
   const query=async(q,day='',payer='')=>{
     await open();
     await dialog.locator('[name=q]').fill(q);
     await dialog.locator('[name=day]').selectOption(day);
     await dialog.locator('[name=payer]').selectOption(payer);
     await choose('应用');
   };
   const subtotal=async(n,cents)=>{
     const label=await status.locator('strong').innerText();
     const match=label.replaceAll(',','').match(/^(\d+)\s*笔\s*·\s*小计\s*¥\s*([\d.]+)$/);
     assert.ok(match,label);assert.equal(+match[1],n,label);assert.equal(Math.round(+match[2]*100),cents,label);
   };
   const clear=async()=>{
     await status.getByRole('button',{name:'清除筛选'}).click();
     await status.waitFor({state:'hidden'});
   };
   await p.goto(url);await signup(p);
   await p.evaluate(()=>{
     const a=T.emptyPlan(2,'南线'),b=T.emptyPlan(2,'北线');
     const bill=(id,title,amount,day,payer,memo='码头')=>({id,title,amount,day,payer,memo,category:'food'});
     a.entries=[bill('boat','渡轮',12.3,0,0),bill('bus','接驳',112.3,0,0),bill('tea','凉茶',12.3,1,1),
       bill('breakfast','早餐',10,0,1),bill('dinner','晚餐',13,1,0),
       ...Array.from({length:45},(_,i)=>bill('meal'+i,'小吃'+i,1,1,-1,'夜市'))];
     b.entries=[bill('other','远足',77,1,1)];
     put(normalize({id:'lookup',title:'查账测试',start:'2027-01-01',plans:[a,b],modified:Date.now()+100}));
     go('home');
   });
   await click('bills:lookup');
   const rows=p.locator('[data-a^="billEdit:"]');
   const snapshot=()=>p.evaluate(()=>JSON.stringify(current));
   const original=await snapshot();
   await query('12.30');await subtotal(2,2460);
   assert.equal(await rows.count(),2);assert.equal(await p.locator('[data-a="billEdit:bus"]').count(),0);
   await open();await dialog.locator('[name=q]').fill('取消搜索');await choose('取消');
   await subtotal(2,2460);
   await query('码头 ￥１２．３０');await subtotal(2,2460);
   await query('码头','0','0');await subtotal(2,12460);
   await query('不存在');assert.match(await status.innerText(),/没有匹配的账目/);
   assert.equal(await rows.count(),0);await clear();
   await query('夜市','1','-1');await subtotal(45,4500);
   assert.equal(await rows.count(),40);await click('billMore');
   assert.equal(await rows.count(),45);await subtotal(45,4500);
   assert.equal(await snapshot(),original,'paging and lookup must not change the trip or edit history');
   await query('渡轮');await click('billEdit:boat');
   await p.fill('#fields [name=amount]','13.71');await p.click('#fields [type=submit]');
   await p.waitForFunction(()=>plan().entries.find(e=>e.id==='boat')?.amount===13.71);
   await query('凉茶','1','1');await subtotal(1,1230);
   await click('overview');await click('switchPlan:1');
   assert.equal(await p.evaluate(()=>current.active),0,'switching a paid plan requires confirmation');
   await click('close');assert.equal(await p.evaluate(()=>current.active),0);
   await click('switchPlan:1');await click('confirm');await click('ledger');
   await p.locator('[data-a="billEdit:other"]').waitFor();assert.equal(await status.count(),0);
   await click('overview');await click('home');await click('open:nanao');
   await p.waitForURL('**/nanao.html*');await p.waitForFunction(()=>window.TripSync&&window.PWAStore);
   await p.click('[data-select-plan=B]');await p.click('.dock a[href="#budget"]');
   for(const [amount,day,payer,memo] of [
     ['12.30','01-01','me','凉茶'],['112.30','01-01','me','海鲜'],
     ['12.30','01-02','other','奶茶'],['2.35','pre','both','茶包']
   ]){
     await p.selectOption('#item','extra-food');await p.fill('#amount',amount);
     await p.selectOption('#spentDay',day);await p.selectOption('#payer',payer);
     await p.fill('#memo',memo);await p.click('#submitExpense');
   }
   const island=()=>p.evaluate(()=>JSON.stringify(model));
   const before=await island(),total=await p.locator('#actual').innerText();
   const items=p.locator('#expenseList .entry-head');
   await query('12.30');await subtotal(2,2460);assert.equal(await items.count(),2);
   await query('茶','01-02','other');await subtotal(1,1230);
   await query('','pre','both');await subtotal(1,235);
   assert.equal(await p.locator('#actual').innerText(),total,'subtotal must not replace total spent');
   await open();await choose('清空');assert.equal(await items.count(),4);
   assert.equal(await island(),before,'lookup must not change island data');
   await query('凉茶','01-01','me');
   await p.locator('#expenseList button[aria-label^="编辑"]').click();
   await p.fill('#amount','9.35');await p.click('#submitExpense');
   await query('茶');await subtotal(3,2400);
   await clear();assert.equal(await items.count(),4);
   assert.deepEqual(errors,[]);
   console.log('OK lookup in both phone ledgers: exact prices, filters, totals, paging, edits, plan switch, data integrity');
 }finally{server.kill();await browser?.close()}
})().catch(e=>{console.error(e.message.slice(0,420),e.stack.split('\n').filter(t=>t.includes('pwa-lookup')).join(' '));process.exitCode=1});
