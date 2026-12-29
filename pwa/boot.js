// Execute the existing (hashed) classic scripts in their original order only
// after restoring the local library. No eval, remote scripts or native bridge.
;(async()=>{
 const seed=document.getElementById('guidePayload');
 const copy=!!seed?.textContent.trim();
 if(seed&&!copy)window.cleanWebTemplate=document.documentElement.outerHTML;
 if(!copy){
   if(!window.isSecureContext)throw Error('请用 HTTPS 打开旅行手记。');
   window.PWAStore=await openTripBookStore();
 }
 for(const elt of document.querySelectorAll('script[type="application/x-tripbook"]')){
   const code=document.createElement('script');
   code.textContent=elt.textContent;
   if(elt.id)code.id=elt.id;
   elt.replaceWith(code);
 }
 document.getElementById('launch-note')?.remove();
 if(copy||!('serviceWorker' in navigator))return;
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
})().catch(err=>{
 const panel=document.getElementById('launch-note')||document.createElement('div');
 panel.id='launch-note';
 panel.textContent='暂时无法读取本机旅行。请检查存储权限和剩余空间，再用 Safari 打开。';
 const a=document.createElement('a');a.href='/';a.textContent='返回旅行库';panel.append(a);document.body.append(panel);
});
