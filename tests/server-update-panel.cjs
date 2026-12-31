// node tests/server-update-panel.cjs [--chromium] · all HTTP requests are intercepted.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {webkit,chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const chrome=process.argv.includes('--chromium');
const base='http://127.0.0.1:3001/';
const current='3.14.1',next='3.14.2',token='t'.repeat(43);
const fixture={
  service:'tripbook-windows',running:true,version:current,origin:'https://sample.test.nyat.app:42000',
  backup:{created:new Date().toISOString(),file:'demo.tbk',counts:{accounts:2,rooms:1,backups:2,registration_codes:1},journal:{rooms:1,events:4}},
  ai:{revision:'test',warnings:[],limits:{threshold:80,deepseek:24,amap:12,monthlyDeepseek:300,weather:60,places:90,lbs:60},
      usage:{day:'2026-12-31',month:'2026-12',todayDeepseek:2,todayAmap:3,deepseek:6,amap:5,tokens:300,weather:2,places:1,lbs:2}}
};
const assets={'/':'deploy/windows-server/panel.html','/panel.js':'deploy/windows-server/panel.js','/qr.js':'pwa/qr.js'};
(async()=>{
  const browser=chrome?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
  const p=await browser.newPage({viewport:{width:1080,height:840}});
  const errors=[],requests=[];
  const capture=async name=>{
    if(!process.env.TRIPBOOK_PANEL_SHOTS)return;
    const {x,y,width,height}=await p.locator('#updates').boundingBox();
    await p.screenshot({path:join(process.env.TRIPBOOK_PANEL_SHOTS,'panel-'+name+'.png'),
      clip:{x:x-10,y:0,width:width+20,height:y+height+10}});
  };
  try{
    p.setDefaultTimeout(9000);
    p.on('pageerror',e=>errors.push(e.message));
    let offline=false,expired=false,stale=false;
    const state=(phase,message='')=>fixture.update={phase,version:next,
      checkedAt:['idle','success','rollback'].includes(phase)?'':new Date().toISOString(),progress:42,message};
    state('idle');
    await p.route('**/*',async route=>{
      const req=route.request(),path=new URL(req.url()).pathname,h=req.headers();
      if(!req.url().startsWith(base)){errors.push('unexpected origin');return route.abort()}
      if(Object.hasOwn(assets,path))return route.fulfill({contentType:path==='/'?'text/html; charset=utf-8':'text/javascript',body:readFileSync(assets[path])});
      if(path==='/favicon.ico')return route.fulfill({status:204});
      if(h.authorization!=='Bearer '+token||req.url().includes(token))errors.push('wrong token handling');
      if(expired)return route.fulfill({status:403});
      requests.push(path);
      if(path==='/status'){
        if(offline)return route.abort('connectionrefused');
        return route.fulfill({json:fixture});
      }
      if(req.method()!=='POST')errors.push('wrong method');
      if(path==='/update/check')return route.fulfill({status:202,json:{update:state('checking')}});
      if(path==='/update/install'){
        if(h['x-tripbook-version']!==next)errors.push('wrong candidate');
        if(stale)return route.fulfill({status:409,json:{error:'版本已变化，请重新检查。'}});
        return route.fulfill({status:202,json:{update:state('downloading')}});
      }
      if(path==='/backup')return route.fulfill({json:fixture});
      errors.push('unexpected endpoint '+path);return route.abort();
    });
    const press=id=>p.locator('#'+id).click();
    const status=label=>p.locator('#updateState').filter({hasText:label}).waitFor();
    const count=path=>requests.filter(x=>x===path).length;
    await p.goto(base+'#control='+token);
    await status('待检查');
    state('available');
    await status('可更新至 '+next);
    assert.equal(count('/update/install'),0);
    assert.equal(p.url(),base);
    await capture('available');
    await p.setViewportSize({width:350,height:780});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
    await p.setViewportSize({width:1080,height:840});
    await press('updateInstall');
    await status('42%');
    assert.equal(await p.locator('#updateMeter').evaluate(m=>m.value),42);
    await capture('progress');
    for(const id of ['backup','exit','updateInstall','updateCheck'])assert.ok(await p.locator('#'+id).isDisabled());
    await p.evaluate(()=>document.getElementById('updateInstall').click());
    state('backup');await status('备份');
    state('restarting');await status('重启');
    offline=true;await status('重连');
    fixture.version=next;fixture.backup.file='updated.tbk';
    state('success','已完成更新，原账号和旅行数据核对通过。');offline=false;
    await status('更新成功');
    assert.equal(await p.locator('#version').textContent(),next);
    assert.equal(await p.locator('#path').textContent(),'updated.tbk');
    assert.equal(count('/update/install'),1);
    await capture('success');
    await press('updateOpen');
    await p.locator('#updateCheck:visible').waitFor();
    assert.equal(p.url(),base);
    assert.ok(await p.locator('#updateInstall').isHidden());
    await press('backup');assert.equal(count('/backup'),1);
    console.log('PASS detection, version pin, backup, restart, reconnect, current panel & single POST');

    fixture.version=current;state('available');
    await p.goto(base+'?test=retry#control='+token);
    await status('可更新至');
    stale=true;await press('updateInstall');await status('未完成');
    assert.match(await p.locator('#updateNote').textContent(),/版本已变化/);
    assert.ok(await p.locator('#updateInstall').isHidden());
    stale=false;await press('updateCheck');await status('正在检查');
    state('available');await status('可更新至');await press('updateInstall');await status('42%');
    state('rollback','新版启动或数据核对失败，已重新启动原版。请检查磁盘和发布说明。');await status('已回退');
    await capture('rollback');
    assert.ok(await p.locator('#backup').isEnabled());
    assert.equal(await p.locator('#version').textContent(),current);
    await press('updateCheck');state('current');await status('已是最新版');
    assert.ok(await p.locator('#updateInstall').isHidden());
    await press('limitTitle');await p.locator('#limit-deepseek').fill('50');
    state('available');
    await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await status('可更新至');
    assert.equal(await p.locator('#limit-deepseek').inputValue(),'50');
    await press('limitsCancel');
    expired=true;await press('updateCheck');await status('连接中断');
    assert.match(await p.locator('#updateNote').textContent(),/打开管理页/);
    assert.equal(count('/update/install'),3);
    assert.deepEqual(errors,[]);
    console.log('PASS stale release, rollback, latest release, expired token',chrome?'Chromium':'WebKit');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
