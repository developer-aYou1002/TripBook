// Run node pwa/build.mjs && node tests/pwa-scan.cjs [--chromium].
// Real QR pixels in a synthetic camera stream. Fixtures and database are temporary.
const {signup,invite}=require('./pwa-login.cjs');
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {spawn}=require('node:child_process'),{randomBytes}=require('node:crypto');
const {once}=require('node:events'),assert=require('node:assert/strict');
async function main(){
 const admin=randomBytes(32).toString('hex');
 const proc=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,PORT:0,TRIPBOOK_TEST_INVITE:invite,TRIPBOOK_ADMIN:admin}});
 let browser;
 try{
   const [line]=await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('Preview failed')})]);
   const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
   browser=process.argv.includes('--chromium')?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
   const errors=[];let joins=0,external=0;
   const page=async()=>{
     const p=await browser.newPage({...devices['iPhone 13'],viewport:{width:320,height:698},deviceScaleFactor:1});
     p.setDefaultTimeout(8000);
     p.on('pageerror',e=>errors.push(e.name));
     p.on('request',r=>{
       if(r.url()===url+'v1/join')joins++;
       if(/^https?:/.test(r.url())&&!r.url().startsWith(url))external++;
     });
     await p.addInitScript(()=>{
       window.videoTracks=[];window.requests=0;
       Object.defineProperty(navigator,'clipboard',{value:{readText:async()=>window.clipboardText||''}});
       Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async opts=>{
         ++window.requests;
         if(opts.audio!==false||!window.camera)throw new DOMException('Denied','NotAllowedError');
         const canvas=document.createElement('canvas'),pen=canvas.getContext('2d');
         canvas.width=canvas.height=480;
         const image=new Image();image.src=window.camera;await image.decode();
         const stream=canvas.captureStream(10),track=stream.getVideoTracks()[0];
         window.videoTracks.push(track);
         const frame=()=>{pen.fillStyle='#fff';pen.fillRect(0,0,480,480);pen.drawImage(image,60,60,360,360)};
         frame();const timer=setInterval(()=>track.readyState==='ended'?clearInterval(timer):frame(),65);
         if(window.delayed)await new Promise(resolve=>window.releaseCamera=resolve);
         return stream;
       }}});
     });
     await p.goto(url);await signup(p);await p.waitForFunction(()=>window.TripSync&&navigator.serviceWorker.controller);
     return p;
   };
   const a=await page(),g=await page();
   const click=(p,act)=>p.locator('[data-a="'+act+'"]').first().click();
   const panel=(p,name)=>p.locator('#tb-sync').getByRole('button',{name,exact:true}).click();
   const scan=()=>click(g,'scanInvite');
   const upload=async buffer=>{
     const [picker]=await Promise.all([g.waitForEvent('filechooser'),g.click('.scan-album')]);
     await picker.setFiles({name:'sample.png',mimeType:'image/png',buffer});
   };
   const shortcut=(p,label)=>p.locator('.web-companions').getByRole('button',{name:label,exact:true}).click();
   const home=async p=>{await p.goto(url);await p.waitForFunction(()=>window.TripSync)};
   const share=async(first,title)=>{
     await shortcut(a,'发起共享');
     await a.locator('#tb-sync .ts-card h2').waitFor();
     assert.equal(await a.locator('#tb-sync .ts-card h2').innerText(),title);
     assert.equal(await a.locator('#tb-sync select').count(),0);
     assert.equal(await a.locator('#tb-sync input[type=password]').count(),0);
     await panel(a,'确认并共享');await a.locator('#tb-sync').getByText('邀请同行人',{exact:true}).waitFor();
     await panel(a,'关闭');await shortcut(a,'邀请同行人');
     await a.locator('.ts-ticket svg').waitFor();
     await a.waitForTimeout(230);
     const frame=await a.locator('.ts-ticket svg').screenshot();
     const photo=await a.screenshot();
     await panel(a,'关闭');return {frame,photo};
   };
   assert.equal(await g.evaluate(()=>window.requests),0);
   await scan();await g.getByText(/未获相机权限/).waitFor();
   await g.click('.scan-manual');await g.locator('#tb-sync').getByText('凭码加入',{exact:true}).waitFor();
   await panel(g,'关闭');
   await g.evaluate(()=>{window.clipboardText=location.origin+'/join#t=AbcdEF01_abc23-90efXYZ'});
   await scan();await g.click('.scan-manual');
   await g.locator('#tb-sync').getByText('收到同行邀请',{exact:true}).waitFor();
   await panel(g,'关闭');assert.equal(joins,0);
   await g.evaluate(()=>{
     const qr=window.tripInviteQr('https://other.invalid/join#t=AbcdEF01_abc23-90efXYZ');
     qr.id='foreign';document.body.prepend(qr);
   });
   const foreign=await g.locator('#foreign').screenshot();await g.evaluate(()=>document.querySelector('#foreign').remove());
   await scan();await upload(foreign);await g.getByText(/不是本站/).waitFor();
   assert.equal(joins,0);await g.click('.scan-close');
   await click(a,'files');await click(a,'webSettings');await click(a,'example');await click(a,'confirm');
   const id=await a.evaluate(()=>portfolio().find(t=>t.kind==='custom').id);
   await click(a,'open:'+id);
   const {photo}=await share(true,'周末漫游 · 双人示例');
   await scan();await upload(photo);
   await g.locator('#tb-sync').getByText('收到同行邀请',{exact:true}).waitFor();
   assert.equal(joins,0);await panel(g,'加入旅行');await g.getByText(/已加入「周末漫游/).waitFor();await panel(g,'关闭');
   assert.equal(joins,1);
   const member=await g.evaluate(()=>portfolio().find(t=>t.kind==='custom').id);
   await click(g,'open:'+member);await shortcut(g,'管理共享');
   assert.equal(await g.locator('#tb-sync').getByText('邀请同行人',{exact:true}).count(),0);
   await panel(g,'关闭');await click(g,'home');
   await home(a);await click(a,'open:nanao');await a.waitForURL('**/nanao.html*');
   const {frame}=await share(false,'汕头 · 南澳岛');
   await g.evaluate(b=>{window.delayed=true;window.camera='data:image/png;base64,'+b},frame.toString('base64'));
   await scan();await g.waitForFunction(()=>!!window.releaseCamera);
   await g.click('.scan-close');await g.evaluate(()=>{window.delayed=false;window.releaseCamera()});
   await g.waitForFunction(()=>window.videoTracks.at(-1).readyState==='ended');
   assert.equal(joins,1);

   await scan();
   await g.locator('#tb-sync').getByText('收到同行邀请',{exact:true}).waitFor();
   assert.equal(joins,1);
   assert.equal(await g.evaluate(()=>window.videoTracks.at(-1).readyState),'ended');
   await panel(g,'加入旅行');await g.getByText(/已加入「汕头/).waitFor();await panel(g,'关闭');
   assert.equal(joins,2);
   const island=await g.evaluate(()=>portfolio().find(t=>t.kind==='nanao'&&t.id!=='nanao').id);
   await click(g,'open:'+island);await g.waitForURL('**/nanao.html*');await shortcut(g,'管理共享');
   await g.getByRole('button',{name:'退出共享',exact:true}).waitFor();
   assert.equal(external,0);assert.deepEqual(errors,[]);
   console.log('OK · custom & island locked sharing, owner QR, member management, denied camera, paste, foreign image refused, screenshot and virtual camera, explicit confirmation, stream stopped');
 }finally{await browser?.close();proc.kill()}
}
main().catch(e=>{console.error(e.name,e.message.slice(0,320),e.stack.split('\n').filter(s=>s.includes('pwa-scan.cjs')));process.exitCode=1});
