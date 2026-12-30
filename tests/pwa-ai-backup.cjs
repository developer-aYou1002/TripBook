// node pwa/build.mjs && node tests/pwa-ai-backup.cjs [--chromium]
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {spawn}=require('node:child_process'),{randomBytes}=require('node:crypto'),fs=require('node:fs');
const {once}=require('node:events'),assert=require('node:assert/strict');
(async()=>{
 const ticket=randomBytes(10).toString('hex').toUpperCase();
 const proc=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,PORT:0,TRIPBOOK_TEST_INVITE:ticket,TRIPBOOK_ADMIN:randomBytes(32).toString('hex')}});
 const errors=[];
 let browser;
 try{
   const [line]=await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('Preview failed')})]);
   const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
   browser=process.argv.includes('--chromium')?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
   const p=await browser.newPage({...devices['iPhone 13'],serviceWorkers:'block',deviceScaleFactor:1});
   p.setDefaultTimeout(5600);
   p.on('pageerror',e=>errors.push(e.message));
   p.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))errors.push('external request')});
   const press=name=>p.locator('#tb-sync').getByRole('button',{name,exact:true}).click();
   const go=a=>p.locator('[data-a="'+a+'"]').first().click();
   const save=async action=>{
     await go('files');await go('webStorage');await go('webExport');
     const [download]=await Promise.all([p.waitForEvent('download'),go(action)]);
     return JSON.parse(fs.readFileSync(await download.path(),'utf8'));
   };
   const include=p.locator('#webRestoreChats'),confirm=p.locator('#sheet [data-a=confirm]');
   const travel=p.locator('#webRestoreTrips input');
   const open=async data=>{
     await go('files');await go('webStorage');
     const [file]=await Promise.all([p.waitForEvent('filechooser'),go('import')]);
     await file.setFiles({name:'trip.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
     await p.locator('#webRestoreTrips').waitFor({state:'attached'});
     assert(await p.evaluate(()=>document.querySelector('#sheet').scrollWidth<=innerWidth));
   };
   const read=()=>p.evaluate(()=>JSON.parse(PWAStore.getItem('@ai-chats')));
   const importNow=async()=>{
     await confirm.click();
     await p.waitForFunction(()=>!document.querySelector('#sheet[open]'));
   };
   await p.goto(url);await press('注册');
   const pass=randomBytes(12).toString('hex');
   for(const [field,value] of [['用户名','南澳同游'],['密码',pass],['确认密码',pass],['注册邀请码',ticket]])
     await p.locator('#tb-sync').getByLabel(field,{exact:true}).fill(value);
   await press('注册并登录');await press('我已保存，继续');
   await p.waitForFunction(()=>window.TripSync&&window.PWAStore);
   await go('files');await go('webSettings');await go('example');await go('confirm');
   const ids=await p.evaluate(async()=>{
     const ids=portfolio().map(t=>t.id);
     const scopes=['general','nanao/A','nanao/B',portfolio().find(t=>t.kind==='custom').id+'/0','removed/0'];
     const rows=scopes.map((scope,i)=>({id:'old-'+i,label:'标签',title:'对话 '+i,scope,updated:Date.now(),token:'not-for-export',
       lines:[{role:'user',body:'sk-123456789012345678',apiKey:'not-for-export'},{role:'assistant',body:'行程建议'}]}));
     PWAStore.setItem('@ai-chats',JSON.stringify(rows));await PWAStore.flush();
     return ids;
   });
   const existing=await read();
   const basic=await save('webExportTrips');
   assert.equal(basic.pwaChats,undefined);
   assert.equal(Object.keys(basic.values).length,2);
   const backup=await save('webExportChats');
   assert.deepEqual(backup.values,basic.values);
   assert.equal(backup.pwaChats.threads.length,4);
   assert(!/not-for-export|sk-123456|removed\/0/.test(JSON.stringify(backup)));
   await open(backup);
   assert(!await include.isChecked());
   await importNow();
   assert.deepEqual(await read(),existing);
   await open(backup);
   await travel.nth(ids.indexOf('nanao')).uncheck();
   await include.check();
   await importNow();
   const rows=await read();
   assert.deepEqual(rows.slice(0,existing.length),existing);
   assert.equal(rows.length,existing.length+2);
   assert.equal(rows.at(-2).scope,'general');
   const [copy,slot]=rows.at(-1).scope.split('/');
   assert.equal(slot,'0');
   assert(!ids.includes(copy));
   assert(await p.evaluate(id=>allTrips.get(id).kind==='custom',copy));
   await open(backup);await travel.nth(ids.findIndex(id=>id!=='nanao')).uncheck();
   await include.check();await importNow();
   const island=(await read()).slice(-2);
   assert(island[0].scope.endsWith('/A')&&island[1].scope.endsWith('/B'));
   assert.notEqual(island[0].scope,'nanao/A');
   assert.equal(island[0].scope.split('/')[0],island[1].scope.split('/')[0]);
   await p.reload();await p.waitForFunction(()=>window.TripSync&&window.PWAStore);
   const before=await read();
   const only={...backup,values:{}};
   await open(only);
   assert(await confirm.isDisabled());await include.check();await importNow();
   assert.equal((await read()).length,before.length+1);
   assert.equal((await read()).at(-1).scope,'general');
   const many={...backup,pwaChats:{version:1,threads:Array(40).fill(backup.pwaChats.threads[0])}};
   const prior=await read(),size=await p.evaluate(()=>allTrips.size);
   await open(many);await include.check();await confirm.click();
   await p.locator('#formError').filter({hasText:'上限'}).waitFor();
   assert.deepEqual(await read(),prior);
   assert.equal(await p.evaluate(()=>allTrips.size),size);
   await include.uncheck();await importNow();
   assert.deepEqual(await read(),prior);
   assert.equal(await p.evaluate(()=>allTrips.size),size+2);
   assert.deepEqual(errors,[]);
   console.log('PWA AI JSON backup OK · opt-in / only trips / free chat / new IDs / both island plans / cap rollback / no key fields');
 }finally{await browser?.close();proc.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
