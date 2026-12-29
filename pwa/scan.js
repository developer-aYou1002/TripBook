// Camera and selected photos stay in this dialog. No frame is sent to a server
// or persisted. The sync panel confirms a validated code before redemption.
;(()=>{
 if(typeof window.jsQR!=='function')return;
 const decode=window.jsQR;
 delete window.jsQR;
 window.tripScanner=({parseInvite,submit})=>{
   if(document.querySelector('dialog[open]'))return;
   const dialog=document.createElement('dialog');
   dialog.id='tb-scan';dialog.setAttribute('aria-labelledby','tb-scan-title');
   dialog.innerHTML='<header><h2 id="tb-scan-title">扫一扫</h2><button type="button" class="scan-close" aria-label="关闭扫码">×</button></header>'+
     '<p>对准旅伴发来的旅行手记邀请二维码</p>'+
     '<div class="scan-preview"><video autoplay muted playsinline aria-hidden="true"></video>'+
     '<span aria-hidden="true"></span><button type="button" class="scan-retry" hidden>重新打开相机</button></div>'+
     '<p class="scan-status" role="status" aria-live="polite"></p>'+
     '<div class="scan-actions"><button type="button" class="scan-album">从相册识别</button>'+
     '<button type="button" class="scan-manual">粘贴邀请</button></div>'+
     '<input type="file" accept="image/*" hidden><small>仅在本机识别 · 确认后才加入旅行</small>';
   const el=selector=>dialog.querySelector(selector);
   const video=el('video'),file=el('input'),note=el('.scan-status'),retry=el('.scan-retry');
   const canvas=document.createElement('canvas'),pen=canvas.getContext('2d',{willReadFrequently:true});
   let stream=null,frame=0,epoch=0,disposed=false,photoUrl='';
   function stop(){
     ++epoch;clearTimeout(frame);
     if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}
     video.pause();video.srcObject=null;
     if(photoUrl){URL.revokeObjectURL(photoUrl);photoUrl=''}
     canvas.width=canvas.height=0;
   }
   function dismiss(){
     if(disposed)return;
     disposed=true;stop();
     document.removeEventListener('visibilitychange',visibility);
     window.removeEventListener('pagehide',dismiss);
     if(dialog.open)dialog.close();
     dialog.remove();
   }
   function standby(message){
     stop();retry.hidden=false;note.textContent=message;
   }
   function visibility(){
     if(document.hidden&&!disposed&&!photoUrl)standby('相机已暂停，请在准备好后重新打开。');
   }
   function finish(value){
     let code;
     try{code=parseInvite(value)}
     catch{standby('这不是本站的旅行邀请，请检查二维码或粘贴邀请。');return}
     dismiss();submit(code);
   }
   function read(image,w,h,side,full=false){
     if(!w||!h||!pen)return '';
     // Center the camera crop on the square preview. A saved screenshot may
     // have a code anywhere in it, so decode the entire image instead.
     const sw=full?w:Math.min(w,h),sh=full?h:Math.min(w,h);
     const scale=Math.min(1,side/Math.max(sw,sh));
     const width=Math.max(1,Math.round(sw*scale)),height=Math.max(1,Math.round(sh*scale));
     if(width!==canvas.width||height!==canvas.height){canvas.width=width;canvas.height=height}
     pen.fillStyle='#fff';pen.fillRect(0,0,width,height);
     pen.drawImage(image,(w-sw)/2,(h-sh)/2,sw,sh,0,0,width,height);
     const pixels=pen.getImageData(0,0,width,height);
     const code=decode(pixels.data,width,height,{inversionAttempts:full?'attemptBoth':'dontInvert'});
     return code?.data||'';
   }
   function sample(id){
     if(disposed||id!==epoch||!stream)return;
     if(video.readyState>=2){
       try{
         const code=read(video,video.videoWidth,video.videoHeight,640);
         if(code){finish(code);return}
       }catch{standby('无法读取相机画面，请从相册选择二维码。');return}
     }
     frame=setTimeout(()=>sample(id),180);
   }
   async function start(){
     stop();
     if(!navigator.mediaDevices?.getUserMedia){standby('当前浏览器无法使用相机，可从相册识别或粘贴邀请。');return}
     retry.hidden=true;note.textContent='请允许使用相机，或从相册选择二维码。';
     const id=epoch;
     try{
       const media=await navigator.mediaDevices.getUserMedia({audio:false,
         video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:960}}});
       if(disposed||epoch!==id||document.hidden){media.getTracks().forEach(t=>t.stop());return}
       stream=media;
       for(const track of stream.getVideoTracks())track.onended=()=>{
         if(id===epoch&&!disposed)standby('相机已断开，可以重新打开。');
       };
       video.muted=true;video.playsInline=true;video.srcObject=media;
       await video.play();
       if(disposed||epoch!==id)return;
       note.textContent='将整个二维码放入框内，保持清晰。';
       sample(id);
     }catch(e){
       if(disposed||epoch!==id)return;
       standby(e.name==='NotAllowedError'?'未获相机权限，请从相册识别或粘贴邀请。':'无法打开相机，请从相册识别或粘贴邀请。');
     }
   }
   retry.onclick=start;
   el('.scan-close').onclick=dismiss;
   el('.scan-manual').onclick=async()=>{
     stop();
     const id=epoch;
     let code='';
     try{code=parseInvite(await navigator.clipboard.readText())}
     catch{/* Manual entry still works when the browser denies clipboard access. */}
     if(disposed||epoch!==id)return;
     dismiss();submit(code);
   };
   el('.scan-album').onclick=()=>{
     standby('请选择包含邀请二维码的照片或截图。');
     file.value='';file.click();
   };
   file.onchange=()=>{
     const source=file.files?.[0];
     if(!source)return;
     stop();
     if(source.size>24*1024*1024||!/^image\/(?:jpeg|png|webp|gif|avif|heic|heif)$/i.test(source.type)){
       standby('请选择 24 MB 以内的照片或截图。');return;
     }
     retry.hidden=true;note.textContent='正在本机识别…';
     const id=epoch,image=new Image();
     image.onerror=()=>{if(id===epoch)standby('图片无法打开，请选择另一张截图。')};
     image.onload=()=>{
       if(disposed||epoch!==id)return;
       let value;
       try{
         const w=image.naturalWidth,h=image.naturalHeight;
         value=read(image,w,h,1152,true);
         if(!value&&Math.max(w,h)>1152)value=read(image,w,h,1920,true);
       }catch{/* fall back to another image */}
       if(value)finish(value);
       else standby('未识别到二维码，请裁切清晰的邀请截图再试。');
     };
     photoUrl=URL.createObjectURL(source);image.src=photoUrl;
   };
   dialog.oncancel=e=>{e.preventDefault();dismiss()};
   dialog.onclose=dismiss;
   document.addEventListener('visibilitychange',visibility);
   window.addEventListener('pagehide',dismiss);
   document.body.append(dialog);dialog.showModal();start();
 };
})();
