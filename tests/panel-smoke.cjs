// Run from the project root after node build.mjs. Requires a local Playwright WebKit installation.
// No API key, test data files or Android runtime required. All requests are intercepted.
const {webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await webkit.launch({headless:true});
 const c=await browser.newContext({viewport:{width:360,height:720}});
 const p=await c.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 try{
  await c.route('**/*',route=>route.abort());
  await c.route('http://127.0.0.1:5262/index.html',route=>route.fulfill({status:200,contentType:'text/html',body:fs.readFileSync('android/assets/index.html','utf8')}));
  await c.addInitScript(()=>{
   const store=new Map(); window.files=[];window.noise=[];window.states=[];
   window.Native={mobile:s=>{window.latest=JSON.parse(s);states.push(latest.name)},notice:s=>noise.push(s),read:id=>store.get(id),write:(id,v)=>{store.set(id,v);return true},keys:()=>JSON.stringify([...store.keys()]),remove:id=>store.delete(id),exportFile:(name,mime,body)=>files.push([name,mime,body]),exportZip:(name,body)=>files.push([name,'zip',body]),aiRequest:()=>{},aiHasKey:()=>false,folder:()=>'',backupFailed:()=>false,lastBackup:()=>''};
  });
  await p.goto('http://127.0.0.1:5262/index.html');
  const log=await p.evaluate(async()=>{
    const report=[];
    const assert=(x,n)=>{if(!x)throw Error(n+' '+JSON.stringify(report)+' '+JSON.stringify(readPanel())?.slice(0,800));report.push(n)};
    const all=children=>children?.flatMap(x=>x.children?all(x.children):[x])||[];
    const click=(label,inputs=[])=>{
      const panel=readPanel(),children=all(panel?.children);
      const b=children.find(x=>x.type==='button'&&x.label===label);
      if(!b)throw Error('missing button '+label+' '+JSON.stringify(children).slice(0,900));
      const fields=children.filter(x=>x.type==='field');
      if(fields.some(x=>!x.label.trim()))throw Error('Missing label '+JSON.stringify(fields));
      const values=Object.fromEntries(fields.map((f,i)=>[f.ref,inputs[i]??f.value]));
      mobileAction('nx:click:'+b.ref,{values});
    };
    const act=mobileAction;
    act('example');click('导入旅行');
    const t=portfolio().find(t=>t.kind==='custom');
    act('open:'+t.id);act('checks');act('ckAdd');click('添加',['充电器']);assert(plan().checks.at(-1).title==='充电器','add-check');
    const ix=plan().checks.length-1;act('ckEdit:'+ix);click('保存修改',['毛巾']);assert(plan().checks.at(-1).title==='毛巾','edit-check');
    act('ckRemove:'+ix);click('删除');assert(plan().checks.length===ix,'delete-check');
    act('day:0');act('daySetup');click('保存',['08:57']);assert(day().start==='08:57','day-time');
    act('stepMore:1');click('锁定或释放时间');click('保存',['13:14']);assert(day().items[1].lock==='13:14','lock');
    act('lock:1');click('解除锁定');assert(!day().items[1].lock,'unlock');
    const id=day().items[1].id;
    act('move:1');click('上移一位');assert(day().items[0].id===id,'offset');
    act('move:0');click('移至末尾',['1']);assert(dayIndex===1&&day().items.at(-1).id===id,'move-day');
    act('overview');act('train');click('保存',['汕头站','19:58','115']);assert(plan().station==='汕头站'&&plan().departure==='19:58'&&plan().buffer===115,'return');
    act('planOptions');click('修改方案名称');click('保存',['夏日方案']);assert(plan().title==='夏日方案','rename-plan');
    act('planOptions');click('比较各套方案');click('展开 · 路线与原始预算');assert(all(readPanel().children).some(e=>e.label.includes('第 1 天')),'compare-detail');
    click('切换');assert(current.active===1,'compare-switch');
    act('planLock:'+t.id+':1');
    assert(tripScreens('overview').locked&&tripScreens('overview').planChoices[1].selected,'pin-plan');
    act('switchPlan:0');assert(current.active===1&&current.lockedPlan===1,'guard-switch');
    if(readPanel())act('sysBack');
    act('comparePlans');assert(!all(readPanel().children).some(x=>x.label==='切换'),'locked-compare');
    act('sysBack');act('dropPlan');assert(current.plans.length===2&&!readPanel(),'guard-drop');
    act('copyPlan');click('保存',['另一路线']);
    assert(current.active===1&&current.lockedPlan===1&&current.plans[2].title==='另一路线','locked-copy');
    act('undo');act('newPlan');click('保存',['三天','3']);
    assert(current.active===1&&current.lockedPlan===1&&current.plans[2].days.length===3,'locked-add');
    act('undo');act('ledger');
    assert(tripScreens('ledger').locked&&tripScreens('ledger').planChoices.length===2,'locked-ledger');
    act('planUnlock:'+t.id);
    assert(!tripScreens('ledger').locked&&current.active===1,'unlock-preserves-selection');
    act('overview');
    act('planOptions');click('复制方案');click('保存',['副本']);assert(current.plans.length===3&&plan().entries.length===0,'clone-plan');
    act('planOptions');click('删除当前方案');click('删除方案');assert(current.plans.length===2,'drop-plan');
    act('newPlan');click('保存',['四天','4']);assert(plan().days.length===4,'custom-day-count');
    act('day:3');act('daySetup');click('删除这一天');click('确认删除');assert(plan().days.length===3,'delete-day');
    act('billBudget');click('保存',['1037.05']);assert(current.budget===1037.05,'budget');
    for(const label of ['旅行文件 · JSON','压缩旅行包 · ZIP','独立手记 · HTML']){act('export:'+current.id);click(label)}
    assert(files.length===3&&files.every(f=>T.parseImport(f[2]).title===current.title),'roundtrip-json-zip-html');
    if(!current.cover)current={...current,cover:pics[0]};act('zoom');assert(readPanel().children[0]?.type==='photo','photo');
    act('sysBack');assert(!readPanel(),'back');
    act('aiSetup');assert(all(readPanel().children).some(e=>e.type==='link'&&e.url.includes('deepseek.com')),'provider');
    await Promise.resolve();assert(!states.includes('recovery'),'no-recovery');
    return report;
  });
  assert.deepEqual(errors,[]);console.log('Native panel bridge checks passed:',log.length);
 }finally{await browser.close()}
})()
