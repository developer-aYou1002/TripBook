// Keep the Android editor, schedule and ledger intact. Only replace the native
// file-picker, folder and navigation affordances in the installed web app.
;(()=>{
 if(standalone||window.libraryError)return;
 const island=typeof IslandHost!=='undefined', sync=window.TripSync;
 const activeId=()=>island?IslandHost.record?.id:current?.id;
 const shareIcon='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20v-1.5C2.5 12.7 15.5 12.7 15.5 18.5V20M16 5a3.4 3.4 0 0 1 0 6.5M18 14.5Q22 15 22 19"/></svg>';
 const scanIcon='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V5q0-1 1-1h4M15 4h4q1 0 1 1v4M20 15v4q0 1-1 1h-4M9 20H5q-1 0-1-1v-4M4 12h16"/></svg>';
 const collaboration=()=>sync?.status(activeId()).viewers?'只读 · 修改仅留本机':'一起排行程、记账';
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
       label.textContent=linked.count?(linked.conflicts?'待处理冲突':linked.paused?'共享已暂停':linked.viewers?'只读':'同行共享'):'';
       label.hidden=!linked.count;
     }
   }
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
     const shortcut=document.querySelector('.web-share-trip');
     if(shortcut)shortcut.onclick=()=>sync.openTrip();
   }
   refresh();return;
 }
 const installed=navigator.standalone||matchMedia('(display-mode: standalone)').matches;
 const share=()=>sync?btn('webSync',syncLabel(),'web-sync'):'';
 const scan=()=>sync&&window.tripScanner?'<button type="button" data-a="scanInvite" class="web-scan">'+scanIcon+'扫一扫</button>':'';
 libraryHeader=()=>'<header class="top web-home">'+mark+'<div class="web-tools">'+scan()+share()+'</div></header>';
 const overview=overviewPage,library=homePage;
 overviewPage=()=>overview().replace('</header>',share()+'</header>').replace('<div class="selector planBar">',m=>tripBar()+m);
 const cover=hero,line=lineCard;
 const badgeFor=t=>'<span hidden class="web-linked" data-web-trip="'+text(t.id)+'"></span>';
 hero=t=>cover(t).replace('<small>',()=>'<small>'+badgeFor(t));
 lineCard=t=>line(t).replace('<small>',()=>'<small>'+badgeFor(t));
 const apple=/iPhone|iPod|iPad/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 homePage=()=>{
   queueMicrotask(refresh);
   const html=library();
   if(installed||PWAStore.getItem('@tip'))return html;
   if(!apple)return html+btn('install','如何添加到主屏幕？','web-install','add');
   const tip='<div class="web-tip"><button type="button" data-a="install">先添加到主屏幕，再接受邀请 <b>查看步骤 ›</b></button>'+
     '<button type="button" data-a="dismissTip" aria-label="不再提示">×</button></div>';
   return html.replace('</header>',()=>'</header>'+tip);
 };
 actions.dismissTip=()=>{PWAStore.setItem('@tip','1');render()};
 actions.webSync=()=>sync?.open();
 actions.webAccount=()=>sync?.account();
 actions.webShareTrip=()=>sync?.openTrip();
 actions.scanInvite=()=>sync?.scan();
 actions.install=()=>modal('把手记放到主屏幕',
   '<div class="web-steps"><p>用 Safari 打开本页，点「分享」。</p><p>选「添加到主屏幕」，如有「作为网页 App 打开」请开启，再点「添加」。</p><p>从主屏幕图标重新打开，点「扫一扫」扫描朋友的二维码，或粘贴邀请链接。</p></div>'+
   message('Safari 和桌面图标的本机资料可能分开保存。建议先添加到主屏幕，再加入旅行或开始记账。')+
   hint('首次保持联网，等「资料与备份」显示可离线使用。回到前台会继续同步。'));
 actions.about=()=>modal('旅行手记 · 3.4',hint('行程与账本默认保存在此设备。登录后可选择需要同步或备份的旅行。不登录也能扫码加入同行。照片、AI 聊天和 API 密钥不参与同步。')+
   message('清除网站数据会移除本机记录和设备授权。换机前请导出旅行库，并在「账号与云端」检查同步与备份。')+
   hint('封面摄影 · 三囱崖灯塔 Dust Chan 塵寞賢，汕头小公园 Sgnpkd，青澳湾 燕难飞。来自 Wikimedia Commons，按 CC BY-SA 4.0 或 3.0 许可裁切。详见南澳攻略。'));
 filesPage=()=>sectionTop('资料与备份')+
   '<article class="card summary"><small>本机旅行库</small><h2>'+allTrips.size+' 次旅行 · '+portfolio().reduce((n,t)=>n+stats(t).plans,0)+' 套方案</h2><span id="web-offline">'+text(window.tripOffline||'联网打开一次，等待离线缓存就绪')+'</span></article>'+
   '<article class="card menu">'+(sync?menu('webAccount','folder','账号与云端','邮箱登录、跨设备同步和换机恢复')+menu('webSync','trips','同行同步','用邀请链接或短码加入，管理已共享的旅行'):'')+
   menu('install','add','添加到主屏幕',installed?'已在独立窗口打开':'先安装，再输入邀请码')+'</article>'+
   heading('文件备份')+'<article class="card menu">'+menu('webExport','export','导出整个旅行库','含已归档行程、照片和账本 · JSON')+
   menu('import','import','导入旅行或备份','作为新的本机旅行添加，保留现有资料')+menu('example','trips','体验普通旅行','导入周末漫游示例')+
   menu('about','folder','关于旅行手记','版本 3.4 · 本机存储与共享范围')+'</article>'+
   hint('清理网站数据或换机前，先导出备份，存入「文件」。备份含私人资料，请妥善保管。');
 actions.webExport=()=>{
   check(allTrips.size,'还没有可导出的旅行');
   const values=Object.fromEntries(portfolio().map(t=>[prefix+t.id,JSON.stringify(t)]));
   StoragePort.save('旅行手记-'+T.iso(new Date())+'.json','application/json',JSON.stringify({format:'tripbook-library',version:1,values}));
 };
 const remove=actions.remove;
 actions.remove=id=>{
   if(sync?.status(id).count){
     confirmAction('此旅行正在共享',message('请先在同行同步中解除关联或结束共享，再删除本机旅行。'),()=>{hide();sync.open()},'管理同步');return;
   }
   remove(id);
 };
 $('pick').onchange=async e=>{
   try{
     const file=e.target.files[0];if(!file)return;
     check(file.size<=64*1024*1024,'文件超过 64 MB，请拆分导入');
     const raw=await file.text(), data=T.parseImport(raw);
     if(data.format!=='tripbook-library')return receive(raw);
     check([1,2].includes(data.version)&&data.values&&typeof data.values==='object','备份版本不兼容');
     const trips=Object.entries(data.values).map(([k,v])=>{
       const t=normalize(T.parse(v));check(k===prefix+t.id,'旅行编号不匹配');
       return {...t,id:unique(),modified:Date.now()};
     });
     check(trips.length,'没有可导入的旅行');
     confirmAction('导入 '+trips.length+' 次旅行',message('为每趟旅行建立独立本机副本，保留已有旅行与同步设置。安卓聊天记录不会导入。')+trips.slice(0,8).map(t=>moneyline(t.title,t.start)).join(''),async()=>{
       chooser=null;
       try{
         await PWAStore.flush();
         const items=Object.fromEntries(PWAStore.keys().map(k=>[k,PWAStore.getItem(k)]));
         for(const t of trips)items[prefix+t.id]=JSON.stringify(t);
         await PWAStore.replace(items);
         for(const t of trips)allTrips.set(t.id,t);
         current=null;archive=false;go('home');toast('已导入 '+trips.length+' 次旅行');
       }catch(err){fail(err)}
     },'导入副本');
   }catch(err){fail(err)}
 };
 render();
})();
