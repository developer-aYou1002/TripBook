// Run node pwa/build.mjs then node tests/pwa-registration.cjs [--chromium].
// All HTTPS traffic is intercepted and routed to the disposable local test DB.
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {randomBytes}=require('node:crypto');
const assert=require('node:assert/strict');
const path=require('node:path');
const {invite}=require('./pwa-login.cjs');
const origin='https://trip.example.invalid:43300',entry=origin+'/',chrome=process.argv.includes('--chromium');
const password=randomBytes(18).toString('hex');
const press=(p,name)=>p.locator('#tb-sync').getByRole('button',{name,exact:true}).click();
const input=(p,name)=>p.locator('#tb-sync').getByLabel(name,{exact:true});
const code=p=>input(p,'注册邀请码');
const identify=async(p,name)=>{
  await input(p,'用户名').fill(name);
  await input(p,'密码').fill(password);
  await input(p,'确认密码').fill(password);
};
const ready=async p=>p.waitForFunction(()=>window.TripSync&&!document.querySelector('#tb-sync'));
const proof=async(p,name)=>{
  if(!chrome&&process.env.TRIPBOOK_UI_PROOF)
    await p.screenshot({animations:'disabled',path:path.join(process.env.TRIPBOOK_UI_PROOF,name+'.png')});
};
async function main(){
  const proc=spawn(process.execPath,['pwa/serve.mjs'],{env:{...process.env,
    PORT:'0',TRIPBOOK_ADMIN:randomBytes(32).toString('hex'),TRIPBOOK_TEST_INVITE:invite}});
  let browser;
  const errors=[];
  try{
    const [line]=await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('Preview failed')})]);
    const backend=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    browser=chrome?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
    async function launch(url,android=false){
      const context=await browser.newContext({...devices[android?'Pixel 7':'iPhone 13'],deviceScaleFactor:1,
        viewport:{width:390,height:844},serviceWorkers:'block'});
      await context.addInitScript(()=>{
        Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>{throw Error('Isolated')}}});
        Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}});
      });
      const p=await context.newPage();p.setDefaultTimeout(11000);
      p.attempts=0;
      p.on('pageerror',e=>errors.push(e.name));
      await context.route('**/*',async route=>{
        const req=route.request(),u=new URL(req.url());
        if(u.origin!==origin||u.hash||u.username||u.password||u.search){
          errors.push('foreign or leaking request');return route.abort();
        }
        const headers={};
        for(const h of ['authorization','content-type'])if(req.headers()[h])headers[h]=req.headers()[h];
        if(u.pathname==='/v1/auth/register'&&!req.postDataJSON().probe)p.attempts++;
        const response=await fetch(backend+u.pathname,{method:req.method(),headers,body:req.postDataBuffer(),redirect:'error'});
        const out=Object.fromEntries(response.headers);
        for(const h of ['content-encoding','content-length','connection','transfer-encoding'])delete out[h];
        await route.fulfill({status:response.status,headers:out,body:Buffer.from(await response.arrayBuffer())});
      });
      await p.goto(url);
      return p;
    }
    const admin=await launch(entry);
    await press(admin,'注册');await identify(admin,'测试管理员');
    await code(admin).fill(invite);await press(admin,'注册并登录');
    await press(admin,'我已保存，继续');await ready(admin);
    await admin.locator('[data-a="files"]').click();await admin.locator('[data-a="webcodes"]').click();
    await press(admin,'生成注册邀请码');
    const short=await admin.locator('.ts-ticket code').textContent();
    const raw=short.replaceAll('-','');
    const link=entry+'#register='+raw;
    await proof(admin,'iphone-provider');
    await press(admin,'复制注册链接');
    const copied=await admin.evaluate(()=>window.copied);
    assert.ok(copied===link);
    await press(admin,'复制注册邀请码');
    assert.ok(await admin.evaluate(value=>window.copied===value,short));
    await press(admin,'完成');await press(admin,'关闭');
    console.log('OK Admin copies registration link and code independently');
    const guest=await launch(copied);
    await code(guest).waitFor();
    assert.equal(guest.url(),entry);
    assert.ok(await code(guest).inputValue()===raw);
    assert.equal(guest.attempts,0);
    await proof(guest,'iphone-register');
    await guest.setViewportSize({width:320,height:650});
    assert.ok(await guest.evaluate(()=>{const sheet=document.querySelector('.ts-sheet');return sheet.scrollWidth<=sheet.clientWidth+1}));
    await press(guest,'检查注册连接');
    await guest.getByText(/连接正常/).first().waitFor();
    assert.equal(guest.attempts,0);
    await press(guest,'登录');await press(guest,'注册');assert.ok(await code(guest).inputValue()===raw);
    const droid=await launch(copied,true);
    await code(droid).waitFor();
    await droid.getByRole('button',{name:'打开安卓 App'}).waitFor();
    await proof(droid,'android-browser');
    await press(droid,'复制注册链接');
    assert.ok(await droid.evaluate(value=>window.copied===value,copied));
    const another=entry+'#register='+'2'.repeat(20);
    await code(droid).fill(another);
    await press(droid,'复制注册链接');
    assert.ok(await droid.evaluate(value=>window.copied===value,another));
    await input(droid,'用户名').fill('原表单');
    await droid.goto(copied);await droid.getByText(/已收到新邀请/).waitFor();
    assert.equal(await input(droid,'用户名').inputValue(),'原表单');
    await press(droid,'使用新邀请');
    assert.equal(await input(droid,'用户名').inputValue(),'');
    assert.ok(await code(droid).inputValue()===raw);
    assert.equal(droid.attempts,0);
    assert.ok(await droid.evaluate(value=>!JSON.stringify(localStorage).includes(value)&&
      !JSON.stringify(sessionStorage).includes(value)&&!window.cleanWebTemplate.includes(value),raw));
    await droid.reload();await input(droid,'用户名').waitFor();
    assert.equal(await code(droid).count(),0);
    await droid.goto(copied+'X');
    await droid.getByText(/注册链接不完整/).first().waitFor();
    assert.equal(droid.url(),entry);
    await press(droid,'注册');await identify(droid,'未注册用户');
    await code(droid).fill(copied.replace('43300','43301'));
    await press(droid,'注册并登录');await droid.getByText(/仅接受本站/).waitFor();
    assert.equal(droid.attempts,0);
    await code(droid).fill(copied);
    assert.ok(await code(droid).inputValue()===raw);
    console.log('OK Direct links, Android handoff, same-site paste, stale or malformed links and no hidden registration');
    await identify(guest,'受邀旅人');await press(guest,'注册并登录');
    await press(guest,'我已保存，继续');await ready(guest);
    assert.equal(guest.attempts,1);
    const unchanged=async()=>{
      assert.equal(guest.url(),entry);
      assert.ok(await guest.evaluate(value=>window.TripSync.profile().username==='受邀旅人'&&
        !document.body.innerText.includes(value)&&PWAStore.keys().every(k=>!PWAStore.getItem(k).includes(value)),raw));
    };
    await unchanged();
    await guest.goto(copied);await guest.waitForFunction(()=>!location.hash);await unchanged();
    await guest.reload();await ready(guest);await unchanged();
    assert.equal(guest.attempts,1);
    await press(droid,'注册并登录');
    await droid.getByText(/注册邀请码无效/).first().waitFor();
    assert.equal(droid.attempts,1);
    assert.deepEqual(errors,[]);
    console.log('OK',chrome?'Chromium':'WebKit','real redemption, active login retained and reused code rejected');
  }finally{await browser?.close();proc.kill()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
