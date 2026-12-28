const {start}=require('./browser.cjs'),assert=require('node:assert/strict');
(async()=>{
 const root='http://127.0.0.1:5219/';
 const {p,browser,c,errors}=await start(360,'chrome',root+'index.html');
 try{
 await p.setViewportSize({width:360,height:568});
 const snap=async n=>p.screenshot({path:'build/'+n+'.png'}),click=a=>p.locator(a).first().click();
 await snap('xs');
 await click('[data-a="open:nanao:A"]');await p.waitForURL('**/nanao*');await p.waitForFunction(()=>!!document.getElementById('testReturn'));
 await click('.tips-note');await p.waitForTimeout(330);await snap('trial');console.log(await p.locator('#testReturn').innerText());
 await p.locator('#testReturn input').evaluate(el=>{el.value=150;el.dispatchEvent(new Event('input'))});console.log(await p.locator('.trialResult').innerText());
 await p.locator('#testReturn button').last().click();assert.equal(await p.evaluate(()=>document.body.dataset.page),'return');
 await click('[data-ride=car]');console.log('Car',await p.evaluate(()=>returnForecast().floor));
 await click('.book-home');await p.waitForURL('**/index.html');
 assert.equal(await p.evaluate(()=>allTrips.get('nanao').data.A.schedule.transport),'car');
 await p.setViewportSize({width:360,height:818});
 await p.evaluate(()=>{actions.files();actions.example();actions.confirm();goTrip(portfolio()[0].id);actions.planOptions();actions.comparePlans()});
 await snap('compare');
 await click('#sheet [data-a=switchPlan\\:1]');await p.evaluate(()=>actions.day(0));
 const target=p.locator('.drag');const start=await target.nth(0).boundingBox(),end=await target.nth(1).boundingBox();
 const a=await p.evaluate(()=>day().items[0].title);
 await p.mouse.move(start.x+10,start.y+12);await p.mouse.down();await p.mouse.move(end.x+6,end.y+128,{steps:16});await p.waitForTimeout(120);await p.mouse.up();
 await p.waitForTimeout(350);console.log('drag',a,await p.evaluate(()=>day().items.map(i=>i.title)));
 assert.notEqual(await p.evaluate(()=>day().items[0].title),a);
 await p.evaluate(()=>actions.undo());assert.equal(await p.evaluate(()=>day().items[0].title),a);
 assert.deepEqual(errors,[]);
 console.log('QA OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
