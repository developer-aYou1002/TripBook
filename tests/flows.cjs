const {start}=require('./browser.cjs'),fs=require('fs'),assert=require('assert').strict;
const QA=async(w=375)=>{
 const {p,browser,errors}=await start(w,'chrome','http://127.0.0.1:5219/index.html');
 try{
 const snap=async name=>{await p.screenshot({path:'build/'+name+'.png'});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),w,name)};
 const click=async a=>p.locator('[data-a="'+a+'"]').first().click(),field=k=>p.locator('#fields [name="'+k+'"]'),set=(k,v)=>field(k).fill(v);
 const save=async()=>{await p.locator('#fields button[type=submit]').click();if(await p.locator('#fields').count())throw Error('bad form '+await p.locator('#sheet').innerText())};
 await snap('home');
 await p.evaluate(()=>{const a=T.planner.preview(sample);if(a.reports.length!==2)throw 0;console.log(a.reports)});
 for(const name of ['tests/island-saved.json','tests/island-saved.html']){
   console.log('testing',name);
   console.log(await p.evaluate(v=>stats(T.parseImport(v)),fs.readFileSync(name,'utf8')));
 }
 await click('files');await click('example');await click('confirm');
 await p.locator('.open-hero').click();
 await snap('overview');
 await click('day:0');await snap('day');await click('stepMore:0');await click('adjust:0:15');
 const check=async code=>console.log(code,await p.evaluate(code));
 await check('plan().days[0].items[0].duration');
 await click('undo');await click('redo');await click('lock:1');await set('lock','00:01');await save();
 assert((await p.locator('.step.conflict').count())>0);
 await click('undo');await click('move:1');await click('offset:1:-1');
 await click('add');await set('title','老街 | & <景点>');await field('category').selectOption('bus');
 await click('addMode');await click('addMode');await p.locator('#choices .transportLine').last().locator('input').nth(1).fill('20');
 await p.locator('#choices .transportLine').last().locator('input').nth(2).fill('17.50');
 await p.locator('#picture').setInputFiles('art/scenic-3.jpg');await p.waitForFunction(()=>document.getElementById('imagePreview').src);
 await save();const idx=await p.evaluate(()=>day().items.length-1);await click('mode:'+idx+':1');
 await check('T.cost(day().items.at(-1))');assert.equal(await p.evaluate(()=>T.duration(day().items.at(-1))),20);
 const id=await p.evaluate(()=>day().items.at(-1).id);await click('bill:'+id);await set('amount','36.99');await save();
 await click('ledger');await check('stats(current)');await snap('ledger');
 await click('checks');await click('ckAdd');await set('title','充电宝');await save();
 await click('overview');await click('train');await set('departure','17:30');await save();await click('planOptions');await click('copyPlan');await save();
 await check('current.plans.map(p=>p.entries.length)');await click('switchPlan:0');
 assert.equal(await p.evaluate(()=>current.active),0);
 const trip=await p.evaluate(()=>current.id);
 await click('export:'+trip);const down=p.waitForEvent('download');await click('saveHtml:'+trip);const file=await down;await file.saveAs('build/offline.html');
 await p.reload();await click('open:'+trip);await check('plan().entries.at(-1).amount');
 await click('home');await click('new');await set('title','我的旅行');await set('count','3');await save();await click('day:0');await click('add');await set('title','龙眼南路');await save();
 await click('overview');await click('addDay');await click('daySetup');await click('dropDay');await click('confirm');await check('plan().days.length');
 await p.goto(require('url').pathToFileURL(process.cwd()+'/build/offline.html').href);
 await check('current.title');await check('plan().entries.at(-1).amount');
 await click('ledger');await snap('offline');
 console.log('end',errors);
 } catch(e){console.error(e.message.slice(0,1500));console.log((await p.locator('body').innerText()).slice(-550));process.exitCode=1}finally{await browser.close()}
};QA(+process.argv[2]||375)
