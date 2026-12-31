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
   if(island)paintIslandPlan();
   else for(const row of document.querySelectorAll('.plan-scope[data-plan-id]')){
     const t=allTrips.get(row.dataset.planId);
     if(t&&planAccess(t.id)!==row.dataset.access)row.outerHTML=planControl(t);
   }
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
   if(status)status.textContent=offlineNotice();
   const summary=document.getElementById('web-overview-state');
   if(summary&&sync)summary.textContent=shortStatus();
 }
 window.addEventListener('tripsyncchange',refresh);
 window.addEventListener('tripoffline',refresh);
 if(island){
   const pin=()=>[model.lockedPlan,!!model.planChosen].join(':');
   let pinned=pin();
   window.addEventListener('tripbookedit',async()=>{
     if(pinned===pin())return;
     const expected=pinned=pin();
     // A remote apply also notifies storage. Its own confirmation is issued
     // by the sync engine, and does not need another upload.
     if(window.applyingPlanSync)return;
     try{
       await PWAStore.flush();
       if(expected===pinned){
         const sharing=model.planChosen&&window.islandPlanAccess()==='shared';
         showSnack((model.lockedPlan?'已锁定 · 方案 '+model.lockedPlan:'已解锁')+(sharing?'，同步后同行人会跟随':''));
         if(sharing)sync?.planChanged?.(activeId());
       }
     }catch{showSnack('本机未能保存方案选择，请先导出备份')}
   });
   if(sync){
     const share=document.createElement('button');
     share.className='web-sync';share.type='button';share.onclick=()=>sync.open();
     document.querySelector('.mast .utilities')?.prepend(share);
     document.querySelector('.plan-switch')?.insertAdjacentHTML('afterend',tripBar());
     document.querySelector('#budget .ledger-head')?.insertAdjacentHTML('afterend',receipts());
     if(window.TripAI){
       const ask=document.createElement('button');
       ask.className='web-island-chat';ask.type='button';ask.dataset.a='webChat';ask.textContent='AI 助手';
       ask.onclick=()=>window.openTripChat();
       document.querySelector('.web-companions')?.append(ask);
     }
     const shortcut=document.querySelector('.web-share-trip');
     if(shortcut)shortcut.onclick=()=>sync.openTrip();
   }
   refresh();return;
 }
 const installed=navigator.standalone||matchMedia('(display-mode: standalone)').matches;
 // A travel card is an entry into the existing editor. Switching cards,
 // searching and browsing the archive never mutate a trip or its sync date.
 Object.assign(diagram,{
   webChat:'M21 11a9 9 0 0 1-9 9 11 11 0 0 1-4-.8L3 21l1.6-5A9 9 0 1 1 21 11ZM8 11h.25m3.6 0h.25m3.6 0h.25',
   companions:'M13.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M3 20v-1a7 5 0 0 1 14 0v1M17 5a3 3 0 0 1 0 6m1 3q4 1 4 5',
   swap:'M4 8h16l-4-4M20 16H4l4 4',
   leave:'M10 4H5q-2 0-2 2v12q0 2 2 2h5m0-8h11m-4-4 4 4-4 4',
   settings:'M10 3h4l.7 2.1 1.8 1 2.2-.4 2 3.4-1.5 1.7v2.4l1.5 1.7-2 3.4-2.2-.4-1.8 1L14 21h-4l-.7-2.1-1.8-1-2.2.4-2-3.4 1.5-1.7v-2.4L3.3 9.1l2-3.4 2.2.4 1.8-1zM15.3 12a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 0 1 6.6 0',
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
   return heading('两种走法')+planControl(t)+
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
   const html=libraryHeader()+links+featured(t)+(t&&list.length>1?planControl(t):'')+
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
 actions.webChat=()=>window.openTripChat();
 actions.webAiSetup=()=>window.TripAI.settings();
 actions.webSync=()=>sync?.open();
 actions.webAccount=()=>sync?.account();
 actions.webShareTrip=()=>sync?.openTrip();
 actions.scanInvite=()=>sync?.scan();
 actions.install=()=>modal('把手记放到主屏幕',
   '<div class="web-steps"><p>用 Safari 打开本页，点「分享」。</p><p>选「添加到主屏幕」，如有「作为网页 App 打开」请开启，再点「添加」。</p><p>从主屏幕图标重新打开，点「扫一扫」扫描朋友的二维码，或粘贴邀请链接。</p></div>'+
   message('Safari 和桌面图标的本机资料可能分开保存。建议先添加到主屏幕，再加入旅行或开始记账。')+
   hint('首次保持联网，等「我的」显示可离线使用。回到前台会继续同步。'));
 actions.about=()=>modal('旅行手记 · 3.15.0',hint('行程与账本按账号保存在此设备。新建旅行默认联网后自动同步，也可选择仅本机。修改记录和账目回收站随旅行同步，照片、AI 聊天和个人密钥保留在设备上。管理员提供的密钥仅保存在服务器。')+
   message('清除网站数据会移除本机记录和设备授权。换机前请在「备份与恢复」导出旅行库并核对云端备份。')+
   hint('封面摄影 · 三囱崖灯塔 Dust Chan 塵寞賢，汕头小公园 Sgnpkd，青澳湾 燕难飞。来自 Wikimedia Commons，按 CC BY-SA 4.0 或 3.0 许可裁切。详见南澳攻略。'));
 for(const key of ['profile','codes','aipolicy','security','backups','sessions','migration','switch','logout']){
   actions['web'+key]=()=>{if(sheet.open)hide();sync?.account(key)};
 }
 window.addEventListener('tripprofile',()=>{if(page==='files')render()});
 // Keep the same action handlers in the library and the condensed account menus.
 const rows=(label,body)=>'<section class="profile-group" aria-label="'+text(label)+'">'+body+'</section>';
 function option(action,glyph,title,detail=''){
   return '<button type="button" data-a="'+action+'" class="profile-row">'+icon(glyph)+
     '<span>'+text(title)+'</span>'+detail+icon('next')+'</button>';
 }
 function shortStatus(){
   const s=sync.status();
   if(s.conflicts)return '有冲突';
   if(s.offline)return '离线中';
   if(s.busy)return '同步中';
   if(s.pending)return s.pending+' 趟待同步';
   if(s.paused)return '已暂停';
   return s.count?'已关联 '+s.count+' 趟':'';
 }
 function offlineNotice(){
   const msg=window.tripOffline;
   return msg==='行程和账本可离线使用'?'可离线使用':msg||'正在准备离线内容';
 }
 function identityCard(){
   const p=sync?.profile();
   if(!p)return '';
   const trips=portfolio();
   let plans=0,bills=0;
   for(const t of trips){
     if(t.archived&&t.syncCopy)continue;
     const s=stats(t);
     plans+=s.plans;bills+=s.count;
   }
   // Resolve the account policy after mounting, independently of offline data.
   queueMicrotask(()=>window.dispatchEvent(new Event('tripaiaccess')));
   const name=p.nickname||p.username;
   const info=p.profileId?'ID '+p.profileId:(p.username!==name?p.username:'');
   return '<article class="web-user"><button class="web-identity" data-a="webprofile" aria-label="'+text('编辑个人资料，'+name)+'">'+sync.avatar(p.avatar)+
     '<span><strong>'+text(name)+'</strong>'+(info?'<small>'+text(info)+'</small>':'')+'</span>'+icon('edit')+'</button>'+
     '<div class="web-metrics">'+[['旅行',trips.length],['方案',plans],['账单',bills]]
     .map(([key,n])=>'<span><b>'+n+'</b>'+key+'</span>').join('')+'</div></article>'+
     (p.migration?rows('旧版资料',option('webmigration','archive','关联旧版本机资料','<small>仅一次</small>')):'')+
     rows('同步与备份',option('webAccount','cloud','账号与云端','<small id="web-overview-state">'+text(shortStatus())+'</small>')+
       option('webSync','companions','同行同步')+option('webStorage','folder','备份与恢复'))+
     rows('AI 旅行助手',option('webAiSetup','spark','DeepSeek 设置','<small>密钥与模型</small>')+
       option('webaipolicy','companions',p.isAdmin?'API 授权管理':'API 用量与授权','<small id="web-ai-state">正在核对</small>'))+
     rows('账号管理',
       option('websecurity','lock','账号安全')+option('websessions','phone','登录设备')+
       (p.isAdmin?option('webcodes','ticket','注册邀请码'):''));
 }
 function storageOptions(){
   return rows('备份与恢复',(sync?option('webbackups','cloud','云端备份','<small>历史版本</small>'):'')+
     option('webExport','export','导出整个旅行库','<small>JSON</small>')+
     option('import','import','导入旅行或备份','<small>另存副本</small>')+
     (sync?option('webMove','folder','从旧地址迁移'):''));
 }
 const backupTip=()=>hint('导出包含照片、账本和修改历史，可另选本机 AI 聊天。请妥善保管备份文件。');
 actions.webStorage=()=>modal('备份与恢复',storageOptions()+backupTip());
 actions.webSettings=()=>modal('设置',rows('应用',
   option('install','add','添加到主屏幕',installed?'<small>已安装</small>':'')+
   option('example','trips','体验示例攻略')+option('about','info','关于旅行手记','<small>3.15.0</small>'))+
   hint('离线编辑需要有效登录。首次使用时，请联网打开旅行。'));
 filesPage=()=>sectionTop(sync?'我的':'资料与备份','home',scan()+ib('webSettings','settings','设置','web-scan'))+
   (sync?identityCard():storageOptions()+backupTip())+
   (sync?'<div class="web-leave">'+btn('webswitch','切换账号','','swap')+btn('weblogout','退出登录','','leave')+'</div>':'')+
   '<div id="web-offline" role="status">'+text(offlineNotice())+'</div>';
 // Keep this optional extension outside values. Android and older web
 // versions can still read the same tripbook-library v1 travel documents.
 const chatKey='@ai-chats';
 const chatLimit='恢复后将超出本机聊天上限，请减少所选旅行或仅导入旅行。';
 const badChat='聊天记录格式异常，可单独恢复旅行。';
 const chatSize=list=>list.reduce((sum,t)=>sum+t.label.length+t.title.length+t.scope.length+
   t.lines.reduce((n,line)=>n+line.body.length,0),0);
 function copyChats(rows,trips){
   check(Array.isArray(rows)&&rows.length<=40,badChat);
   const scopes=new Set(['general']);
   for(const t of trips)for(const slot of (t.kind==='nanao'?['A','B']:t.plans.keys()))scopes.add(t.id+'/'+slot);
   function plain(s,max){
     check(typeof s==='string'&&s.length<=max,badChat);
     return s.replace(/\bsk-[a-zA-Z0-9_-]{12,}/gi,'[密钥已隐藏]');
   }
   // Only transcript text travels. Discard handles, deleted trips and
   // unknown fields, including any credentials supplied in a crafted file.
   const list=rows.filter(t=>scopes.has(t?.scope)).map(t=>{
     check(Array.isArray(t.lines)&&t.lines.length>0&&t.lines.length<=80&&Number.isSafeInteger(t.updated)&&
       t.updated>=0&&t.updated<=8640000000000000,badChat);
     const lines=t.lines.map(line=>{
       check(['assistant','user','note'].includes(line?.role),badChat);
       return {role:line.role,body:plain(line.body,64000)};
     });
     return {scope:t.scope,label:plain(t.label,160),title:plain(t.title,160),updated:t.updated,lines};
   });
   check(chatSize(list)<=400000,badChat);
   return list;
 }
 function exportLibrary(threads=[]){
   check(allTrips.size||threads.length,'还没有可导出的旅行');
   const values=Object.fromEntries(portfolio().map(t=>[prefix+t.id,JSON.stringify(t)]));
   const data={format:'tripbook-library',version:1,values};
   if(threads.length)data.pwaChats={version:1,threads};
   if(sheet.open)hide();
   StoragePort.save('旅行手记-'+T.iso(new Date())+(threads.length?'-含聊天':'')+'.json','application/json',JSON.stringify(data));
 }
 actions.webExportTrips=()=>exportLibrary();
 actions.webExportChats=()=>exportLibrary(copyChats(JSON.parse(PWAStore.getItem(chatKey)),portfolio()));
 actions.webExport=()=>{
   const raw=sync&&PWAStore.getItem(chatKey);
   if(!raw)return exportLibrary();
   let threads;
   try{threads=copyChats(JSON.parse(raw),portfolio())}
   catch{return modal('导出备份',message(badChat)+btn('webExportTrips','仅导出旅行','primary full'))}
   if(!threads.length)return exportLibrary();
   modal('导出备份',message('本机有 '+threads.length+' 段可备份的 AI 对话。文件是明文，分享给他人时建议仅导出旅行。')+
     (allTrips.size?btn('webExportTrips','仅导出旅行','primary full'):'')+
     btn('webExportChats',allTrips.size?'包含聊天':'仅导出自由对话','full')+
     hint('聊天含自由对话和对应方案的历史，不含已保存的密钥。仅新版 PWA 可恢复聊天。'));
 };
 actions.webMove=()=>modal('从旧地址迁移',
   hint('当前站点 '+location.host+' · '+(sync.profile()?.username||''))+
   '<div class="web-steps"><p>保留旧图标。在旧地址的「我的 → 备份与恢复」导出整个旅行库，核对未同步的行程和账本。</p>'+
   '<p>在新地址用原账号登录。到「账号与云端」逐趟恢复已同步的旅行，保留共享关系。</p>'+
   '<p>从旧备份勾选仍缺少的旅行。照片只随文件导入，导入会创建独立副本，不会覆盖或合并已有旅行。</p></div>'+
   message('更换域名或端口会分开存储。确认资料完整前，请勿清除旧站数据。')+
   btn('webMoveCloud','查看云端旅行','primary full','folder')+
   btn('webMoveFile','从旧备份选择旅行','full','import'));
 actions.webMoveCloud=()=>{hide();sync.account()};
 let moving=false;
 const pickFile=fromOld=>{moving=fromOld;getFile()};
 actions.webMoveFile=()=>{hide();pickFile(true)};
 actions.import=()=>{if(sheet.open)hide();pickFile(false)};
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
     let chats=[],chatWarning='';
     if(sync&&data.pwaChats){
       try{
         check(data.pwaChats.version===1,badChat);
         chats=copyChats(data.pwaChats.threads,trips);
       }catch{chatWarning=badChat}
     }
     check(trips.length||chats.length,chatWarning||'没有可导入的旅行');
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
     const chatOption=chats.length?'<div class="web-import"><label><input type="checkbox" id="webRestoreChats">'+
       '<span>同时恢复 AI 聊天<small>仅含自由对话和勾选旅行的对话。请仅导入可信文件。</small></span></label></div>':'';
     confirmAction(trips.length?'选择要导入的旅行':'恢复自由对话',(trips.length?hint(intro):'')+
       '<div class="web-import" id="webRestoreTrips">'+options.join('')+'</div>'+chatOption+
       (chatWarning?message(chatWarning,true):'')+
       message('只创建本机副本，保留现有资料和同步设置。不会导入账号、密钥和安卓聊天记录。'),async()=>{
       const ids=new Map();
       const selected=trips.filter((_,i)=>checks[i].checked).map(t=>{
         const id=unique();ids.set(t.id,id);
         return {...t,id,modified:Date.now()};
       });
       const add=chosenChats(ids).map(t=>{
         const [old,slot]=t.scope.split('/');
         return {...t,id:unique(),scope:t.scope==='general'?'general':ids.get(old)+'/'+slot};
       });
       if(!selected.length&&!add.length)return;
       submit.disabled=true;
       try{
         await PWAStore.flush();
         const items=Object.fromEntries(PWAStore.keys().map(k=>[k,PWAStore.getItem(k)]));
         if(add.length){
           const previous=JSON.parse(items[chatKey]||'[]');
           check(Array.isArray(previous),badChat);
           const merged=previous.concat(add);
           check(merged.length<=40&&chatSize(merged)<=400000,chatLimit);
           items[chatKey]=JSON.stringify(merged);
         }
         for(const t of selected)items[prefix+t.id]=JSON.stringify(t);
         await PWAStore.replace(items);
         for(const t of selected)allTrips.set(t.id,t);
         current=null;archive=false;go('home');
         toast('已导入 '+[selected.length&&selected.length+' 次旅行',add.length&&add.length+' 段对话'].filter(Boolean).join('、'));
       }catch(err){submit.disabled=false;fail(err)}
     },'导入副本');
     const list=sheet.querySelector('#webRestoreTrips'),checks=[...list.querySelectorAll('input')];
     const submit=sheet.querySelector('[data-a="confirm"]'),include=sheet.querySelector('#webRestoreChats');
     const chosenChats=ids=>include?.checked?chats.filter(t=>t.scope==='general'||ids.has(t.scope.split('/')[0])):[];
     list.onchange=()=>{
       const ids=new Set(trips.filter((_,i)=>checks[i].checked).map(t=>t.id));
       const n=ids.size,c=chosenChats(ids).length;
       submit.disabled=!n&&!c;
       submit.textContent=c?(n?'导入并恢复 '+c+' 段聊天':'恢复 '+c+' 段聊天'):n?'导入 '+n+' 份副本':trips.length?'请选择旅行':'请勾选聊天';
     };
     if(include)include.onchange=list.onchange;
     list.onchange();
   }catch(err){fail(err)}
 };
 render();
})();
