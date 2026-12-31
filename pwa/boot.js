// The app scripts stay inert until an account has unlocked its own database.
// Standalone trip exports have a payload, no account and no networking.
;(async()=>{
 /* storage */
 const seed=document.getElementById('guidePayload'),copy=!!seed?.textContent.trim();
 let invalid=false,pending='',registration;
 // A registration link belongs to the origin already serving this page. Its
 // code stays in this closure until the local account gate decides what to show.
 const registerBase=location.origin+'/#register=';
 function enrollment(link){
   const code=link.slice(registerBase.length);
   return location.protocol==='https:'&&link===registerBase+code&&/^[A-Z0-9]{20}$/.test(code)?code:'';
 }
 if(seed&&!copy&&/^https?:$/.test(location.protocol)){
   function takeInvite(){
     if(location.hash.startsWith('#register=')){
       registration=enrollment(location.href);
       history.replaceState(null,'','/');
       window.dispatchEvent(new Event('tripregister'));
       return;
     }
     // The setup fragment only requests help. It never selects an API server.
     if(location.pathname==='/'&&!location.search&&location.hash==='#tripbook-setup'){
       history.replaceState(null,'','/');
       window.tripSetupRequested=true;
       window.dispatchEvent(new Event('tripsetup'));
       return;
     }
     if(!/^\/join\/?$/.test(location.pathname))return;
     const match=!location.search&&/^#t=([A-Za-z0-9_-]{22})$/.exec(location.hash);
     history.replaceState(null,'','/');
     pending=match?match[1]:'';
     invalid=!pending;
     if(pending)window.dispatchEvent(new Event('tripinvite'));
   }
   window.consumeTripInvite=()=>{const code=pending;pending='';return code};
   takeInvite();
   window.addEventListener('hashchange',takeInvite);
 }
 if(seed&&!copy)window.cleanWebTemplate=document.documentElement.outerHTML;
 if(!copy&&!window.isSecureContext)throw Error('请用 HTTPS 打开旅行手记。');
 function renderLibrary(){
   for(const elt of document.querySelectorAll('script[type="application/x-tripbook"]')){
     const code=document.createElement('script');
     code.textContent=elt.textContent;
     if(elt.id)code.id=elt.id;
     elt.replaceWith(code);
   }
   document.getElementById('launch-note')?.remove();
   document.documentElement.classList.remove('tb-locked');
   if(invalid&&window.TripSync){
     const note=document.createElement('button');
     note.type='button';note.className='web-invite-warning';
     note.textContent='邀请链接不完整。点此粘贴完整链接或邀请码。';
     note.onclick=()=>{note.remove();window.TripSync.open()};
     document.getElementById('screen')?.before(note);
   }
 }
 if(copy)return renderLibrary();
 async function install(){
   if(!('serviceWorker' in navigator))return;
   function offline(msg){window.tripOffline=msg;window.dispatchEvent(new Event('tripoffline'))}
   try{
     const reg=await navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'});
     if(reg.waiting)offline('关闭所有旅行手记窗口后重新打开，即可更新');
     reg.addEventListener('updatefound',()=>{
       const item=reg.installing;
       item?.addEventListener('statechange',()=>{
         if(item.state==='installed'&&navigator.serviceWorker.controller)offline('关闭所有旅行手记窗口后重新打开，即可更新');
       });
     });
     await navigator.serviceWorker.ready;
     if(!window.tripOffline)offline('行程和账本可离线使用');
   }catch{offline('离线缓存未就绪，请联网重开')}
 }
 install();
 /* launch */
})().catch(()=>{
 const panel=document.getElementById('launch-note')||document.createElement('div');
 panel.id='launch-note';
 panel.textContent='暂时无法读取本机旅行。请检查存储权限和剩余空间，再用 Safari 打开。';
 const a=document.createElement('a');a.href='/';a.textContent='重新打开';panel.append(a);document.body.append(panel);
});
