// Inserted into the private sync closure by build.mjs. The standalone HTML
// and the local-only edition never initialize an account or contact an API.
function accountClient(){
 const changedUser='当前账号已切换，请重新打开账号页面。';
 const privateScope='含所有方案、清单、同行人称呼、账本、带昵称的近期修改和账目回收站。照片、聊天、密钥与设备授权留在本机。';
 const restored='已另存到本机，原有旅行未改变。';
 const deviceName=()=>/Android/i.test(navigator.userAgent)?'我的安卓手机':/iPad/i.test(navigator.userAgent)?'我的 iPad':'我的 iPhone';
 const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('tripbook-account-v1'):null;
 // A login tag is random, local only and independent of the credential. It
 // guards against stale screens, including signing out and back into the same account.
 const sameLogin=async user=>(await localSetting('account'))?.tag===user.tag;
 const exact=async user=>ensure(user&&!stopping&&(!activeLogin||activeLogin.tag===user.tag)&&await sameLogin(user),changedUser);
 const namePattern=/^(?=.*[a-zA-Z0-9\u4e00-\u9fff])[a-zA-Z0-9_\u4e00-\u9fff-]{3,24}$/;
 const nameGuide='用户名可用 3–24 位汉字、字母、数字、下划线或短横线，至少包含一个汉字、字母或数字。';
 const displayName=user=>user.username||'旧版账号';
 const profileFields=reply=>({
   nickname:String(reply.nickname||reply.username||''),avatar:reply.avatar||'sea',
   profileId:String(reply.profileId||''),isAdmin:reply.isAdmin===true
 });
 async function identity(){
   const record=await localSetting('account');
   if(!record)return null;
   const user=parse(await unseal(record));
   ensure(user.tag===record.tag&&typeof user.account==='string'&&user.account.length&&Number.isFinite(user.expires)&&/^[\w-]{43}$/.test(user.token));
   // A still authenticated 3.4 session can choose its own username. Never
   // derive that name from, or present a sign-in field for, the old email.
   ensure(namePattern.test(user.username||'')||(!user.username&&typeof user.email==='string'));
   if(activeLogin)ensure(user.tag===activeLogin.tag&&user.account===activeLogin.account,changedUser);
   return user;
 }
 async function saveLogin(reply,device,existing=null){
   ensure(reply?.account&&namePattern.test(reply.username||'')&&/^[\w-]{43}$/.test(reply.token)&&Number.isFinite(reply.expires));
   const tag=existing?.tag||Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
   // Allow-list the saved fields. Credentials typed into the form and the
   // one-time recovery code must never be serialized into the device vault.
   const record={tag,...await seal(json({account:reply.account,username:reply.username,token:reply.token,expires:reply.expires,device,tag,scoped:true,...profileFields(reply)}))};
   const prior=await vault('readwrite',store=>{
     const current=store.get('account');
     current.onsuccess=()=>{
       if(existing?current.result?.tag===tag:!current.result)store.put(record,'account');
     };
     return current;
   });
   ensure(existing?prior?.tag===tag:!prior,changedUser);
   if(!existing)channel?.postMessage('login');
 }
 async function eraseLogin(tag){
   // Retain the account's sync bases and local edits for reauthentication.
   generation++;
   await vault('readwrite',store=>{
     const get=store.get('account');
     get.onsuccess=()=>{if(get.result?.tag===tag)store.delete('account')};
     return get;
   });
   channel?.postMessage('logout');await restart();
 }
 if(channel)channel.onmessage=async()=>{
   if(activeLogin&&!await sameLogin(activeLogin))await restart();
   else if(!activeLogin&&await localSetting('account'))await restart();
 };
 async function request(user,path,body,timeout){
   await exact(user);
   try{
     const result=await api(path,user.token,body,timeout);
     await exact(user);
     return result;
   }catch(e){
     // A spent trip invitation is independent of the login credential.
     if(e.status===401&&path!=='join'&&await sameLogin(user))await eraseLogin(user.tag);
     throw e;
   }
 }
 async function verify(){
   if(!activeLogin||stopping)return;
   if(Date.now()>=activeLogin.expires)return eraseLogin(activeLogin.tag);
   if(!navigator.onLine)return;
   if(verifying)return verifying;
   const user=activeLogin;
   verifying=(async()=>{
     let data;
     try{data=await request(user,'auth/me',undefined,5000)}
     catch(e){
       if(stopping||!e.status||e.status>=500||e.status===429)return;
       throw e;
     }
     ensure(data?.account===user.account&&Number.isFinite(data.expires));
     const fields={username:data.username,expires:data.expires,...profileFields(data)};
     if(data.username&&Object.keys(fields).some(k=>fields[k]!==user[k])){
       await saveLogin({...user,...fields},user.device,user);
       Object.assign(user,fields);
       changed();
     }
   })();
   try{await verifying}finally{verifying=null}
 }
 function field(parent,label,type,placeholder,limit,autofill='off'){
   const el=node('input',node('label',parent,label));
   el.type=type;el.placeholder=placeholder;if(limit)el.maxLength=limit;
   el.autocapitalize='none';el.spellcheck=false;el.autocomplete=autofill;
   return el;
 }
 function enter(card,submit){
   const fields=[...card.querySelectorAll('input')];
   fields.forEach((input,index)=>{
     const next=fields[index+1]?.closest('details')?null:fields[index+1];
     input.enterKeyHint=next?'next':'done';
     input.onkeydown=e=>{
       if(e.key!=='Enter'||e.isComposing)return;
       e.preventDefault();
       if(next)next.focus();
       else submit.click();
     };
   });
 }
 function checkField(input,ok,message){
   if(!ok&&input.closest('.ts-welcome')){
     const fold=input.closest('details');
     if(fold)fold.open=true;
     input.setAttribute('aria-invalid','true');
     input.focus({preventScroll:true});
   }
   ensure(ok,message);
 }
 function decorate(input,icon){
   input.parentElement.classList.add('ts-field');
   input.before(glyph(icon));
 }
 function prompt(title,copy,yes,action,back,danger=false){
   const main=layout(title,back);
   const card=node('section',main,undefined,'card');
   hint(card,copy);
   button(card,yes,action,danger?'danger':'primary');
   button(card,'取消',back,'plain');
 }
 const codeValid=value=>typeof value==='string'&&/^[A-Z0-9]{4}(?:-[A-Z0-9]{4}){7}$/.test(value);
 function nameField(parent,value,creating){
   const input=field(parent,'用户名','text',creating?'3–24 个字符':'',0,'username');
   input.value=value;input.autocorrect='off';input.name='username';
   decorate(input,'person');
   if(creating)input.title='可用汉字、字母、数字、_ 和 -，英文不分大小写。';
   return input;
 }
 function passwordField(parent,title,placeholder,autofill='new-password'){
   const item=node('div',parent,undefined,'password');
   const input=field(item,title,'password',placeholder,0,autofill);
   input.autocorrect='off';input.name=autofill==='off'?'recovery-code':autofill;
   decorate(input,autofill==='off'?'key':'lock');
   const toggle=button(item,undefined,()=>{
     const hide=input.type==='text';
     input.type=hide?'password':'text';
     toggle.replaceChildren(glyph(hide?'eye':'hidden'));
     toggle.setAttribute('aria-label',(hide?'显示':'隐藏')+title);
   },'plain');
   toggle.append(glyph('eye'));
   toggle.setAttribute('aria-label','显示'+title);
   toggle.onpointerdown=e=>{if(document.activeElement===input)e.preventDefault()};
   return input;
 }
 function pair(parent,first='新密码'){
   const one=passwordField(parent,first,'10–128 个字符');
   const two=passwordField(parent,'确认密码','');
   return {read(){
     const value=one.value,n=[...value].length;
     checkField(one,n>=10&&n<=128&&value.trim(),'密码需要 10–128 个字符，不能全为空白。');
     checkField(two,value===two.value,'两次输入的密码不一致。');
     return value;
   }};
 }
 function scrub(card){
   for(const input of card.querySelectorAll('.ts-password input'))input.value='';
 }
 function clearPreviews(){
   for(const input of panel?.querySelectorAll('.ts-password input')||[]){
     input.type='password';
     const toggle=input.closest('.ts-password').querySelector('button');
     toggle.replaceChildren(glyph('eye'));
     toggle.setAttribute('aria-label',toggle.getAttribute('aria-label').replace(/^隐藏/,'显示'));
   }
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clearPreviews()});
 window.addEventListener('pagehide',()=>{
   if(panel?.querySelector('.ts-password,.ts-rescue')){
     const invite=panel.querySelector('input[name=registration]');
     if(invite)invite.value='';
     scrub(panel);close();
   }
 });
 // Keep the recovery code only in this confirmation screen. Never copy it
 // automatically, serialize it, or let an accidental backdrop tap discard it.
 function showRecovery(code,name,copyText,done){
   ensure(codeValid(code),'无法显示恢复码。请登录后在「更新恢复码」中重新生成。');
   const main=layout('保存恢复码',false);
   panel.querySelector('.ts-heading button')?.remove();
   const card=node('section',main,undefined,'rescue');
   node('span',card,'仅显示这一次','attention');
   node('h2',card,name);
   hint(card,copyText);
   const text=node('code',card,code);
   const toggle=button(card,'隐藏恢复码',()=>show(text.hidden),'plain');
   const show=visible=>{
     text.textContent=visible?code:'';
     text.hidden=!visible;
     toggle.textContent=visible?'隐藏恢复码':'查看恢复码';
   };
   const hide=()=>{if(document.hidden)show(false)};
   document.addEventListener('visibilitychange',hide);
   const dispose=()=>{
     document.removeEventListener('visibilitychange',hide);watch.disconnect();
     code='';text.textContent='';
   };
   const watch=new MutationObserver(()=>{if(!card.isConnected)dispose()});
   watch.observe(panel,{childList:true});watch.observe(document.body,{childList:true});
   hide();
   button(card,'复制恢复码',async()=>{
     try{
       await navigator.clipboard.writeText(code);
       announce('已复制，请粘贴到自己的密码管理器。');
     }catch{show(true);announce('浏览器未允许复制。请长按恢复码手动复制。',true)}
   });
   hint(main,'请妥善保存用户名和恢复码，用于找回密码。勿发给他人。');
   button(main,'我已保存，继续',async()=>{
     dispose();
     if(panel)layout('账号与云端',false);
     await done();
   },'primary');
 }
 async function signedIn(reply,device,next,registered){
   try{await saveLogin(reply,device)}
   catch(e){
     if(reply?.token)try{await api('auth/logout',reply.token,{})}catch{}
     if(registered&&codeValid(reply?.recoveryCode)){
       return showRecovery(reply.recoveryCode,reply.username,'已注册。本机未能保存登录，请先保管好恢复码，再重新登录。',()=>open());
     }
     if(e.message===changedUser)throw e;
     throw Error('此浏览器无法保存登录。请允许本机存储后重新登录。');
   }
   const finish=async()=>{
     if(locked())return finishLogin(await identity());
     if(next)await next();else await open();
   };
   if(registered)return showRecovery(reply.recoveryCode,reply.username,'注册成功。恢复码可用一次，之后会生成新码。',finish);
   await finish();
 }
 function registrationNote(card,readInvite){
   const info=node('aside',card,undefined,'enroll');
   node('strong',info,'核对服务器 · '+location.host);
   if(/Android/i.test(navigator.userAgent)&&/^[a-z0-9.-]+(?::[0-9]+)?$/i.test(location.host)){
     const row=group(info);
     button(row,'打开安卓 App',()=>{
       // Android resolves only this explicit package. Do not place the code in
       // an external fallback URL or pass anything typed in the web form.
       location.href='intent://register/'+location.host+'/'+readInvite()+'#Intent;scheme=tripbook;package=cn.niko.tripbook;end';
     },'primary');
     button(row,'复制注册链接',()=>copy(registerBase+readInvite(),'请在安卓 App 的登录页导入链接。'),'light');
     hint(info,'打不开 App？复制链接到登录页，或在下方注册。');
   }else if(/iPhone|iPad|iPod/i.test(navigator.userAgent)&&!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches){
     hint(info,'注册后可将本站添加到主屏幕。打开图标后用同一账号登录。');
   }else hint(info,'已填好邀请码，请确认是管理员提供的地址。');
 }
 function login(value='',next=null,register=false,code=''){
   const main=layout(register?'注册':'登录',false);
   const sheet=main.closest('.ts-sheet');sheet.classList.add('ts-welcome');
   const hero=node('div',main,undefined,'scenery');
   if(register)sheet.classList.add('ts-register');
   const brand=node('small',hero,'TripBook');
   brand.prepend(glyph('waves'));
   node('h2',hero,'旅行手记');
   const card=node('section',main,undefined,'card');
   if(pending)hint(card,'登录后确认同行邀请。').className='ts-info';
   if(window.tripSetupRequested&&!register){
     const notice=node('div',card,undefined,'info');
     hint(notice,'请核对新地址 '+location.host+'。已有账号请直接登录，旧地址的本机资料不会自动转入。');
     if(!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches)
       hint(notice,'iPhone 建议先用 Safari 分享到主屏幕，再从新图标登录。请保留旧图标。');
   }
   const inviteValue=()=>invite.value.replace(/[\s-]/g,'').toUpperCase();
   function readInvite(){
     if(invite.value.includes('://'))checkField(invite,false,'仅接受本站注册链接。其他服务器请直接打开原链接。');
     const token=inviteValue();
     checkField(invite,/^[A-Z0-9]{20}$/.test(token),'请输入 20 位注册邀请码。旅行邀请链接用于登录后加入行程。');
     return token;
   }
   if(register&&code)registrationNote(card,readInvite);
   const tabs=node('div',card,undefined,'switch');
   const user=nameField(card,value,register);
   for(const [title,mode] of [['登录',false],['注册',true]]){
     const tab=button(tabs,title,()=>{
       if(mode===register)return;
       const keep=register&&code?inviteValue():code;
       login(user.value,next,mode,/^[A-Z0-9]{20}$/.test(keep)?keep:'');
     });
     tab.setAttribute('aria-pressed',String(mode===register));
   }
   const password=register?null:passwordField(card,'密码','','current-password');
   const fresh=register?pair(card,'密码'):null;
   const invite=register?field(card,'注册邀请码','text','20 位邀请码或本站注册链接',512):null;
   if(invite){
     invite.autocorrect='off';invite.name='registration';
     invite.value=code;
     invite.oninput=()=>{
       const pasted=enrollment(invite.value.trim());
       if(pasted)invite.value=pasted;
     };
     decorate(invite,'ticket');
   }
   const options=node('div',card,undefined,'options');
   const details=node('details',options,undefined,'device');
   const summary=node('summary',details);
   summary.append(glyph('device'));
   const label=node('span',summary);
   const device=field(details,'本机名称','text','例如 小林的手机',64);
   const refreshName=()=>{
     label.textContent=device.value.trim()||'本机名称';
     summary.setAttribute('aria-label','本机名称 · '+device.value.trim());
   };
   device.oninput=refreshName;
   device.value=deviceName();refreshName();
   if(!register)button(options,'忘记密码',()=>credentials('reset',null,user.value,next),'plain');
   card.oninput=()=>{
     const invalid=card.querySelector('[aria-invalid="true"]');
     if(invalid){invalid.removeAttribute('aria-invalid');announce('')}
   };
   const submit=button(card,register?'注册并登录':'登录账号',async()=>{
     card.querySelector('[aria-invalid="true"]')?.removeAttribute('aria-invalid');
     const username=user.value.trim(),name=device.value.trim();
     checkField(user,namePattern.test(username),username?nameGuide:'请输入用户名。');
     const secret=register?fresh.read():password.value;
     const inviteCode=register?readInvite():null;
     if(!register)checkField(password,secret&&[...secret].length<=128,'请输入密码。');
     checkField(device,name&&[...name].length<=64,'请填写设备名称。');
     ensure(!await localSetting('account'),changedUser);
     announce(register?'正在注册…':'正在登录…');
     const reply=await api(register?'auth/register':'auth/login','',{username,password:secret,device:name,...(register?{inviteCode}:{})});
     if(invite)invite.value='';scrub(card);await signedIn(reply,name,next,register);
   },'primary');
   enter(card,submit);
   if(register){
     button(options,'检查注册连接',async()=>{
       announce('仅检查网络，不发送账号、密码或邀请码。');
       const result=await api('auth/register','',{probe:'connection'});
       ensure(result?.service==='tripbook'&&result.registration==='invite','未收到预期结果，请切换网络再试。');
       announce('注册服务连接正常，未提交账号、密码或邀请码。');
     },'plain');
   }
   if(!navigator.onLine)announce('已离线。请联网后登录。');
 }
 function legacy(user,notice=''){
   const main=layout('账号与云端',false);
   const card=node('section',main,undefined,'card');
   node('h2',card,'为原账号设置登录方式');
   hint(card,'在这台仍登录的设备上设置用户名和密码，原有旅行、备份及权限都会保留。设置前请勿退出登录。');
   button(card,'设置用户名和密码',()=>credentials('setup',user),'primary');
   button(main,'重新检查',()=>open(),'plain');
   button(main,'退出登录',()=>logout(user),'plain');
   announce(notice);
 }
 function credentials(mode,user,value='',next=null){
   const reset=mode==='reset',setup=mode==='setup',rotate=mode==='recovery';
   const title=reset?'找回密码':setup?'设置用户名和密码':rotate?'更新恢复码':'修改密码';
   const back=reset?()=>login(value,next):()=>open();
   const main=layout(title,back),card=node('section',main,undefined,'card');
   if(user)identify(main,user);
   const notice=reset?'重置后所有设备将退出，旧恢复码失效。':
     setup?'原账号的旅行和备份都会保留。其他设备需要重新登录。':
     rotate?'生成新码后旧码立即失效，已登录设备不受影响。':
       '修改后其他设备将退出。请保存新恢复码，旧码失效。';
   hint(card,notice);
   const name=reset||setup?nameField(card,value,setup):null;
   const current=setup?null:reset?passwordField(card,'恢复码','输入或粘贴恢复码','off'):
     passwordField(card,'当前密码','','current-password');
   const fresh=rotate?null:pair(card,setup?'密码':'新密码');
   const submit=button(card,reset?'重置密码':setup?'保存并继续':rotate?'生成新恢复码':'确认修改',async()=>{
     const username=name?name.value.trim():user.username;
     ensure(namePattern.test(username),nameGuide);
     const password=fresh?.read();
     if(current)ensure(current.value,reset?'请填写恢复码。':'请输入当前密码。');
     let reply;
     if(reset){
       const recoveryCode=current.value.replace(/[\s-]/g,'').toUpperCase();
       ensure(/^[A-Z0-9]{32}$/.test(recoveryCode),'请输入完整的 32 位恢复码。');
       ensure(!await localSetting('account'),changedUser);
       announce('正在重置密码…');
       reply=await api('auth/reset','',{username,recoveryCode,newPassword:password});
     }else{
       if(mode==='change')ensure(password!==current.value,'请设置与原密码不同的新密码。');
       announce('正在保存…');
       const body=setup?{username,password}:rotate?{currentPassword:current.value}:
         {currentPassword:current.value,newPassword:password};
       reply=await request(user,'auth/'+mode,body);
     }
     ensure(reply?.ok);scrub(card);
     if(setup){
       try{await saveLogin({...user,username:reply.username},user.device,user)}
       catch{/* Keep the valid previous login. auth/me will reconcile its name on next open. */}
     }
     showRecovery(reply.recoveryCode,reply.username||username,reset?'密码已重置。请保存新恢复码，再用新密码登录。':
       setup?'已更新原账号，原有旅行和备份已保留。':rotate?'已生成新恢复码，旧码已失效。':'密码已修改，旧恢复码已失效。',async()=>{
         if(reset){login(username,next);announce('密码已重置，请用新密码登录。')}
         else if(setup&&locked())await finishLogin(await identity());
         else await open();
       });
   },'primary');
   enter(card,submit);
 }
 function logout(user,local=false,switching=false){
   const back=()=>open(),onlyLocal=local||!navigator.onLine;
   prompt(switching?'切换账号':'退出登录','即将退出「'+displayName(user)+'」。本机资料会保留，仅此账号重新登录后可见。'+
     (onlyLocal?'离线退出只清除此设备的登录，请在其他设备撤销此会话。':'联网后，未上传的修改将随原账号继续同步。'),
     onlyLocal?'仅清除本机登录':switching?'退出并切换':'确认退出',async()=>{
       try{await flush()}catch{throw Error('本机尚未保存，请先导出备份。')}
       if(!onlyLocal){
         try{await request(user,'auth/logout',{})}
         catch(e){
           if(stopping)return;
           logout(user,true,switching);throw Error('暂时连不上服务。可稍后重试，或只清除本机登录。');
         }
       }
       await eraseLogin(user.tag);
     },back,true);
 }
 async function sessions(user,notice=''){
   const main=layout('登录设备',()=>open());
   announce('正在读取登录设备…');
   const data=await request(user,'auth/me');
   ensure(data?.account===user.account&&Array.isArray(data.sessions));
   identify(main,user);
   for(const s of data.sessions){
     const card=node('section',main,undefined,'record');
     const info=node('div',card);
     node('strong',info,s.device);
     node('small',info,(s.current?'本机 · ':'')+time(s.added));
     if(s.current)button(card,'退出登录',()=>logout(user),'plain');
     else button(card,'远程退出',()=>prompt('远程退出','停止「'+s.device+'」上的登录和旅行同步。已下载的本机资料仍会保留。','确认退出',async()=>{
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
   if(owner&&queued(choice.id)){
     ensure(navigator.onLine,'本机已保留，请联网后再试。');
     // A successful create may outlive a lost HTTP response or a closed tab.
     // Persist the stop condition before sending this non-idempotent request.
     window.PWAStore.setItem('@sync:'+choice.id,'review');
     await window.PWAStore.flush();valid(epoch);await exact(user);
   }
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
     if(owner&&queued(choice.id))unqueue(choice.id);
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
   identify(main,user);
   const items=backup?books():available();
   if(!items.length){
     hint(card,backup?'暂无旅行。':'暂无可开启的旅行。已有共享可在账号页绑定。');
     button(card,'返回',back);return;
   }
   const select=choose(card,items);
   hint(card,backup?'只备份当前版本，之后的修改不会写入。':'开启后持续同步，其他设备可登录恢复。');
   hint(card,privateScope);
   button(card,backup?'确认备份':'确认开启',async()=>{
     const id=select.value;await flush();
     announce(backup?'正在备份…':'正在开启云同步…');
     if(backup){
       ensure((await request(user,'cloud/backup',{trip:parse(snapshot(id))}))?.ok);
       await open('已备份，进入「云端备份」可查看历史版本。');
     }else{
       const m=await accountLink(user,{id},user.device);
       settings(m,'云同步已开启。切换到其他设备后，用同一账号登录并恢复。',()=>open());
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
   if(!user.username)return legacy(user);
   const back=()=>open();
   prompt('绑定到账号','将「'+m.title+'」的'+roleName(m)+'权限绑定到 '+displayName(user)+'。登录其他设备即可恢复。'+
     (m.owner?'此账号会保存旅行更新的历史备份。':'权限和退出操作将影响同一账号的所有设备。'),'确认绑定',async()=>{
       const epoch=generation;
       await refresh();valid(epoch);
       ensure(links.get(m.id)?.token===m.token&&!links.get(m.id)?.accountTag,'本机授权已变化，请重新打开。');
       const result=await request(user,'cloud/bind',{token:m.token});
       ensure(result?.room===m.room&&result.owner===m.owner);
       // Keep the last acknowledged role until pull. A viewer promoted
       // during binding must archive private edits before gaining write access.
       await writeState({...links.get(m.id),accountTag:user.tag,revoked:false},epoch);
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
   hint(main,'保留最近 30 份。恢复为副本，不覆盖已有旅行。');
   button(main,'备份本机旅行',()=>createOrBackup(user,true,()=>backups(user)),'primary');
   if(!data.backups.length)hint(main,'暂无备份。云同步会自动备份你管理的旅行。');
   for(const b of data.backups){
     const card=node('section',main,undefined,'record');
     const info=node('div',card);
     node('strong',info,b.title);
     node('small',info,(b.revision?'自动 · 版本 '+b.revision:'手动'));
     node('small',info,time(b.created));
     const row=group(card);
     button(row,'恢复副本',()=>prompt('恢复备份','将「'+b.title+'」在 '+time(b.created)+' 的备份另存为本机旅行，不自动关联共享。','确认恢复',async()=>{
       announce('正在恢复备份…');
       const result=await request(user,'cloud/read',{id:b.id});
       engine.apply('','',size(json(result.trip)),false);
       await flush();await open(restored);
     },()=>backups(user)));
     button(row,'删除',()=>prompt('删除备份','永久删除「'+b.title+'」在 '+time(b.created)+' 的这一份备份，不影响本机与其他版本。','确认删除',async()=>{
       ensure((await request(user,'cloud/delete',{id:b.id}))?.ok);
       await backups(user,'已删除这一份备份。');
     },()=>backups(user),true),'plain');
   }
   announce(notice);
 }
 function securityPanel(user){
   const main=layout('账号与安全',()=>open());
   identify(main,user);
   hint(main,'登录有效期至 '+time(user.expires));
   const security=node('div',main,undefined,'menu');
   menuItem(security,'lock','修改密码',()=>credentials('change',user));
   menuItem(security,'key','更新恢复码',()=>credentials('recovery',user));
   menuItem(security,'device','登录设备',()=>sessions(user));
 }
 function profileEditor(user){
   const main=layout('个人资料',()=>open());
   const card=node('section',main,undefined,'card');
   node('small',card,user.username+(user.profileId?' · ID '+user.profileId:''));
   const nickname=field(card,'昵称','text','1–24 个字符');
   nickname.value=user.nickname||user.username;
   const choices=node('div',card,undefined,'avatars');
   let selected=user.avatar||'sea';
   for(const [id,name] of Object.entries(avatarNames)){
     const b=button(choices,name,()=>{
       selected=id;
       for(const el of choices.children)el.setAttribute('aria-pressed',String(el===b));
     });
     b.prepend(avatarIcon(id));b.setAttribute('aria-pressed',String(id===selected));
   }
   const save=button(main,'保存资料',async()=>{
     const name=nickname.value.trim();
     ensure(name&&[...name].length<=24,'昵称需要 1–24 个字符。');
     const data=await request(user,'auth/profile',{nickname:name,avatar:selected});
     ensure(data.profileId&&data.nickname&&Object.hasOwn(avatarNames,data.avatar));
     const next={...user,...profileFields(data)};
     await saveLogin(next,user.device,user);
     Object.assign(activeLogin,profileFields(next));
     window.dispatchEvent(new Event('tripprofile'));
     close();
   },'primary');
   enter(card,save);
   hint(main,'昵称与头像会同步，登录用户名不变。');
 }
 async function manageInvites(user,notice=''){
   const main=layout('注册邀请码',()=>open());
   const intro=node('section',main,undefined,'card');
   hint(intro,'仅用于注册。共享旅行请发同行邀请。');
   const row=group(intro);
   const number=(title,maximum,value)=>{
     const el=field(row,title,'number','');
     el.min='1';el.max=String(maximum);el.step='1';el.value=value;el.inputMode='numeric';
     return el;
   };
   const days=number('有效天数 · 1–30',30,'7'),uses=number('可用次数 · 1–10',10,'1');
   button(intro,'生成注册邀请码',async()=>{
     ensure(days.value&&days.validity.valid&&uses.value&&uses.validity.valid,'请填写 1–30 天、1–10 次。');
     const data=await request(user,'auth/invite',{days:String(+days.value),uses:String(+uses.value)});
     ensure(/^[A-Z0-9]{4}(?:-[A-Z0-9]{4}){4}$/.test(data.inviteCode));
     const ticket=layout('保存注册邀请码',false);
     const card=node('section',ticket,undefined,'ticket');
     node('small',card,'仅显示一次 · 编号 '+data.id.slice(-6));
     node('code',card,data.inviteCode);
     hint(card,'可用 '+data.remaining+' 次 · '+time(data.expires)+' 到期');
     if(location.protocol==='https:'){
       const link=registerBase+data.inviteCode.replaceAll('-','');
       node('strong',card,location.host);
       hint(card,'链接含服务器地址和邀请码，请只私发给受邀人。');
       button(card,'复制注册链接',()=>copy(link,'已复制注册链接，请私下发送。'),'primary');
     }
     button(card,'复制注册邀请码',()=>copy(data.inviteCode,'已复制，请私下发送给受邀人。'),location.protocol==='https:'?'plain':'primary');
     button(ticket,'完成',()=>manageInvites(user));
   },'primary');
   const rowTitle=node('h3',main,'有效邀请码');
   announce('正在读取…');
   const list=await request(user,'auth/invites');
   ensure(Array.isArray(list.invites));
   rowTitle.textContent+=' · '+list.invites.length;
   for(const data of list.invites){
     const card=node('section',main,undefined,'card'),line=node('div',card,undefined,'strip');
     node('strong',line,'编号 '+data.id.slice(-6)+' · 剩余 '+data.remaining+' 次');
     button(line,'撤销',()=>prompt('撤销注册码','撤销编号 '+data.id.slice(-6)+' 的注册码？已注册账号不受影响。','确认撤销',async()=>{
       ensure((await request(user,'auth/cancel',{id:data.id})).ok);
       await manageInvites(user,'邀请码已撤销。');
     },()=>manageInvites(user),true),'plain');
     hint(card,time(data.expires)+' 到期');
   }
   announce(notice);
 }

 // A normal user fetches only their own policy. The directory is requested
 // exclusively while an administrator is looking at the management sheet.
 // Do not cache credentials, permissions or the roster in the travel store.
 let aiRead=0;
 function aiAccess(notice='',error=false){
   const main=layout(activeLogin?.isAdmin?'API 授权管理':'API 用量与授权',false);
   main.classList.add('ts-ai');
   const card=node('section',main,undefined,'card');
   const strip=node('div',card,undefined,'strip'),lead=node('div',strip);
   node('small',lead,'DeepSeek · 我的账号','ai-title');
   node('h2',lead,'正在核对…','ai-state').setAttribute('aria-live','polite');
   button(strip,'刷新',()=>{void refreshAI()}).prepend(glyph('sync'));
   node('p',card,undefined,'ai-info');
   node('div',main,undefined,'ai-list');
   explain(main,'更换后，其他设备何时生效？',
     '同一账号的设备联网后获取新设置。旧版请先升级。管理员的密钥仅保存在 Windows 服务端。',
     '在「我的 → DeepSeek 设置」管理个人密钥和高德联查。每次发送前会核对授权，个人直连不计入管理员额度。');
   void refreshAI();
   if(notice)announce(notice,error);
 }
 function confirmAI(user,item,revision){
   const grant=item.mode==='personal';
   const mode=grant?'shared':'personal',label=item.username||'ID '+item.profileId;
   const target='账号「'+label+'」';
   const copy=grant?target+'将通过服务器调用 DeepSeek，费用由管理员承担。密钥不会下发。':
     target+'将停止使用管理员的额度，需在各自设备上配置自己的密钥。';
   ++aiRead;
   prompt(grant?'授权使用管理员密钥':'撤销共享授权',copy,grant?'确认授权':'确认撤销',async()=>{
     try{
       const data=await request(user,'ai/assign',{profileId:item.profileId,mode,revision});
       ensure(data?.users?.some(row=>row.profileId===item.profileId&&row.mode===mode));
       aiAccess(target+(grant?'已获授权。':'已改为自行配置。'));
     }catch(e){
       if(stopping||activeLogin?.tag!==user.tag)return;
       aiAccess(e.status===409?'设置已有变化，请核对最新状态再操作。':'未能确认操作结果，请刷新核对。',true);
     }
   },()=>aiAccess(),!grant);
 }
 function aiUsers(list,user,data){
   const {users,configured,revision}=data;
   const title=node('div',list,undefined,'strip');
   node('h3',title,'账号授权');
   node('small',title,'共享 '+users.filter(row=>row.mode==='shared').length+' / '+users.length);
   if(!configured)hint(list,'请先在 Windows 管理页设置管理员密钥。');
   const group=node('div',list,undefined,'ai-members');
   function add(item){
     const row=node('div',group,undefined,'strip'),info=node('div',row);
     const me=item.profileId===user.profileId,shared=item.mode==='shared';
     const name=item.nickname||item.username||'未设置用户名';
     node('strong',info,name+(me?'（我）':''));
     node('small',info,(item.username&&item.username!==name?item.username:'ID '+item.profileId)+
       ' · '+(shared?'管理员提供':'自行配置'));
     const change=button(row,shared?'撤销':'授权',()=>confirmAI(user,item,revision),shared?'plain':'');
     change.disabled=!shared&&!configured;
   }
   // Keep the current page through a background refresh.
   const more=button(list,'显示更多账号',()=>append(20));
   function append(count){
     const start=group.childElementCount;
     users.slice(start,start+count).forEach(add);
     list.dataset.shown=group.childElementCount;
     if(group.childElementCount===users.length)more.remove();
   }
   append(Math.max(20,Number(list.dataset.shown)||0));
 }
 // Windows 3.12+ reports counts for server-routed calls, never queries or keys.
 const apiProviders=[
   {id:'deepseek',mode:'mode',configured:'configured',name:'DeepSeek',counter:'todayDeepseek'},
   {id:'amap',mode:'mapMode',configured:'mapConfigured',name:'高德',counter:'todayAmap'}
 ];
 const sourceName=mode=>mode==='shared'?'管理员提供':'自行配置';
 function summaryOf(person){
   return apiProviders.map(p=>p.name+' '+(person[p.mode]==='shared'?'共享':'自配')).join('　');
 }
 function apiUsage(parent,report,global=false){
   const {usage:u,limits:l,warnings:w}=report;
   if(!u||!l)return;
   const n=x=>Number.isSafeInteger(x)&&x>=0?x.toLocaleString('zh-CN'):'—';
   const pair=(x,y)=>n(x)+(y>0?' / '+n(y):'');
   const block=node('div',parent,undefined,'api-report');
   const totals=node('div',block,undefined,'api-totals');
   for(const p of apiProviders){
     const card=node('div',totals,undefined,'api-tile');
     const current=u[p.counter],cap=l[p.id];
     node('small',card,p.name+' · 今日');
     node('strong',card,pair(current,cap));
     if(cap){
       const indicator=node('progress',card);
       indicator.max=cap;indicator.value=current;
       indicator.setAttribute('aria-label',p.name+' 今日用量');
       if(current*100>=l.threshold*cap)card.classList.add('ts-hot');
     }
     node('small',card,'本月 '+pair(u[p.id],p.id==='deepseek'?l.monthlyDeepseek:0)+' 次');
   }
   if(Array.isArray(w)&&w.length){
     const box=node('div',block,undefined,'api-alert');
     for(const text of w.slice(0,6))if(typeof text==='string')hint(box,text.slice(0,100));
   }
   const more=node('details',block,undefined,'api-more');
   node('summary',more,'本月用量明细');
   for(const [key,label] of [['tokens','DeepSeek 已上报 Token'],['weather','天气查询'],['places','地点搜索'],['lbs','路线和基础服务']]){
     const row=node('div',more,undefined,'strip');
     node('small',row,label);node('strong',row,pair(u[key],l[key]));
   }
   hint(more,(u.month||'当月')+' · 按北京时间统计，仅含经服务器发出的共享请求。数字后的分母为上限。'+
     (global?'预警阈值 '+n(l.threshold)+'%，可在 Windows 管理页调整。':'个人日限与全站限额同时生效。'));
 }
 function editAccess(user,data,item,draft){
   ++aiRead;
   const back=()=>aiAccess(),main=layout('调整授权',back);
   const card=node('section',main,undefined,'card');
   node('h3',card,item.nickname||item.username);
   node('small',card,(item.username&&item.nickname&&item.username!==item.nickname?item.username+' · ':'')+'ID '+item.profileId);
   const values=[];
   for(const p of apiProviders){
     const row=node('div',card,undefined,'api-controls');
     const select=node('select',node('label',row,p.name+' 来源'));
     for(const mode of ['personal','shared']){
       const option=node('option',select,sourceName(mode));option.value=mode;
       option.disabled=mode==='shared'&&!data[p.configured]&&item[p.mode]!==mode;
     }
     select.value=draft?.[p.mode]||item[p.mode];
     const input=field(row,p.name+' 日限','text','0',7);
     input.inputMode='numeric';input.value=draft?.limits[p.id]??item.limits[p.id];
     values.push({p,input,select});
   }
   hint(card,'日限只计算共享请求，填 0 不设个人上限。全站额度仍然生效。');
   if(!data.configured||!data.mapConfigured)hint(card,'未配置的服务需先在 Windows 管理页设置密钥。');
   const save=()=>{
     const changes=[],next={limits:{}};
     for(const {p,input,select} of values){
       const raw=input.value.trim();
       if(!/^\d{1,7}$/.test(raw)||Number(raw)>1000000){
         input.focus();return announce(p.name+' 日限请填写 0 至 100 万的整数。',true);
       }
       const limit=next.limits[p.id]=Number(raw);
       next[p.mode]=select.value;
       if(select.value!==item[p.mode])changes.push(p.name+' 改为'+sourceName(select.value));
       if(limit!==item.limits[p.id])changes.push(p.name+' '+(limit?'每日上限 '+limit+' 次':'取消个人日限'));
     }
     if(!changes.length)return announce('尚未修改设置。');
     const name=item.username||'ID '+item.profileId;
     const payload={profileId:item.profileId,revision:data.revision};
     for(const p of apiProviders)if(next[p.mode]!==item[p.mode])payload[p.mode]=next[p.mode];
     if(values.some(({p})=>next.limits[p.id]!==item.limits[p.id]))payload.limits=next.limits;
     prompt('确认更改','账号「'+name+'」的'+changes.join('，')+'。已授权的共享调用使用管理员额度。','确认保存',async()=>{
       try{
         const response=await request(user,'ai/assign',payload);
         const applied=response?.users?.find(u=>u.profileId===item.profileId);
         ensure(applied&&values.every(({p})=>applied[p.mode]===next[p.mode]&&applied.limits[p.id]===next.limits[p.id]));
         aiAccess('已更新「'+name+'」的授权和日限。');
       }catch(e){
         if(stopping||activeLogin?.tag!==user.tag)return;
         aiAccess(e.status===409?'授权或额度已变化，请核对后重新设置。':'未能确认保存结果，请刷新核对。',true);
       }
     },()=>editAccess(user,data,item,next));
   };
   button(card,'保存更改',save,'primary');
   apiUsage(main,item);
 }
 function apiRoster(list,user,data){
   const heading=node('div',list,undefined,'strip');
   node('h3',heading,'账号授权');
   node('small',heading,'共 '+data.users.length+' 人');
   const group=node('div',list,undefined,'ai-members');
   function add(item){
     const row=node('div',group,undefined,'strip');
     const info=node('div',row),name=item.nickname||item.username||'ID '+item.profileId;
     node('strong',info,name+(item.profileId===user.profileId?'（我）':''));
     node('small',info,summaryOf(item));
     if(item.warnings?.length)node('small',info,'额度提醒 · '+String(item.warnings[0]).slice(0,70),'api-notice');
     const edit=button(row,'管理',()=>editAccess(user,data,item),'api-manage');
     edit.setAttribute('aria-label','管理 '+(item.username||name));
   }
   const more=button(list,'显示更多账号',()=>append(20));
   function append(count){
     const start=group.childElementCount;
     data.users.slice(start,start+count).forEach(add);
     list.dataset.shown=group.childElementCount;
     if(group.childElementCount===data.users.length)more.remove();
   }
   append(Math.max(20,Number(list.dataset.shown)||0));
 }
 async function refreshAI(){
   const badge=document.getElementById('web-ai-state'),main=panel?.querySelector('.ts-ai');
   const user=activeLogin;
   if(!user||stopping||document.hidden||(!badge&&!main))return;
   const ticket=++aiRead,admin=!!main&&user.isAdmin,list=main?.querySelector('.ts-ai-list');
   const expanded=list?.querySelector('details.ts-api-more')?.open;
   const current=()=>ticket===aiRead&&!stopping&&activeLogin?.tag===user.tag&&(!main||main.isConnected);
   const refresh=main?.querySelector('.ts-strip button');
   if(refresh){announce('');refresh.disabled=true;refresh.setAttribute('aria-busy','true')}
   const apply=(label,detail)=>{
     if(badge)badge.textContent=label==='服务待升级'?'DeepSeek':label;
     if(!main)return;
     main.querySelector('.ts-ai-title').textContent='DeepSeek · 我的账号';
     main.querySelector('.ts-ai-state').textContent=label;
     main.querySelector('.ts-ai-info').textContent=detail;
     list.replaceChildren();
   };
   try{
     if(!navigator.onLine)throw Error();
     const data=await request(user,admin?'ai/users':'ai/policy',{},7000);
     if(!current())return;
     ensure(typeof data?.revision==='string'&&data.revision.length);
     const modeOK=row=>row?.mode==='personal'||row?.mode==='shared';
     if(admin)ensure(typeof data.configured==='boolean'&&Array.isArray(data.users)&&
       data.users.every(row=>modeOK(row)&&typeof row.profileId==='string'&&row.profileId));
     const mine=admin?data.users.find(row=>row.profileId===user.profileId):data;
     ensure(modeOK(mine)&&(admin||typeof mine.ready==='boolean'));
     if(mine.mode==='personal')apply('自行配置','请在「我的 → DeepSeek 设置」填写个人密钥。');
     else if(admin?data.configured:mine.ready)apply('管理员提供','通过服务器转发 AI 请求，费用由管理员承担。');
     else apply('共享未就绪','已获授权，等待管理员配置服务器密钥。');
     if(mine.mapMode===undefined){
       if(main)main.querySelector('.ts-ai-info').textContent+=' 升级 Windows 服务至 3.12 后可管理高德与共享额度。';
       if(admin)aiUsers(list,user,data);
       return;
     }
     const valid=row=>['personal','shared'].includes(row?.mapMode)&&row.usage&&row.limits&&Array.isArray(row.warnings);
     ensure(valid(mine)&&(!admin||(typeof data.mapConfigured==='boolean'&&data.users.every(valid))));
     if(badge)badge.textContent=data.warnings?.length?'额度提醒':
       mine.mode===mine.mapMode?(mine.mode==='shared'?'两项共享':'自行配置'):'分别配置';
     if(!main)return;
     main.querySelector('.ts-ai-title').textContent=admin?'全站 · 共享调用':'我的账号 · 共享调用';
     main.querySelector('.ts-ai-state').textContent=admin?'用量概览':'我的用量';
     main.querySelector('.ts-ai-info').textContent=(admin?'本人　':'')+summaryOf(mine);
     apiUsage(list,data,admin);
     if(expanded)list.querySelector('details.ts-api-more')?.setAttribute('open','');
     if(admin)apiRoster(list,user,data);
   }catch(e){
     if(!current())return;
     if(!navigator.onLine)apply('离线待核对','联网后自动更新，不影响本机行程和记账。');
     else if(e.status===404||e.status===405)apply('服务待升级','请先升级 Windows 服务端，再刷新此页。');
     else if(e.status===403)apply('权限已变化','请重新打开账号页面后再试。');
     else apply('暂未确认','暂时无法读取设置，请检查网络或服务器后重试。');
   }finally{
     if(refresh&&current()){refresh.disabled=false;refresh.removeAttribute('aria-busy')}
   }
 }
 if(!sea){
   window.addEventListener('tripaiaccess',refreshAI);
   window.addEventListener('online',refreshAI);
   window.addEventListener('offline',refreshAI);
   window.addEventListener('pageshow',refreshAI);
   document.addEventListener('visibilitychange',()=>{if(document.hidden)aiRead++;else void refreshAI()});
   setInterval(refreshAI,30000);
 }

 function identify(main,user){
   const heading=main.parentNode.querySelector('.ts-heading strong');
   node('small',heading,displayName(user),'identity');
 }
 async function open(notice='',action=''){
   let user;
   try{user=await identity()}
   catch{
     const record=await localSetting('account');
     const main=layout('账号与云端',false);
     hint(main,'无法读取本机登录信息，请重新登录。');
     if(record)button(main,'清除失效登录',async()=>{await eraseLogin(record.tag);login()},'danger');
     return;
   }
   if(!user)return locked()?login():restart();
   if(action==='profile')return profileEditor(user);
   if(action==='aipolicy')return aiAccess();
   if(action==='codes'&&user.isAdmin)return manageInvites(user);
   if(action==='logout'||action==='switch')return logout(user,false,action==='switch');
   if(action==='security')return securityPanel(user);
   if(action==='backups')return backups(user);
   if(action==='sessions')return sessions(user);
   if(action==='migration'&&checkingLegacy)return prompt('关联旧版资料','将旧版旅行和账本关联至「'+user.username+'」。保留现有旅行，同编号会另存副本。关联后只有该账号可使用旧版资料。','确认关联',async()=>{
     await migrateLegacy(user,window.PWAStore);await restart();
   },()=>open());
   if(locked()&&user.username)return finishLogin(user);
   if(!user.username){
     if(navigator.onLine){
       layout('账号与云端',false);announce('正在检查原有登录…');
       try{
         const data=await request(user,'auth/me');
         ensure(data.account===user.account);
         if(!data.needsSetup&&data.username){
           await saveLogin({...user,username:data.username},user.device,user);
           user.username=data.username;
         }
       }catch(e){
         if(e.status===401)throw e;
         return legacy(user,'连接失败，请联网后重试。');
       }
     }
     if(!user.username)return legacy(user);
   }
   const back=()=>open(),main=layout('账号与云端',false);
   identify(main,user);
   const actions=group(main);
   button(actions,'开启云同步',()=>createOrBackup(user,false,back),'primary').prepend(glyph('sync'));
   button(actions,'立即备份',()=>createOrBackup(user,true,back)).prepend(glyph('cloud'));
   const tools=node('div',main,undefined,'menu');
   const history=menuItem(tools,'cloud','云端备份',()=>backups(user));
   menuItem(tools,'device','登录设备',()=>sessions(user));
   menuItem(tools,'lock','修改密码',()=>credentials('change',user));
   menuItem(tools,'key','更新恢复码',()=>credentials('recovery',user));
   const heading=node('div',main,undefined,'strip');
   const title=node('h3',heading,'云端旅行');
   button(heading,'刷新',back,'plain');
   const trips=node('div',main,undefined,'stack');
   const old=[...links.values()].filter(m=>!m.accountTag&&!m.revoked);
   if(old.length){
     node('h3',main,'待绑定的共享旅行');
     for(const m of old){
       const row=node('div',main,undefined,'strip');
       node('strong',row,m.title);
       button(row,'绑定到账号',()=>bind(m));
     }
   }
   explain(main,'同步与备份说明',
     '云端旅行可在其他设备登录后恢复。已有共享可单独绑定，未绑定的旅行仍按原方式同步。',
     '同步与云端备份不含照片、聊天和密钥。请另外导出本机旅行库。');
   const signout=group(main);
   button(signout,'切换账号',()=>logout(user,false,true),'plain');
   button(signout,'退出登录',()=>logout(user),'plain');
   if(!navigator.onLine)return announce('已离线。可继续使用本机旅行，联网后再查看云端。');
   announce('正在读取云端旅行…');
   const data=await request(user,'cloud/list');
   ensure(Array.isArray(data.rooms)&&Array.isArray(data.backups));
   title.textContent=data.rooms.length?'云端旅行 · '+data.rooms.length:'暂无云端旅行';
   history.textContent='云端备份 · '+data.backups.length;
   for(const r of data.rooms){
     const m=localTrip(r.room);
     const card=node('section',trips,undefined,'record');
     const info=node('details',card);
     const summary=node('summary',info);
     node('strong',summary,r.title);
     node('small',summary,roleName(r)+(m?' · 已关联':' · 可恢复'));
     node('small',info,'云端版本 '+r.revision);
     if(!m)button(card,'恢复到本机',()=>restore(user,r),'primary');
     else button(card,'管理共享',()=>settings(m,'',back));
   }
   announce(notice);
 }
 return {open,identity,bind,detach,request,verify,legacy,exact,profile:()=>currentProfile(),clear:eraseLogin,signOut:logout,signIn:(next,code='')=>login('',next,!!code,code),create:(user,id,device)=>accountLink(user,{id},device)};
}
