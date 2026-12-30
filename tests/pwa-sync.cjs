// node build.mjs && node tests/pwa-sync.cjs
// To exercise the actual PWA with its IndexedDB mirror and worker, run:
// node pwa/build.mjs && node tests/pwa-sync.cjs --built
// For the Neon API on a throwaway, in-memory PostgreSQL instance, use Node 24:
// npm ci --prefix neon && node pwa/build.mjs && node tests/pwa-sync.cjs --neon
// Two isolated mobile browser profiles; one local TripBook protocol server.
// Only test data. Never use a deployed database or production credentials.
const {webkit,chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {execFileSync,spawn}=require('node:child_process'),{randomBytes,createHash}=require('node:crypto');
const http=require('node:http'),os=require('node:os'),{once}=require('node:events');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tripbook-sync-'));
const admin=randomBytes(32).toString('hex');
const button=(p,name)=>p.locator('#tb-sync').getByRole('button',{name,exact:true});
const {signup,invite}=require('./pwa-login.cjs');
const neon=process.argv.includes('--neon')||process.argv.includes('--built');
const built=neon||process.argv.includes('--built');
const release=built?JSON.parse(read('build/pwa-assets.json')).build:'';
const script=read('pwa/sync.js'),css=read('pwa/sync.css');
const hash=createHash('sha256').update(script).digest('base64');
const pages=new Map(['index.html','nanao.html'].map(file=>{
  if(built)return ['/'+file,read('build/pwa/'+file)];
  let doc=read('android/assets/'+file).replace("connect-src 'none'","connect-src 'self'")
    .replace("script-src ","script-src 'sha256-"+hash+"' ")
    .replace('</head>',()=>'<style>'+css+'</style></head>');
  const at=doc.lastIndexOf('</body>');
  return ['/'+file,doc.slice(0,at)+'<script>'+script+'</script>'+doc.slice(at)];
}));
async function test(){
 let server,proc,browser,pool;
 const errors=[];
 let joinRequests=0;
 try{
   let port,api;
   if(neon){
     const {createApi}=await import('../neon/index.ts');
     const {createTestPool}=await import('../neon/test-pool.ts');
     pool=await createTestPool();
     const {digest,random}=await import('../neon/protocol.ts');
     const client=await pool.connect();
     try{await client.query("INSERT INTO tripbook.registration_codes(id,digest,expires,remaining,grants_admin) VALUES($1,$2,clock_timestamp()+interval '1 day',2,false)",[random(),digest(invite)])}
     finally{client.release()}
     api=createApi(pool);
   }else{
     const binary=path.join(tmp,'tripbook-server');
     execFileSync('go',['build','-o',binary,'.'],{cwd:path.join(root,'server')});
     const hold=http.createServer().listen(0,'127.0.0.1');await once(hold,'listening');
     port=hold.address().port;hold.close();await once(hold,'close');
     proc=spawn(binary,[],{cwd:tmp,env:{TRIPBOOK_ADMIN:admin,TRIPBOOK_PORT:String(port)}});
     await Promise.race([once(proc.stderr,'data'),once(proc,'exit').then(()=>{throw Error('server failed')})]);
   }
   server=http.createServer(async(req,res)=>{
     const u=new URL(req.url,'http://127.0.0.1');
     if(u.pathname==='/v1/join')joinRequests++;
     if(u.pathname==='/join'||u.pathname==='/join/')u.pathname='/index.html';
     if(built&&!u.pathname.startsWith('/v1/'))res.setHeader('X-TripBook-Build',release);
     if(u.pathname.startsWith('/v1/')){
       if(api){
         const chunks=[];
         for await(const chunk of req)chunks.push(chunk);
         const request=new Request('https://tripbook.invalid'+req.url,{
           method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined
         });
         const result=await api.fetch(request);
         res.writeHead(result.status,Object.fromEntries(result.headers));
         res.end(Buffer.from(await result.arrayBuffer()));return;
       }
       const f=http.request({hostname:'127.0.0.1',port,path:req.url,method:req.method,headers:req.headers},
         r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res)});
       f.on('error',()=>res.end());req.pipe(f);
     }else if(built&&/^\/(sw\.js|manifest\.webmanifest|icon-(180|192|512)\.png)$/.test(u.pathname)){
       const mime=u.pathname.endsWith('.js')?'text/javascript':u.pathname.endsWith('.png')?'image/png':'application/manifest+json';
       res.writeHead(200,{'Content-Type':mime});res.end(fs.readFileSync(path.join(root,'build/pwa',u.pathname)));
     }else if(pages.has(u.pathname)||u.pathname==='/'){
       res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(pages.get(u.pathname==='/'?'/index.html':u.pathname));
     }else{res.writeHead(404);res.end()}
   }).listen(0,'127.0.0.1');
   await once(server,'listening');
   console.log('PWA sync · '+(neon?'Neon API / PGlite':'Go / SQLite'));
   const url='http://127.0.0.1:'+server.address().port;
   browser=process.env.BROWSER==='chromium'
     ?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE})
     :await webkit.launch();
   const open=async p=>{
      if(built)await p.locator('.web-sync').first().click();
      else await p.evaluate(()=>window.TripSync.open());
      await button(p,'关闭').waitFor();
      await p.waitForFunction(()=>!document.querySelector('#tb-sync[aria-busy]'))};
   const click=async(p,name)=>{
      await button(p,name).click();
      await p.waitForFunction(()=>!document.querySelector('#tb-sync[aria-busy]'));
   };
   const create=async()=>{
     const p=await browser.newPage({viewport:{width:375,height:805},isMobile:true});
     // Local stubs prevent tests from ever writing the real system clipboard
     // or launching a native Share sheet.
     await p.addInitScript(()=>{
       Object.defineProperty(navigator,'clipboard',{value:{
         writeText:async value=>{window.testClipboard=value},
         readText:async()=>window.testClipboard||''
       }});
       Object.defineProperty(navigator,'share',{value:async value=>{window.testShare=value}});
     });
     p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4000);
     await p.goto(url+'/index.html');if(built)await signup(p);await p.waitForFunction(()=>!!window.TripSync);return p;
   };
   const owner=await create(),guest=await create();
   const vaultCheck=()=>owner.evaluate(async secret=>{
     const db=await new Promise((resolve,reject)=>{
       const r=indexedDB.open('tripbook-creator-v1');
       r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
     });
     const data=await new Promise((resolve,reject)=>{
       const r=db.transaction('private').objectStore('private').get('creator');
       r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
     });
     db.close();
     return !data?'absent':data.key?.extractable===false&&data.key?.algorithm?.name==='AES-GCM'
       &&data.iv?.byteLength===12&&data.box?.byteLength===secret.length+16
       &&!JSON.stringify(data).includes(secret)&&!new TextDecoder().decode(data.box).includes(secret)
       ?'sealed':'unexpected';
   },admin);
   const setup=async(id)=>{
     const first=id==='custom1';
     await open(owner);await click(owner,'发起共享');
     await owner.locator('#tb-sync select').selectOption(id);
     const password=owner.locator('#tb-sync input[type="password"]');
     if(built){
       assert.equal(await password.count(),0);
       if(first)await owner.locator('#tb-sync input').first().fill('我的旅行手机');
       else assert.equal(await owner.locator('#tb-sync input').first().inputValue(),'我的旅行手机');
     }else if(first){
       await owner.locator('#tb-sync input').first().fill('我的旅行手机');
       await password.fill('x'.repeat(64));await click(owner,'确认并共享');
       assert.equal(await vaultCheck(),'absent');
       await password.fill(admin);
     }else{
       assert.equal(await password.count(),0);
       assert.equal(await owner.locator('#tb-sync input').first().inputValue(),'我的旅行手机');
       await click(owner,'更换密钥');await password.fill('x'.repeat(64));await click(owner,'确认并共享');
       await click(owner,'‹ 返回');await click(owner,'发起共享');
       await owner.locator('#tb-sync select').selectOption(id);
       assert.equal(await password.count(),0);
     }
     await click(owner,'确认并共享');
     assert.equal(await vaultCheck(),built?'absent':'sealed');
     await click(owner,'邀请同行人');
     const code=await owner.locator('#tb-sync .ts-ticket code').textContent();
     assert.equal(code.length,22);
     if(built)assert.equal(await owner.locator('#tb-sync .ts-ticket svg').count(),1);
     await click(owner,'复制邀请链接');
     const link=await owner.evaluate(()=>window.testClipboard);
     assert.ok(link===url+'/join#t='+code);
     await click(owner,'分享邀请');
     assert.ok(await owner.evaluate(()=>window.testShare.url===window.testClipboard));
     await click(owner,'复制邀请码');
     assert.ok(await owner.evaluate(()=>window.testClipboard)===code);
     await click(owner,'关闭');
     const before=joinRequests;
     if(built){
       if(first)await guest.goto(link);
       else await guest.evaluate(value=>{
         history.replaceState(null,'',value.replace('/join#','/join/#'));
         window.dispatchEvent(new HashChangeEvent('hashchange'));
       },link);
       await guest.locator('#tb-sync input').last().waitFor();
       assert.ok(!new URL(guest.url()).hash);
       assert.ok(!await guest.evaluate(()=>window.consumeTripInvite()));
       assert.equal(await guest.locator('#tb-sync input').count(),1);
       assert.equal(await guest.locator('#tb-sync').innerText().then(t=>t.includes(code)),false);
       const joinBox=await button(guest,'加入旅行').boundingBox();
       assert.ok(joinBox.y+joinBox.height<=guest.viewportSize().height);
       assert.equal(await guest.locator('#tb-sync .ts-source small').textContent(),url);
       await click(guest,'复制邀请到主屏幕版');
       assert.ok(await guest.evaluate(()=>window.testClipboard)===link);
       if(first){
         await click(guest,'关闭');await open(guest);await click(guest,'凭码加入');
         await guest.locator('#tb-sync input').last().fill('https://another.invalid/join#t='+code);
         await click(guest,'加入旅行');
         assert.match(await guest.locator('#tb-sync [role=status]').innerText(),/本站/);
         await click(guest,'粘贴邀请');
         assert.ok(await guest.locator('#tb-sync input').last().inputValue()===code);
       }else{
         assert.equal(await guest.locator('#tb-sync input').first().inputValue(),'旅伴手机');
       }
     }else{await open(guest);await click(guest,'凭码加入')}
     await guest.locator('#tb-sync input').first().fill('旅伴手机');
     if(first||!built)await guest.locator('#tb-sync input').last().fill(code);
     assert.equal(joinRequests,before);
     await click(guest,'加入旅行');
     assert.equal(joinRequests,before+1);
     assert.match(await guest.locator('#tb-sync').innerText(),/已加入/);
     await click(guest,'关闭');
     return guest.evaluate(()=>[...allTrips.keys()].at(-1));
   };
   const sync=async p=>{await open(p);await click(p,'立即同步');const txt=await p.locator('#tb-sync').innerText();
      assert.doesNotMatch(txt,/服务异常|请重试|无法连接/);await click(p,'关闭');return txt};
   const edit=(p,id,title,money)=>p.evaluate(({id,title,money})=>{
     const copy=normalize(allTrips.get(id));copy.title=title;
     if(money)copy.plans[0].entries.push({id:'bill-'+money,item:'',title:'餐费',category:'food',amount:money,day:0,payer:0,memo:'同行'});
     put(normalize(copy),true);
   },{id,title,money});
   await owner.evaluate(()=>put(normalize({...sample.trip,id:'custom1'})));
   const companion=await setup('custom1');
   await owner.reload();await owner.waitForFunction(()=>!!window.TripSync);
   await open(owner);await click(owner,'管理共享');await click(owner,'暂停自动同步');await click(owner,'关闭');
   await open(guest);await click(guest,'管理共享');await click(guest,'暂停自动同步');await click(guest,'关闭');
   await edit(owner,'custom1','同行测试',10);await edit(guest,companion,'同行测试',12);
   assert.match(await sync(owner),/已上传/);assert.match(await sync(guest),/合并/);await sync(owner);
   assert.deepEqual(await owner.evaluate(()=>allTrips.get('custom1').plans[0].entries.slice(-2).map(e=>e.amount).sort()),[10,12]);
   // Both replicas are writable while the server is shut down. Conflicting
   // title and start time must not block either independent expense.
   const revise=async(p,id,title,start,amount)=>{
     await edit(p,id,title,amount);
     await p.evaluate(({id,start})=>{
       const copy=normalize(allTrips.get(id));
       copy.plans[0].days[0].start=start;
       put(copy,true);
     },{id,start});
   };
   const values=(p,id)=>p.evaluate(id=>{
     const {title,plans:[q]}=allTrips.get(id);
     return [title,q.days[0].start,...q.entries.map(e=>e.amount).sort((a,b)=>a-b)];
   },id);
   const closed=once(server,'close');server.close();server.closeAllConnections();await closed;
   await revise(owner,'custom1','山里','07:00',80);
   await revise(guest,companion,'海边','08:00',35);
   server.listen(Number(new URL(url).port),'127.0.0.1');await once(server,'listening');
   await sync(owner);await open(guest);await click(guest,'立即同步');
   const sheet=guest.locator('#tb-sync');
   const pick=async title=>sheet.locator('.ts-choice button').filter({hasText:title}).click();
   const decisions=sheet.locator('.ts-choice');
   const verifyWidth=async()=>assert.ok(await sheet.locator('.ts-sheet').evaluate(x=>x.scrollWidth<=x.clientWidth+1));
   assert.equal(await decisions.count(),2);await verifyWidth();
   assert.ok(await button(guest,'确认并同步').isDisabled());
   await click(guest,'稍后处理');await click(guest,'关闭');
   await sync(owner);
   assert.deepEqual(await values(owner,'custom1'),['山里','07:00',10,12,35,80]);
   assert.deepEqual(await values(guest,companion),['海边','08:00',10,12,35,80]);
   // Restart with a pinned revision, add another expense while unresolved.
   await guest.reload();await guest.waitForFunction(()=>!!window.TripSync);
   await edit(guest,companion,'海边',15);
   await open(guest);await click(guest,'处理冲突');
   await pick('海边');await pick('07:00');
   assert.ok(await button(guest,'确认并同步').isEnabled());
   // A newer remote edit invalidates the entire set of choices.
   await edit(owner,'custom1','山里',40);await sync(owner);
   await click(guest,'确认并同步');
   assert.match(await sheet.locator('[role=status]').innerText(),/重新比较/);
   await click(guest,'稍后处理');await click(guest,'处理冲突');
   await pick('海边');await pick('07:00');await click(guest,'确认并同步');
   assert.match(await sheet.innerText(),/已同步所选内容/);
   assert.deepEqual(await guest.evaluate(()=>[...allTrips.values()].filter(x=>x.archived&&x.syncCopy).map(x=>x.title).sort()),
     ['海边 · 同步前副本','山里 · 同行人副本'].sort());
   await click(guest,'关闭');await sync(owner);
   for(const [device,id] of [[owner,'custom1'],[guest,companion]])
     assert.deepEqual(await values(device,id),['海边','07:00',10,12,15,35,40,80]);
   const journals=await Promise.all([[owner,'custom1'],[guest,companion]].map(([p,id])=>p.evaluate(
     id=>JSON.parse(tripSync.review(id)).history,id)));
   assert.deepEqual(journals[0],journals[1]);
   assert.match(JSON.stringify(journals[0]),/处理了 2 处冲突/);
   assert.doesNotMatch(JSON.stringify(journals),/旅人[a-f0-9]{12}/);
   console.log('OK · outage, independent bills, pinned revision across reload, stale choices refused, mixed field choices and archives');
   await open(owner);await click(owner,'管理共享');await click(owner,'管理设备');await click(owner,'移除');await click(owner,'确认移除');await click(owner,'关闭');
   assert.match(await sync(guest),/失效/);
   await open(guest);await click(guest,'管理共享');await click(guest,'仅本机解绑');await click(guest,'确认解绑');await click(guest,'关闭');
   await open(owner);await click(owner,'管理共享');await click(owner,'结束共享');await click(owner,'确认结束共享');await click(owner,'关闭');
   assert.equal(await owner.evaluate(()=>JSON.stringify(localStorage)).then(s=>s.includes(admin)),false);
   console.log('OK · PWA create, join, reload, manual sync, merge, both conflict paths, revoke, forget and end');
   const island=await setup('nanao');
   if(!built){await open(owner);await click(owner,'忘记创建密钥');await click(owner,'确认忘记');await click(owner,'关闭')}
   assert.equal(await vaultCheck(),'absent');
   assert.equal(await owner.evaluate(()=>TripSync.status().count),1);
   console.log('OK · PWA private invitation, explicit redemption and encrypted creator credential');
   if(built)await guest.waitForFunction(()=>!!navigator.serviceWorker?.controller);
   await guest.context().setOffline(true);
   await guest.waitForFunction(()=>TripSync.status().offline);
   assert.match(await sync(guest),/离线/);
   await guest.context().setOffline(false);
   const islandUrl='/nanao.html?id=';
   await owner.goto(url+islandUrl+'nanao');await guest.goto(url+islandUrl+island);
   for(const p of [owner,guest])await p.waitForFunction(()=>!!window.TripSync);
   await owner.evaluate(()=>{const s=tripSync.snapshot('nanao'),t=JSON.parse(s);
     t.data.A.entries.push({id:'food1',item:'extra-food',amount:456,payer:'me',day:'01-01',memo:'午餐'});
     tripSync.apply('nanao',s,JSON.stringify(t))});
   await sync(owner);
   await guest.waitForFunction(id=>JSON.parse(tripSync.snapshot(id)).data.A.entries.length===1,island,{timeout:14500});
   await guest.reload();await guest.waitForFunction(()=>!!window.TripSync);
   assert.equal(await guest.evaluate(id=>JSON.parse(tripSync.snapshot(id)).data.A.entries[0].amount,island),456);
   await open(guest);await click(guest,'管理共享');await click(guest,'退出共享');await click(guest,'确认退出共享');await click(guest,'关闭');
   assert.equal(await guest.evaluate(()=>TripSync.status().count),0);
   assert.deepEqual(errors,[]);
   console.log('OK · PWA island auto pull, ledger persistence after reload and leave');
 }finally{
   await browser?.close();server?.close();
   await pool?.end();
   if(proc&&proc.exitCode===null){proc.kill();await once(proc,'exit')}
   fs.rmSync(tmp,{recursive:true,force:true});
 }
}
test().catch(e=>{console.error(e);process.exitCode=1});
