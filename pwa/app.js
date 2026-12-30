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
 const share=()=>sync?btn('webSync',syncLabel(),'web-sync'):'';
 const scan=()=>sync&&window.tripScanner?'<button type="button" data-a="scanInvite" class="web-scan">'+scanIcon+'扫一扫</button>':'';
 libraryHeader=()=>'<header class="top web-home">'+mark+'<div class="web-tools">'+scan()+share()+'</div></header>';
 const overview=overviewPage,library=homePage,ledger=ledgerPage;
 ledgerPage=()=>{
   queueMicrotask(showReceipts);
   return ledger().replace('</section>',m=>m+receipts());
 };
 overviewPage=()=>overview().replace('</header>',share()+'</header>').replace('<div class="selector planBar">',m=>tripBar()+m);
 const cover=hero,line=lineCard;
 const badgeFor=t=>'<span hidden class="web-linked" data-web-trip="'+text(t.id)+'"></span>';
 hero=t=>cover(t).replace('<small>',()=>'<small>'+badgeFor(t));
 lineCard=t=>line(t).replace('<small>',()=>'<small>'+badgeFor(t));
 const apple=/iPhone|iPod|iPad/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 homePage=()=>{
   queueMicrotask(refresh);
   const html=library();
   if(sync&&window.tripSetupRequested){
     const tip='<div class="web-tip"><button type="button" data-a="webMove">用新地址打开了旅行手记 <b>迁移旅行 ›</b></button>'+
       '<button type="button" data-a="dismissMove" aria-label="关闭迁移提示">×</button></div>';
     return html.replace('</header>',()=>'</header>'+tip);
   }
   if(installed||PWAStore.getItem('@tip'))return html;
   if(!apple)return html+btn('install','如何添加到主屏幕？','web-install','add');
   const tip='<div class="web-tip"><button type="button" data-a="install">先添加到主屏幕，再接受邀请 <b>查看步骤 ›</b></button>'+
     '<button type="button" data-a="dismissTip" aria-label="不再提示">×</button></div>';
   return html.replace('</header>',()=>'</header>'+tip);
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
 actions.about=()=>modal('旅行手记 · 3.7.0',hint('行程与账本按账号保存在此设备。新建旅行默认联网后自动同步，也可选择仅本机。修改记录和账目回收站随旅行同步，照片、AI 聊天和 API 密钥保留在设备上。')+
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
   const title=text(p.nickname);
   return '<article class="web-user"><button class="web-identity" data-a="webprofile">'+sync.avatar(p.avatar)+
     '<span><strong>'+title+'</strong><small>'+text(p.username)+(p.profileId?' · ID '+text(p.profileId):'')+'</small></span>'+icon('edit')+'</button>'+
     '<div class="web-metrics">'+[['全部旅行',trips.length],['未归档',trips.length-archived],['云端关联',sync.status().count]]
     .map(([key,n])=>'<span><b>'+n+'</b>'+key+'</span>').join('')+'</div></article>'+
     (p.migration?'<article class="card menu">'+menu('webmigration','archive','关联旧版本机资料','升级前的行程与账本，仅可关联一次')+'</article>':'')+
     '<article class="card menu">'+menu('webprofile','edit','个人资料','修改昵称与头像')+menu('websecurity','lock','账号与安全','修改密码、更新恢复码')+
     menu('websessions','list','登录设备','查看和管理已登录的设备')+
     (p.isAdmin?menu('webcodes','add','注册邀请码','生成和管理注册资格'):'')+'</article>'+
     heading('我的旅行')+'<article class="card menu">'+menu('webAccount','folder','账号与云端','开启同步、换机恢复与管理旅行')+
     menu('webbackups','archive','云端备份','手动备份与历史版本')+
     menu('webSync','trips','同行同步','加入、邀请与管理同行人');
 }
 filesPage=()=>sectionTop(sync?'我的':'资料与备份')+
   (sync?identityCard():'<article class="card menu">')+
   menu('install','add','添加到主屏幕',installed?'已在独立窗口打开':'先安装，再输入邀请码')+'</article>'+
   heading('文件备份')+'<article class="card menu">'+menu('webExport','export','导出整个旅行库','含已归档行程、照片、账本、修改历史和回收站 · JSON')+
   (sync?menu('webMove','folder','从旧地址迁移','先恢复云端旅行，再按需补回本机资料'):'')+
   menu('import','import','导入旅行或备份','可勾选旅行，另存为独立本机副本')+menu('example','trips','体验普通旅行','导入周末漫游示例')+
   menu('about','info','关于旅行手记','版本 3.7.0 · 本机存储与共享范围')+'</article>'+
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
