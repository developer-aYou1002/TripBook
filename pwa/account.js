// Inserted into the private sync closure by build.mjs. The standalone HTML
// and the local-only edition never initialize an account or contact an API.
function accountClient(){
 const changedUser='当前账号已切换，请重新打开账号页面。';
 const privateScope='只包含这趟旅行的方案、清单、同行人称呼和账本。照片、聊天、密钥与设备授权不上传。';
 const restored='已另存到本机，原有旅行未改变。';
 const deviceName=()=>/Android/i.test(navigator.userAgent)?'我的安卓手机':/iPad/i.test(navigator.userAgent)?'我的 iPad':'我的 iPhone';
 const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('tripbook-account-v1'):null;
 // A login tag is random, local only and independent of the credential. It
 // guards against stale screens, including signing out and back into one email.
 const sameLogin=async user=>(await localSetting('account'))?.tag===user.tag;
 const exact=async user=>ensure(await sameLogin(user),changedUser);
 async function identity(){
   const record=await localSetting('account');
   if(!record)return null;
   const data=parse(await unseal(record));
   ensure(data.tag===record.tag&&typeof data.email==='string'&&/^[\w-]{43}$/.test(data.token));
   return data;
 }
 async function saveLogin(reply,device){
   ensure(reply?.account&&typeof reply.email==='string'&&/^[\w-]{43}$/.test(reply.token)&&Number.isFinite(reply.expires));
   const tag=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
   const record={tag,...await seal(json({account:reply.account,email:reply.email,token:reply.token,expires:reply.expires,device,tag}))};
   const check=await vault('readwrite',store=>{
     const current=store.get('account');
     current.onsuccess=()=>{if(!current.result)store.add(record,'account')};
     return current;
   });
   ensure(!check,changedUser);
   channel?.postMessage('login');
 }
 async function eraseLogin(tag){
   // Remove only this account's sync authorizations. Keep unbound guest
   // invitations and every local journey, also when signed out offline.
   generation++;
   if(tag){
     await db('logout',tag);
     for(const [id,m] of links)if(m.accountTag===tag){links.delete(id);issues.delete(id)}
   }
   await vault('readwrite',store=>{
     const get=store.get('account');
     get.onsuccess=()=>{if(get.result?.tag===tag)store.delete('account')};
     return get;
   });
   channel?.postMessage('logout');changed();
 }
 if(channel)channel.onmessage=()=>{
   generation++;
   if(panel)close();
   refresh().then(changed,()=>{});
 };
 async function request(user,path,body){
   await exact(user);
   try{
     const result=await api(path,user.token,body);
     await exact(user);
     return result;
   }catch(e){
     if(e.status===401&&await sameLogin(user)){
       await eraseLogin(user.tag);
       if(panel){if(sea)await home('请返回旅行库重新登录。');else login()}
     }
     throw e;
   }
 }
 function field(parent,label,type,placeholder,limit,autofill='off'){
   const el=node('input',node('label',parent,label));
   el.type=type;el.placeholder=placeholder;el.maxLength=limit;
   el.autocapitalize='none';el.spellcheck=false;el.autocomplete=autofill;
   return el;
 }
 function enter(input,submit){
   input.enterKeyHint='done';
   input.onkeydown=e=>{
     if(e.key==='Enter'&&!e.isComposing){e.preventDefault();submit.click()}
   };
 }
 function prompt(title,copy,yes,action,back,danger=false){
   const main=layout(title,back);
   const card=node('section',main,undefined,'card');
   hint(card,copy);
   button(card,yes,action,danger?'danger':'primary');
   button(card,'取消',back,'plain');
 }
 let lastSent=0;
 function login(address='',next=null){
   const main=layout('账号与云端',false);
   const hero=node('div',main,undefined,'hero');
   node('small',hero,'TRIPBOOK   /   云端旅行');
   node('h2',hero,'换一台手机，接着旅行');
   hint(hero,'只同步你选择的旅行。不登录也能扫码加入，继续使用本机资料。');
   const card=node('div',main,undefined,'card');
   node('h3',card,'邮箱注册或登录');
   const email=field(card,'邮箱地址','email','name@example.com',254,'email');
   email.value=address;email.inputMode='email';
   const send=button(card,'发送验证码',async()=>{
     const value=email.value.trim().toLowerCase();
     ensure(value&&email.validity.valid&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),'请填写有效的邮箱地址。');
     ensure(!await localSetting('account'),changedUser);
     announce('正在发送验证码…');
     ensure((await api('auth/send','',{email:value}))?.ok);
     lastSent=Date.now();
     verify(value,next);
   },'primary');
   enter(email,send);
   hint(card,'首次验证后自动注册。只有你主动选择的旅行会上传。');
   button(main,'继续使用本机旅行',close,'plain');
   if(!navigator.onLine)announce('已离线。请联网后登录。');
 }
 function verify(email,next){
   const back=()=>login(email,next),main=layout('验证邮箱',back);
   const card=node('section',main,undefined,'card');
   node('h3',card,'查看你的收件箱');
   node('strong',card,email,'identity');
   hint(card,'请输入邮件中的 6 位验证码。没收到时也请查看垃圾邮件。');
   const code=field(card,'验证码','text','6 位数字',6,'one-time-code');
   code.inputMode='numeric';code.pattern='[0-9]{6}';
   const device=field(card,'本机名称','text','例如 小林的手机',64);
   device.value=deviceName();
   const submit=button(card,'验证并登录',async()=>{
     const value=code.value.trim(),name=device.value.trim();
     ensure(/^\d{6}$/.test(value),'请输入 6 位数字验证码。');
     ensure(name&&name.length<=64,'请填写设备名称。');
     ensure(!await localSetting('account'),changedUser);
     announce('正在验证…');
     const reply=await api('auth/verify','',{email,code:value,device:name});
     code.value='';
     try{await saveLogin(reply,name)}
     catch(e){
       if(reply?.token)try{await api('auth/logout',reply.token,{})}catch{}
       if(e.message===changedUser)throw e;
       throw Error('此浏览器无法安全保存账号。请允许本机存储后重新登录。');
     }
     await refresh();
     if(next)await next();
     else await open('已登录。本机旅行仍保留，选择后才会同步。');
   },'primary');
   enter(code,submit);enter(device,submit);
   const tools=group(card);
   button(tools,'更换邮箱',back,'plain');
   const resend=button(tools,'重新发送',async()=>{
     ensure(Date.now()-lastSent>=60000,'请稍后再试。');
     ensure((await api('auth/send','',{email}))?.ok);
     code.value='';lastSent=Date.now();countdown();announce('新验证码已发送。');
   },'plain');
   function countdown(){
     if(!resend.isConnected)return;
     const left=Math.ceil((60000-(Date.now()-lastSent))/1000);
     resend.disabled=left>0;resend.textContent=left>0?left+' 秒后重发':'重新发送';
     if(left>0)setTimeout(countdown,1000);
   }
   countdown();
 }
 function logout(user,local=false){
   const back=()=>open();
   const onlyLocal=local||!navigator.onLine;
   prompt('退出登录',user.email+' · 将保留全部本机旅行和未绑定的扫码共享，其他人使用本机仍能看到这些资料。账号旅行会停止同步。'+
     (onlyLocal?'离线退出只清除此设备的凭证，请用其他已登录设备撤销此会话。':'重新登录后可从云端恢复为新副本。'),
     onlyLocal?'仅清除本机登录':'确认退出',async()=>{
       if(!onlyLocal){
         try{await request(user,'auth/logout',{})}
         catch(e){
           if(e.status===401)throw e;
           logout(user,true);throw Error('暂时连不上服务。可稍后重试，或只清除本机登录。');
         }
       }
       await eraseLogin(user.tag);
       login();announce('已退出登录，旅行仍保存在本机。');
     },back,true);
 }
 async function sessions(user,notice=''){
   const main=layout('登录设备',()=>open());
   announce('正在读取登录设备…');
   const data=await request(user,'auth/me');
   ensure(data?.account===user.account&&Array.isArray(data.sessions));
   hint(main,'远程退出将停止对方访问你的云端旅行，不能删除已下载的本机资料。');
   for(const s of data.sessions){
     const card=node('section',main,undefined,'card');
     const row=node('div',card,undefined,'strip');
     node('strong',row,s.device);
     if(s.current)node('span',row,'本机','tag');
     hint(card,'登录于 '+time(s.added));
     if(s.current)button(card,'退出登录',()=>logout(user),'plain');
     else button(card,'远程退出',()=>prompt('远程退出','停止「'+s.device+'」上的登录和该会话的旅行同步。','确认退出',async()=>{
       ensure((await request(user,'auth/revoke',{id:s.id}))?.ok);
       await sessions(user,'该设备已退出。');
     },()=>sessions(user),true),'danger');
   }
   announce(notice);
 }
 const time=ms=>new Date(ms).toLocaleString('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
 const localTrip=room=>[...links.values()].find(t=>t.room===room&&!t.revoked);
 const available=()=>books().filter(t=>!links.has(t.id));
 function choose(card,items,caption='选择本机旅行'){
   const select=node('select',node('label',card,caption));
   for(const t of items){
     const option=node('option',select,t.title+(t.start?' · '+t.start:'')+(t.archived?' · 已归档':''));
     option.value=t.id;if(t.id===active())option.selected=true;
   }
   return select;
 }
 async function accountLink(user,choice,device){
   const epoch=generation,owner=!!choice.id;
   ensure(device&&device.length<=64,'请填写设备名称。');
   await flush();await refresh();valid(epoch);
   if(owner)ensure(!links.has(choice.id),'该旅行已开启同步。');
   else ensure(!localTrip(choice.room),'本机已经关联了这趟旅行。');
   ensure(engine.safe(choice.id),'请先完成编辑，再进行同步。');
   const raw=owner?snapshot(choice.id):'';
   const reply=owner?
     await request(user,'cloud/create',{trip:parse(raw),device}):
     await request(user,'cloud/restore',{room:choice.room,device});
   ensure(/^[\w-]{43}$/.test(reply?.token)&&typeof reply.room==='string');
   try{
     valid(epoch);rev(reply.revision);
     ensure(owner?reply.owner===true:reply.room===choice.room);
     ensure(!localTrip(reply.room),'本机已经关联了这趟旅行。');
     const item=owner?{id:choice.id,snapshot:raw}:parse(engine.apply('','',size(json(reply.trip)),false));
     await flush();await exact(user);valid(epoch);
     const m={id:item.id,device,owner:reply.owner,role:roleOf(reply),accountTag:user.tag,auto:true,token:reply.token,
       room:reply.room,revision:reply.revision,time:Date.now(),base:item.snapshot,title:parse(item.snapshot).title};
     await writeState(m,epoch);
     return m;
   }catch(e){
     // Never call leave here. A restored owner can be the room administrator.
     try{await api('cloud/detach',user.token,{token:reply.token})}catch{}
     throw e;
   }
 }
 function createOrBackup(user,backup,back){
   const main=layout(backup?'备份旅行':'开启云同步',back);
   const card=node('section',main,undefined,'card');
   node('small',card,user.email);
   const items=backup?books():available();
   if(!items.length){
     hint(card,backup?'旅行库还是空的。':'本机旅行均已关联，可在账号页查看和绑定已有共享。');
     button(card,'返回',back);return;
   }
   const select=choose(card,items);
   hint(card,backup?'保存当前版本，之后的修改不会自动写入这份备份。':'开启后，这趟旅行会持续同步，可在另一台设备登录后恢复。');
   hint(card,privateScope);
   button(card,backup?'确认备份':'确认开启',async()=>{
     const id=select.value;await flush();
     announce(backup?'正在备份…':'正在开启云同步…');
     if(backup){
       ensure((await request(user,'cloud/backup',{trip:parse(snapshot(id))}))?.ok);
       await open('已备份，进入「云端备份」可查看历史版本。');
     }else{
       const m=await accountLink(user,{id},user.device);
       settings(m,'云同步已开启。切换到其他设备后，用同一邮箱登录并恢复。',()=>open());
     }
   },'primary');
 }
 function restore(user,room){
   prompt('恢复云端旅行','「'+room.title+'」· '+roleName(room)+'。将在本机新增一趟持续同步的旅行，已有资料不变。','确认恢复',async()=>{
     announce('正在恢复…');
     const m=await accountLink(user,{room:room.room},user.device);
     await open('已恢复「'+m.title+'」，请到旅行库查看。');
   },()=>open());
 }
 async function bind(m){
   const user=await identity();
   if(!user)return login('',()=>bind(m));
   const back=()=>open();
   prompt('绑定到账号','将「'+m.title+'」的'+roleName(m)+'权限绑定到 '+user.email+'。登录其他设备即可恢复。'+
     (m.owner?'此账号会保存旅行更新的历史备份。':'权限和退出操作将影响同一账号的所有设备。'),'确认绑定',async()=>{
       const epoch=generation;
       await refresh();valid(epoch);
       ensure(links.get(m.id)?.token===m.token&&!links.get(m.id)?.accountTag,'本机授权已变化，请重新打开。');
       const result=await request(user,'cloud/bind',{token:m.token});
       ensure(result?.room===m.room&&result.owner===m.owner);
       // Keep the last acknowledged role until pull. A viewer promoted
       // during binding must archive private edits before gaining write access.
       await writeState({...links.get(m.id),accountTag:user.tag},epoch);
       await open('已绑定「'+m.title+'」，其他设备登录后可恢复。');
   },back);
 }
 async function detach(m){
   const user=await identity();
   ensure(user&&user.tag===m.accountTag,changedUser);
   try{ensure((await request(user,'cloud/detach',{token:m.token}))?.ok)}
   catch(e){if(e.status!==403)throw e}
 }
 async function backups(user,notice=''){
   const main=layout('云端备份',()=>open());
   announce('正在读取备份…');
   const data=await request(user,'cloud/list');
   ensure(Array.isArray(data?.backups));
   hint(main,'账号保留最近 30 份自动与手动备份。恢复会新增独立的本机副本，不会覆盖已有旅行或改变云端版本。');
   button(main,'备份本机旅行',()=>createOrBackup(user,true,()=>backups(user)),'primary');
   if(!data.backups.length)hint(main,'还没有备份。开启云同步后，你管理的旅行更新时会自动保存历史版本。');
   for(const b of data.backups){
     const card=node('section',main,undefined,'card');
     node('small',card,(b.revision?'自动 · 版本 '+b.revision:'手动')+' · '+time(b.created));
     node('h3',card,b.title);
     const row=group(card);
     button(row,'恢复副本',()=>prompt('恢复备份','将「'+b.title+'」在 '+time(b.created)+' 的备份另存为本机旅行，不自动关联共享。','确认恢复',async()=>{
       announce('正在恢复备份…');
       const result=await request(user,'cloud/read',{id:b.id});
       engine.apply('','',size(json(result.trip)),false);
       await flush();await open(restored);
     },()=>backups(user)),'primary');
     button(row,'删除',()=>prompt('删除备份','永久删除「'+b.title+'」在 '+time(b.created)+' 的这一份备份，不影响本机与其他版本。','确认删除',async()=>{
       ensure((await request(user,'cloud/delete',{id:b.id}))?.ok);
       await backups(user,'已删除这一份备份。');
     },()=>backups(user),true),'plain');
   }
   announce(notice);
 }
 async function open(notice=''){
   let user;
   try{user=await identity()}
   catch{
     const record=await localSetting('account');
     const main=layout('账号与云端',false);
     hint(main,'无法读取本机登录信息，现有旅行可以继续使用。');
     if(record)button(main,'清除失效登录',async()=>{await eraseLogin(record.tag);login()},'danger');
     return;
   }
   if(!user)return login();
   const back=()=>open(),main=layout('账号与云端',false);
   const hero=node('section',main,undefined,'hero');
   node('small',hero,'已登录 · '+user.device);
   node('h2',hero,user.email,'identity');
   const actions=group(hero);
   button(actions,'开启云同步',()=>createOrBackup(user,false,back),'light');
   button(actions,'立即备份',()=>createOrBackup(user,true,back),'ghost');
   const tools=group(main);
   const history=button(tools,'云端备份',()=>backups(user));
   button(tools,'登录设备',()=>sessions(user));
   const heading=node('div',main,undefined,'strip');
   const title=node('h3',heading,'云端旅行');
   button(heading,'刷新',back,'plain');
   const trips=node('div',main,undefined,'stack');
   const old=[...links.values()].filter(m=>!m.accountTag&&!m.revoked);
   if(old.length){
     node('h3',main,'已有共享');
     hint(main,'单独绑定你想在其他设备上恢复的旅行。没有绑定的旅行仍按原方式同步。');
     for(const m of old){
       const row=node('div',main,undefined,'strip');
       node('strong',row,m.title);
       button(row,'绑定到账号',()=>bind(m));
     }
   }
   hint(main,'同步与云端备份不含照片、聊天和密钥。请另外导出本机旅行库。');
   button(main,'退出登录',()=>logout(user),'plain');
   if(!navigator.onLine)return announce('已离线。可继续使用本机旅行，联网后再查看云端。');
   announce('正在读取云端旅行…');
   const data=await request(user,'cloud/list');
   ensure(Array.isArray(data.rooms)&&Array.isArray(data.backups));
   title.textContent='云端旅行 · '+data.rooms.length;
   history.textContent='云端备份 · '+data.backups.length;
   if(!data.rooms.length)hint(trips,'这里会显示你选择同步或已绑定的旅行。新设备登录后，可逐趟恢复到本机。');
   for(const r of data.rooms){
     const m=localTrip(r.room);
     const card=node('section',trips,undefined,'card');
     const top=node('div',card,undefined,'strip');
     node('small',top,roleName(r)+' · 版本 '+r.revision);
     node('span',top,m?'本机已关联':'可恢复',m?'tag':'attention');
     node('h3',card,r.title);
     if(!m)button(card,'恢复到本机',()=>restore(user,r),'primary');
     else button(card,'管理共享',()=>settings(m,'',back));
   }
   announce(notice);
 }
 return {open,identity,bind,detach,signIn:next=>login('',next),create:(user,id,device)=>accountLink(user,{id},device)};
}
