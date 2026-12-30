// Keep the Android editor, schedule and ledger intact. Only replace the native
// file-picker, folder and navigation affordances in the installed web app.
;(()=>{
 if(standalone||window.libraryError)return;
 const island=typeof IslandHost!=='undefined', sync=window.TripSync;
 const activeId=()=>island?IslandHost.record?.id:current?.id;
 const shareIcon='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20v-1.5C2.5 12.7 15.5 12.7 15.5 18.5V20M16 5a3.4 3.4 0 0 1 0 6.5M18 14.5Q22 15 22 19"/></svg>';
 const scanIcon='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V5q0-1 1-1h4M15 4h4q1 0 1 1v4M20 15v4q0 1-1 1h-4M9 20H5q-1 0-1-1v-4M4 12h16"/></svg>';
 const collaboration=()=>sync?.status(activeId()).viewers?'只读 · 修改仅留本机':'一起排行程、记账';
 const receipts=()=>sync&&activeId()?
   '<section class="web-receipts" aria-label="全部方案的账目与记录">'+
   '<div><button type="button" data-review="status" class="web-queue"></button>'+
   '<button type="button" data-review="history">修改历史</button>'+
   '<button type="button" data-review="trash">回收站</button></div>'+
   '<button type="button" data-review="duplicates" hidden></button></section>':'';
 function showReceipts(){
   const id=activeId(),bars=document.querySelectorAll('.web-receipts');
   if(!id||!bars.length||!sync?.activity)return;
   const info=sync.activity(id);
   for(const bar of bars){
     const status=bar.querySelector('[data-review="status"]');
     status.textContent=info.label;
     status.classList.toggle('web-waiting',!!info.pending);
     const duplicate=bar.querySelector('[data-review="duplicates"]');
     duplicate.hidden=!info.duplicates;
     if(!duplicate.hidden)duplicate.textContent='疑似重复消费 '+info.duplicates+' 组 · 点此核对 ›';
     const trash=bar.querySelector('[data-review="trash"]');
     trash.textContent=info.trash?'回收站 '+info.trash:'回收站';
   }
 }
 document.addEventListener('click',e=>{
   const button=e.target.closest('.web-receipts [data-review]');
   if(button&&activeId())sync.review(activeId(),button.dataset.review);
 });
 window.addEventListener('tripbookedit',showReceipts);
 const tripBar=()=>sync&&activeId()?'<div class="web-companions">'+shareIcon+
   '<span>同行协作<small>'+collaboration()+'</small></span><button type="button" class="web-share-trip" data-a="webShareTrip">'+sync.shortcut(activeId())+'</button></div>':'';

 window.webVisit=async url=>{
   try{await PWAStore.flush();location.replace(url)}
   catch{alert('本机尚未保存，请先导出备份。')}
 };
 function syncLabel(){
   const s=sync?.status(island?IslandHost.record?.id:current?.id);
   return !s?'本机保存':s.conflicts?'处理冲突':s.offline?'离线中':s.pending?'待同步':s.paused?'已暂停':s.count?'同行同步 · '+s.count:'同行同步';
 }
 function refresh(){
   for(const item of document.querySelectorAll('.web-sync'))item.textContent=syncLabel();
   if(sync&&activeId()){
     for(const caption of document.querySelectorAll('.web-companions small'))caption.textContent=collaboration();
     for(const item of document.querySelectorAll('.web-share-trip'))item.textContent=sync.shortcut(activeId());
   }
   if(!island&&sync){
     for(const label of document.querySelectorAll('[data-web-trip]')){
       const linked=sync.status(label.dataset.webTrip);
       label.textContent=linked.waiting?(window.PWAStore.getItem('@sync:'+label.dataset.webTrip)==='review'?'待核对':'待同步'):linked.count?(linked.conflicts?'待处理冲突':linked.paused?'共享已暂停':linked.viewers?'只读':'同行共享'):'';
       label.hidden=!linked.count&&!linked.waiting;
     }
   }
   showReceipts();
   const status=document.getElementById('web-offline');
   if(status)status.textContent=window.tripOffline||'联网打开一次，等待离线缓存就绪';
 }
 window.addEventListener('tripsyncchange',refresh);
 window.addEventListener('tripoffline',refresh);
 if(island){
   if(sync){
     const share=document.createElement('button');
     share.className='web-sync';share.type='button';share.onclick=()=>sync.open();
     document.querySelector('.mast .utilities')?.prepend(share);
     document.querySelector('.plan-switch')?.insertAdjacentHTML('afterend',tripBar());
     document.querySelector('#budget .ledger-head')?.insertAdjacentHTML('afterend',receipts());
     const shortcut=document.querySelector('.web-share-trip');
     if(shortcut)shortcut.onclick=()=>sync.openTrip();
   }
   refresh();return;
 }
 const installed=navigator.standalone||matchMedia('(display-mode: standalone)').matches;
 // A travel card is an entry into the existing editor. Switching cards,
 // searching and browsing the archive never mutate a trip or its sync date.
 Object.assign(diagram,{
   cloud:'M6 18a4.5 4.5 0 0 1-1-8.9 7 7 0 0 1 13.4-.4A4.7 4.7 0 1 1 19 18H6',
   search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M15.5 15.5 21 21',
   phone:'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2M10 18h4',
   person:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2c0-7 16-7 16 0v2',
   ticket:'M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4zM15 5v3m0 3v2m0 3v3',
   note:'M4 4h16v17H4zM8 2v4m8-4v4M8 11h8M8 15h5',
   compass:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M17 7l-3 7-7 3 3-7z'
 });
 const share=()=>sync?btn('webSync',syncLabel(),'web-sync'):'';
 const scan=()=>sync&&window.tripScanner?'<button type="button" data-a="scanInvite" class="web-scan" aria-label="扫一扫">'+scanIcon+'</button>':'';
 libraryHeader=()=>'<header class="top web-home">'+mark+'<div class="web-tools">'+scan()+share()+'</div></header>';
 const overview=overviewPage,ledger=ledgerPage,originalLine=lineCard;
 ledgerPage=()=>{
   queueMicrotask(showReceipts);
   return ledger().replace('</section>',m=>m+receipts());
 };
 overviewPage=()=>overview().replace('</header>',share()+'</header>').replace('<div class="selector planBar">',m=>tripBar()+m);
 const badgeFor=t=>'<span hidden class="web-linked" data-web-trip="'+text(t.id)+'"></span>';
 lineCard=t=>originalLine(t).replace('<small>',()=>'<small>'+badgeFor(t));
 const apple=/iPhone|iPod|iPad/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 let spotlight='';
 function when(t,s){
   if(t.archived)return '已归档';
   const now=new Date(),today=T.iso(new Date(now.getTime()-now.getTimezoneOffset()*60000));
   const left=(Date.parse(t.start)-Date.parse(today))/86400000;
   return left>0?(left===1?'明天出发':left+' 天后出发'):left===0?'今天出发':left> -s.days?'旅行第 '+(1-left)+' 天':'已结束';
 }
 function ticket(t){
   const s=stats(t),image=t.cover||(t.kind==='nanao'?pics[2]:'');
   const phase=when(t,s);
   const figures=[['calendar',s.days+' 天'],['person',t.people+' 人'],['trips',s.plans+' 套方案']];
   return '<article class="pass'+(image?'':' pass-plain')+'">'+
     '<button type="button" class="pass-cover" data-a="open:'+t.id+'">'+
     (image?photoImg(image,'',''):'<span class="pass-route">'+icon('compass')+'</span>')+
     '<span class="pass-state">'+icon('time')+phase+'</span>'+
     '<span class="pass-bottom"><span class="pass-date">'+showDate(t,s.days)+'</span>'+
     '<strong>'+text(t.title)+'</strong>'+badgeFor(t)+'</span><i>'+icon('arrow')+'</i></button>'+
     ib('more:'+t.id,'more','管理旅行','pass-options')+
     '<div class="pass-facts">'+figures.map(([i,v])=>'<span>'+icon(i)+v+'</span>').join('')+'</div></article>';
 }
 const actionTile=(action,i,label)=>'<button type="button" data-a="'+action+'"><i>'+icon(i)+'</i>'+label+'</button>';
 function featured(t){
   const links=t?[['bills:'+t.id,'wallet','查看账本'],['export:'+t.id,'export','导出攻略']]:[];
   return (t?ticket(t):empty(archive?'暂无归档':'准备去哪里？','创建旅行，或导入已有攻略。',!allTrips.has('nanao')?btn('restoreIsland','添加内置南澳攻略','secondary'):''))+
     '<div class="web-launcher">'+[['new','add','新建旅行'],['import','import','导入攻略'],...links].map(v=>actionTile(...v)).join('')+'</div>';
 }
 function ideas(t){
   if(t.kind!=='nanao')return quickCards(t);
   return heading('两种走法','<small>选择方案出发</small>')+
     '<div class="web-plans">'+[['A',0,'南澳两天一夜','住青澳湾 · 海边日出'],['B',3,'老城与海岛','住小公园 · 次日进岛']].map(([key,img,name,detail])=>
       '<button type="button" data-a="open:'+t.id+':'+key+'"><span>'+photoImg(pics[img])+'<i>'+key+'</i></span><b>'+name+'</b><small>'+detail+'</small></button>').join('')+'</div>';
 }
 actions.webFind=()=>{
   const list=portfolio();
   modal('查找旅行','<label class="web-find">'+icon('search')+'<input type="search" autocapitalize="off" aria-label="搜索旅行" placeholder="旅行名称、出发地或目的地"></label><div id="web-results"></div>');
   const input=sheet.querySelector('input'),results=$('web-results');
   const filter=()=>{
     const key=input.value.trim().toLocaleLowerCase();
     const matches=list.filter(t=>[t.title,t.origin,t.destination,t.start,t.kind==='nanao'?'汕头 南澳岛':''].some(v=>String(v||'').toLocaleLowerCase().includes(key)));
     results.innerHTML=matches.map(t=>menu('webChoose:'+t.id,t.archived?'archive':'trips',t.title,(t.archived?'已归档 · ':'')+showDate(t,stats(t).days))).join('')||empty('未找到旅行','试试其他名称或目的地。');
   };
   filter();input.oninput=filter;input.focus();
 };
 actions.webChoose=id=>{const t=allTrips.get(id);if(t){archive=t.archived;spotlight=id;actions.home()}};
 homePage=()=>{
   queueMicrotask(refresh);
   const list=split(),t=list.find(v=>v.id===spotlight)||list[0],archivedCount=portfolio().length-portfolio().filter(x=>!x.archived).length;
   const controls=(allTrips.size>1?ib('webFind','search','搜索旅行','library-search'):'')+
     (archive?btn('active','返回旅行','library-tab','back'):archivedCount?btn('archived','已归档 '+archivedCount,'library-tab','archive'):'');
   const links=heading(archive?'已归档':'我的旅行','<div class="web-filters">'+controls+'</div>');
   const html=libraryHeader()+links+featured(t)+
    (list.length>1?heading('其他旅行','<small>'+list.length+' 次旅行</small>')+
      '<div class="web-other">'+list.filter(x=>x!==t).map(lineCard).join('')+'</div>':t?ideas(t):'');
   if(sync&&window.tripSetupRequested){
     const tip='<div class="web-tip"><button type="button" data-a="webMove">用新地址打开了旅行手记 <b>迁移旅行 ›</b></button>'+
       '<button type="button" data-a="dismissMove" aria-label="关闭迁移提示">×</button></div>';
     return html.replace('</header>',()=>'</header>'+tip);
   }
   if(installed||PWAStore.getItem('@tip'))return html;
   if(!apple)return html+btn('install','如何添加到主屏幕？','web-install','add');
   return html+'<div class="web-tip"><button type="button" data-a="install">先添加到主屏幕，再接受邀请 <b>查看步骤 ›</b></button>'+
     '<button type="button" data-a="dismissTip" aria-label="不再提示">×</button></div>';
 };
 actions.dismissTip=()=>{PWAStore.setItem('@tip','1');render()};
 actions.dismissMove=()=>{window.tripSetupRequested=false;render()};
 window.addEventListener('tripsetup',()=>{if(page==='home')render()});
 actions.webSync=()=>sync?.open();
 actions.webAccount=()=>sync?.account();
 actions.webShareTrip=()=>sync?.openTrip();
 actions.scanInvite=()=>sync?.scan();
 actions.install=()=>modal('把手记放到主屏幕',
   '<div class="web-steps"><p>用 Safari 打开本页，点「分享」。</p><p>选「添加到主屏幕」，如有「作为网页 App 打开」请开启，再点「添加」。</p><p>从主屏幕图标重新打开，点「扫一扫」扫描朋友的二维码，或粘贴邀请链接。</p></div>'+
   message('Safari 和桌面图标的本机资料可能分开保存。建议先添加到主屏幕，再加入旅行或开始记账。')+
   hint('首次保持联网，等「我的」显示可离线使用。回到前台会继续同步。'));
 actions.about=()=>modal('旅行手记 · 3.7.1',hint('行程与账本按账号保存在此设备。新建旅行默认联网后自动同步，也可选择仅本机。修改记录和账目回收站随旅行同步，照片、AI 聊天和 API 密钥保留在设备上。')+
   message('清除网站数据会移除本机记录和设备授权。换机前请导出旅行库，并在「账号与云端」检查同步与备份。')+
   hint('封面摄影 · 三囱崖灯塔 Dust Chan 塵寞賢，汕头小公园 Sgnpkd，青澳湾 燕难飞。来自 Wikimedia Commons，按 CC BY-SA 4.0 或 3.0 许可裁切。详见南澳攻略。'));
 for(const key of ['profile','codes','security','backups','sessions','migration','switch','logout']){
   actions['web'+key]=()=>sync?.account(key);
 }
 window.addEventListener('tripprofile',()=>{if(page==='files')render()});
 function identityCard(){
   const p=sync?.profile();
   if(!p)return '';
   const trips=portfolio(),archived=trips.filter(t=>t.archived).length;
   const name=p.nickname||p.username;
   const info=[name!==p.username?p.username:'',p.profileId?'ID '+p.profileId:''].filter(Boolean).join(' · ');
   return '<article class="web-user"><button class="web-identity" data-a="webprofile" aria-label="编辑个人资料">'+sync.avatar(p.avatar)+
     '<span><strong>'+text(name)+'</strong><small>'+text(info||'编辑个人资料')+'</small></span>'+icon('edit')+'</button>'+
     '<div class="web-metrics">'+[['全部旅行',trips.length],['未归档',trips.length-archived],['云端关联',sync.status().count]]
     .map(([key,n])=>'<span><b>'+n+'</b>'+key+'</span>').join('')+'</div></article>'+
     (p.migration?'<article class="card menu">'+menu('webmigration','archive','关联旧版本机资料','升级前的行程与账本，仅可关联一次')+'</article>':'')+
     '<div class="web-launcher">'+actionTile('webAccount','cloud','账号与云端')+actionTile('webbackups','archive','云端备份')+actionTile('webSync','trips','同行同步')+'</div>'+
     heading('账号管理')+'<article class="card menu">'+
       menu('websecurity','lock','账号与安全','修改密码、更新恢复码')+menu('websessions','phone','登录设备')+
       (p.isAdmin?menu('webcodes','ticket','注册邀请码'):'')+'</article>';
 }
 filesPage=()=>sectionTop(sync?'我的':'资料与备份','home',scan())+
   (sync?identityCard():'')+heading('本机资料')+'<article class="card menu">'+
   menu('webExport','export','导出整个旅行库','含行程、照片、账本、历史和回收站')+
   menu('import','import','导入旅行或备份','另存为独立本机副本')+
   (sync?menu('webMove','folder','从旧地址迁移','先恢复云端旅行，再补回本机资料'):'')+'</article>'+
   heading('使用帮助')+'<article class="card menu">'+
   menu('install','add','添加到主屏幕',installed?'已在独立窗口打开':'先安装，再输入邀请码')+
   menu('example','trips','体验普通旅行')+
   menu('about','info','关于旅行手记','版本 3.7.1 · 本机存储与共享范围')+'</article>'+
   '<div id="web-offline">'+text(window.tripOffline||'联网打开一次，等待离线缓存就绪')+'</div>'+
   (sync?'<div class="web-leave">'+btn('webswitch','切换账号')+btn('weblogout','退出登录')+'</div>':'')+
   hint('清理网站数据或换机前，先导出备份，存入「文件」。备份含私人资料，请妥善保管。');
 actions.webExport=()=>{
   check(allTrips.size,'还没有可导出的旅行');
   const values=Object.fromEntries(portfolio().map(t=>[prefix+t.id,JSON.stringify(t)]));
   StoragePort.save('旅行手记-'+T.iso(new Date())+'.json','application/json',JSON.stringify({format:'tripbook-library',version:1,values}));
 };
 actions.webMove=()=>modal('从旧地址迁移',
   hint('当前站点 '+location.host+' · '+(sync.profile()?.username||''))+
   '<div class="web-steps"><p>保留旧图标。在旧地址的「我的」导出整个旅行库，核对未同步的行程和账本。</p>'+
   '<p>在新地址用原账号登录。到「账号与云端」逐趟恢复已同步的旅行，保留共享关系。</p>'+
   '<p>从旧备份勾选仍缺少的旅行。照片只随文件导入，导入会创建独立副本，不会覆盖或合并已有旅行。</p></div>'+
   message('更换域名或端口会分开存储。确认资料完整前，请勿清除旧站数据。')+
   btn('webMoveCloud','查看云端旅行','primary full','folder')+
   btn('webMoveFile','从旧备份选择旅行','full','import'));
 actions.webMoveCloud=()=>{hide();sync.account()};
 let moving=false;
 const pickFile=fromOld=>{moving=fromOld;getFile()};
 actions.webMoveFile=()=>{hide();pickFile(true)};
 actions.import=()=>pickFile(false);
 const remove=actions.remove;
 actions.remove=id=>{
   if(sync?.status(id).count){
     confirmAction('此旅行正在共享',message('请先在同行同步中解除关联或结束共享，再删除本机旅行。'),()=>{hide();sync.open()},'管理同步');return;
   }
   remove(id);
 };
 $('pick').onchange=async e=>{
   const fromOld=moving;moving=false;
   try{
     const file=e.target.files[0];if(!file)return;
     check(file.size<=64*1024*1024,'文件超过 64 MB，请拆分导入');
     const raw=await file.text(), data=T.parseImport(raw);
     if(data.format!=='tripbook-library')return receive(raw);
     check([1,2].includes(data.version)&&data.values&&typeof data.values==='object','备份版本不兼容');
     const trips=Object.entries(data.values).map(([k,v])=>{
       const t=normalize(T.parse(v));check(k===prefix+t.id,'旅行编号不匹配');
       return t;
     });
     check(trips.length,'没有可导入的旅行');
     // Matching is a suggestion. Two trips can share a name and date or the
     // built-in island ID while having different photos or ledgers.
     const signature=t=>JSON.stringify([t.kind,t.title,t.start]);
     const known=new Set([...allTrips.values()].map(signature));
     const options=trips.map(t=>{
       const possible=allTrips.has(t.id)||known.has(signature(t));
       const checked=fromOld&&possible?'':' checked';
       const bills=(t.plans||[t.data?.A,t.data?.B]).reduce((n,p)=>n+(p?.entries?.length||0),0);
       const photos=t.cover||t.plans?.some(p=>p.days.some(d=>d.items.some(a=>a.photo)));
       const info=[t.start,t.archived?'已归档':'',bills?bills+' 笔账':'',photos?'含照片':'',possible?'可能重复，请核对':''].filter(Boolean);
       return '<label><input type="checkbox"'+checked+'><span>'+text(t.title)+'<small>'+text(info.join(' · '))+'</small></span></label>';
     });
     const intro=fromOld?'本机有相同编号或同名同日的旅行时，先不勾选。请核对照片和账本后再决定。':'默认全选。只需部分旅行时，请取消其余勾选。';
     confirmAction('选择要导入的旅行',hint(intro)+'<div class="web-import">'+options.join('')+'</div>'+
       message('只创建本机副本，保留现有旅行与同步设置。不会导入账号、共享授权和安卓聊天记录。'),async()=>{
       const selected=trips.filter((_,i)=>checks[i].checked).map(t=>({...t,id:unique(),modified:Date.now()}));
       if(!selected.length)return;
       chooser=null;
       try{
         await PWAStore.flush();
         const items=Object.fromEntries(PWAStore.keys().map(k=>[k,PWAStore.getItem(k)]));
         for(const t of selected)items[prefix+t.id]=JSON.stringify(t);
         await PWAStore.replace(items);
         for(const t of selected)allTrips.set(t.id,t);
         current=null;archive=false;go('home');toast('已导入 '+selected.length+' 次旅行');
       }catch(err){fail(err)}
     },'导入副本');
     const list=sheet.querySelector('.web-import'),checks=[...list.querySelectorAll('input')];
     const submit=sheet.querySelector('[data-a="confirm"]');
     list.onchange=()=>{
       const n=checks.filter(el=>el.checked).length;
       submit.disabled=!n;
       submit.textContent=n?'导入 '+n+' 份副本':'请选择旅行';
     };
     list.onchange();
   }catch(err){fail(err)}
 };
 render();
})();
