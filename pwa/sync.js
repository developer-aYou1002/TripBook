// Browser counterpart to SyncSession.java. Private credentials and acknowledged
// snapshots are deliberately separate from StoragePort (and all file exports).
;(async launch=>{
 if (!launch&&(!window.tripSync||standalone||!/^https?:$/.test(location.protocol)))return;
 let engine=window.tripSync,scope='',activeLogin=null,stopping=false;
 const sea=launch?!document.getElementById('guidePayload'):typeof IslandHost!=='undefined';
 const locked=()=>!!launch&&!engine;
 const json=JSON.stringify, parse=JSON.parse, max=5*1024*1024;
 const books=()=>sea?[IslandHost.record].filter(Boolean):[...allTrips.values()];
 const active=()=>sea?IslandHost.record?.id:current?.id;
 const ensure=(ok,why='服务返回的数据不符合协议，未替换行程。')=>{if(!ok)throw Error(why)};
 const flush=()=>window.PWAStore?.flush();
 const inviteBase=location.origin+'/join#t=';
 const isInvite=value=>typeof value==='string'&&/^[\w-]{22}$/.test(value);
 function parseInvite(value){
   const raw=value.trim();
   const base=raw.startsWith(location.origin+'/join/#t=')?location.origin+'/join/#t=':inviteBase;
   const code=raw.startsWith(base)?raw.slice(base.length):raw;
   ensure(isInvite(code),'请粘贴本站完整邀请链接或 22 位邀请码。其他站点的邀请请到原站打开。');
   return code;
 }
 // Device settings never enter the library, exported files or service worker
 // cache. Keep the non-extractable key and authenticated ciphertext together in
 // one atomic IDB write. Do not fall back to plaintext on unsupported browsers.
 async function vault(mode,work){
   const db=await new Promise((ok,no)=>{
     const r=indexedDB.open('tripbook-creator-v1',1);
     r.onupgradeneeded=()=>r.result.createObjectStore('private');
     r.onsuccess=()=>ok(r.result);
     r.onerror=()=>no(r.error);
   });
   try{
     return await new Promise((ok,no)=>{
       const tx=db.transaction('private',mode);
       tx.onabort=()=>no(Error('无法更新本机设置，请检查存储空间。'));
       const req=work(tx.objectStore('private'));
       tx.oncomplete=()=>ok(req?.result);
     });
   }finally{db.close()}
 }
 const localKey=key=>key==='account'||key==='legacyOwner'?key:key+scope;
 const localSetting=key=>vault('readonly',s=>s.get(localKey(key)));
 // Bind the ciphertext to this service origin, even if the record is copied.
 const cipher=iv=>({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(location.origin)});
 async function seal(secret){
     const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
     const iv=crypto.getRandomValues(new Uint8Array(12));
     const bytes=new TextEncoder().encode(secret);
     try{return {key,iv,box:await crypto.subtle.encrypt(cipher(iv),key,bytes)}}
     finally{bytes.fill(0)}
 }
 async function remember(device,secret){
   const record=secret?await seal(secret):null;
   await vault('readwrite',s=>{
     if(record)s.put(record,localKey('creator'));
     return s.put(device,localKey('device'));
   });
 }
 async function unseal({key,iv,box}){
     ensure(!key.extractable&&key.algorithm.name==='AES-GCM');
     const bytes=new Uint8Array(await crypto.subtle.decrypt(cipher(iv),key,box));
     try{return new TextDecoder().decode(bytes)}finally{bytes.fill(0)}
 }
 async function savedSecret(){
   try{return await unseal(await localSetting('creator'))}
   catch{throw Error('无法读取本机创建密钥，请选择「更换密钥」后重试。')}
 }
 let links=new Map(), issues=new Map(), panel=null, busy=false, lastFocus, inactive=[];
 let generation=0, persist, pendingInvite='', waitingScreen=null;
 function sessionStore(legacy=false){
   if(!legacy&&persist)return persist;
   const result=new Promise((resolve,reject)=>{
     const r=indexedDB.open('tripbook-sync-v1'+(legacy?'':scope),1);
     r.onupgradeneeded=()=>r.result.createObjectStore('sessions',{keyPath:'id'});
     r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result)};
     r.onerror=()=>reject(Error('无法打开同步记录，请检查浏览器存储权限。'));
   });
   if(!legacy)persist=result;
   return result;
 }
 async function db(action,key,legacy=false){
   const store=await sessionStore(legacy);
   return new Promise((resolve,reject)=>{
     const tx=store.transaction('sessions',action==='getAll'?'readonly':'readwrite');
     const table=tx.objectStore('sessions');
     let r,stale=false;
     if(action==='put'){
       // Compare-and-set inside the write transaction. Another tab may have
       // paused, revoked, rebound or advanced the trip during an HTTP request.
       const expected=links.get(key.id),get=table.get(key.id);
       get.onsuccess=()=>{
         const actual=get.result;
         if((expected&&expected.token!==key.token&&expected.accountTag===key.accountTag)||
            ['token','revision','partialRevision','base','auto','conflict','revoked','accountTag','role'].some(k=>actual?.[k]!==expected?.[k])){
           stale=true;tx.abort();return;
         }
         r=table.put(key);
       };
     }else if(action==='import'){
       for(const item of key)r=table.put(item);
     }else r=table[action](...(key===undefined?[]:[key]));
     tx.oncomplete=()=>{if(legacy)store.close();resolve(r?.result)};
     tx.onabort=()=>reject(Error(stale?'另一个窗口已更新共享，请重新打开。':'无法保存同步记录，请检查设备存储空间。'));
   });
 }
 function changed(){window.dispatchEvent(new Event('tripsyncchange'))}
 const visible=()=>[...links.values()].filter(link=>!sea||link.id===active());
 const roleOf=m=>m.owner?'owner':m.role==='viewer'?'viewer':'editor';
 const roleName=m=>({owner:'管理员',viewer:'只读',editor:'可编辑'})[roleOf(m)];
 const readOnly=m=>roleOf(m)==='viewer';
 const unsent=m=>{try{return engine.snapshot(m.id)!==m.base}catch{return true}};
 function status(id){
   const items=visible().filter(m=>id===undefined||m.id===id);
   const waiting=launch?books().filter(t=>(id===undefined||t.id===id)&&queued(t.id)&&!links.has(t.id)).length:0;
   return {count:items.length,waiting,pending:waiting+items.filter(m=>!readOnly(m)&&unsent(m)).length,viewers:items.filter(readOnly).length,
     conflicts:items.filter(m=>m.conflict).length,paused:items.filter(m=>!m.auto||m.revoked).length,
     offline:!navigator.onLine,busy};
 }
 async function refresh(){
   const before=generation,rows=await db('getAll');
   if(launch)await cloud.exact(activeLogin);
   if(before===generation)links=new Map(rows.map(m=>[m.id,m]));
 }
 // Reissue a grant for the SAME account and keep its last acknowledged
 // snapshot. The normal three-way merge must see every local offline edit.
 async function renew(m){
   if(!launch||!m.accountTag||m.accountTag===activeLogin.tag||m.revoked)return m;
   const epoch=generation;
   let grant;
   try{grant=await cloud.request(activeLogin,'cloud/restore',{room:m.room,device:m.device})}
   catch(e){
     if(e.status===404||e.status===403)await writeState({...m,revoked:true,auto:false},epoch);
     throw e;
   }
   ensure(grant?.room===m.room&&/^[a-zA-Z0-9_-]{43}$/.test(grant.token));
   const current={...m,token:grant.token,accountTag:activeLogin.tag};
   await writeState(current,epoch);
   return current;
 }
 // Deleting local data or replacing the library invalidates every in-flight
 // response. A stale network operation must never recreate that association.
 async function forget(id){
   generation++;
   if(id===undefined){links.clear();issues.clear();await db('clear')}
   else{links.delete(id);issues.delete(id);await db('delete',id)}
   changed();
 }
 function shortcut(id){
   const m=links.get(id);
   if(!m)return '发起共享';
   if(launch&&!m.accountTag)return '绑定到账号';
   return m.conflict?'处理冲突':m.owner&&!m.revoked?'邀请同行人':'管理共享';
 }
 async function showTrip(id){
   ensure(id===active()&&books().some(t=>t.id===id),'请重新打开这趟旅行。');
   let m=links.get(id);
   if(!m)return form(true,'',id);
   if(launch&&!m.accountTag)return cloud.bind(m);
   m=await renew(m);
   if(m.conflict&&!m.revoked)return checkNow(m);
   if(!m.owner||m.revoked)return settings(m);
   settings(m,'正在生成新的邀请…');
   await invite(m);
 }
 function valid(epoch){ensure(generation===epoch,'本机资料已变化，请重新同步。')}
 async function writeState(m,epoch){
   valid(epoch);
   await db('put',m);valid(epoch);links.set(m.id,m);
 }
 const failure=(status,path,reason='')=>{
   const cloudRequest=/^(cloud|auth)\//.test(path);
   const errors={
     400:'请检查设备名和输入内容。',
     401:path==='create'?'创建密钥不正确。':path==='join'?'邀请码已使用或已过期，请申请新码。':'设备授权已失效，本机副本仍保留。',
     403:'仅发起人可以操作。',404:'找不到共享，请联系发起人。',
     409:'同行人刚更新了行程，请重新同步后再选择。',
     413:'单趟旅行内容超过 5 MiB，请精简后重试。',422:'云端旅行数量已达上限，请先整理已有旅行。',429:'操作频繁，请稍后再试。'
   };
   if(cloudRequest)Object.assign(errors,{
     400:'请检查用户名、密码或设备名称。',
     401:'登录已失效，请重新登录。本机资料仍保留。',
     403:'没有权限执行这项操作。',404:'内容已移除或此服务暂未开放账号功能。',
     409:'这份授权已被绑定或内容有更新，请刷新后重试。',
     503:'账号服务暂时不可用，请稍后再试。'
   });
   if(path.startsWith('auth/')){
     if(path==='auth/register')errors[403]='注册请求被拒绝（403），无法确认邀请码状态。请切换 Wi-Fi 或移动数据，再点「检查注册连接」。';
     if(path==='auth/login'||path==='auth/reset')errors[403]='账号服务拒绝了请求（403）。请切换 Wi-Fi 或移动数据后重试。';
     const detail={
       invalid_invite_code:'注册邀请码无效、已用完或已过期，请向管理员申请新码。',
       invalid_profile:'请检查昵称或头像。',
       invalid_username:'用户名格式不正确，请检查后重试。',
       invalid_password:'密码需要 10–128 个字符，不能全为空白。',
       same_password:'请设置与原密码不同的新密码。',
       username_taken:'用户名已被使用，请换一个或直接登录。',
       already_setup:'已设置用户名，请重新打开账号页面。',
       invalid_credentials:'用户名或密码错误，请重新输入。',
       invalid_recovery:'用户名或恢复码不正确，或恢复码已失效。',
       wrong_password:'当前密码错误，请重新输入。',
       setup_required:'请先在账号与云端设置用户名和密码。'
     };
     if(Object.hasOwn(detail,reason))errors[status]=detail[reason];
   }
   if(path==='join')errors[409]='你已加入该旅行，请到「账号与云端」恢复。';
   if(path==='trip')errors[403]='当前为只读权限，本机修改未上传。';
   return Object.assign(Error(errors[status]||'暂时无法连接同步服务。请稍后重试。'),{status});
 };
 async function api(path,token='',body,timeout=16000){
   ensure(!stopping);
   if(launch&&activeLogin&&token)await cloud.exact(activeLogin);
   ensure(window.isSecureContext,'请使用 HTTPS 打开旅行手记后再共享。');
   ensure(navigator.onLine,'当前离线，联网后可同步本机修改。');
   const headers={Accept:'application/json'};
   if(token)headers.Authorization='Bearer '+token;
   if(body)headers['Content-Type']='application/json';
   const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),timeout);
   try{
     let response;
     try{
       response=await fetch('/v1/'+path,{method:!body?'GET':path==='trip'?'PUT':'POST',
          cache:'no-store',mode:'same-origin',credentials:'omit',redirect:'error',
          referrerPolicy:'no-referrer',headers,body:body?json(body):undefined,signal:abort.signal});
     }catch{throw failure(0,path)}
     if(!response.ok){
       let code='';
       if(path.startsWith('auth/')&&Number(response.headers.get('Content-Length')||0)<4096)
         try{code=(await response.json())?.error}catch{}
       throw failure(response.status,path,typeof code==='string'?code:'');
     }
     if(response.status===204&&path.startsWith('trip?'))return null;
     ensure([200,201].includes(response.status));
     const limit=/^(trip\?|join|cloud\/(restore|read))/.test(path)?max+1024*1024:512*1024;
     ensure(Number(response.headers.get('Content-Length')||0)<=limit);
     const wire=await response.arrayBuffer();ensure(wire.byteLength<=limit);
     try{return parse(new TextDecoder('utf-8',{fatal:true}).decode(wire))}
     catch{throw Error('同步服务响应异常，请确认已部署兼容的接口。')}
   }finally{clearTimeout(timer)}
 }
 function size(raw){if(!raw||new TextEncoder().encode(raw).length>max)throw failure(413,'trip');return raw}
 function snapshot(id){ensure(engine.safe(id),'请先完成当前编辑，再进行同步。');return size(engine.snapshot(id))}
 function rev(number){ensure(Number.isSafeInteger(number)&&number>0);return number}
 async function health(){const h=await api('health');ensure(h?.service==='tripbook'&&h.protocol===1,'同步服务协议不兼容。')}
 async function connect(id,device,code){
   const owner=!!id,epoch=generation;
   ensure(engine.safe(id||undefined),'请先完成当前编辑，再进行共享。');
   ensure(device.length&&device.length<=64,'请填写设备名，不超过 64 个字。');
   ensure(owner?/^[\w-]{32,256}$/.test(code):/^[\w-]{22}$/.test(code),owner?'请输入有效的创建密钥。':'请输入 22 位一次性邀请码。');
   ensure(!owner||!links.has(id),'这趟旅行已经共享。');
   await flush();await health();valid(epoch);
   const raw=owner?snapshot(id):'';
   const reply=launch?await cloud.request(activeLogin,'join',{device,invite:code}):
     owner?await api('create',code,{device,trip:parse(raw)}):await api('join','',{device,invite:code});
   ensure(/^[\w-]{32,128}$/.test(reply?.token));
   try{
     valid(epoch);ensure(reply.owner===owner&&typeof reply.room==='string');rev(reply.revision);
     if(!reply.role)legacyServer=true;
     ensure(!visible().some(x=>x.room===reply.room),'这台设备已经加入该旅行。');
     const item=owner?{id,snapshot:raw}:parse(engine.apply('','',size(json(reply.trip)),false));
     await flush();
     const state={id:item.id,device,owner,auto:true,...(launch?{accountTag:activeLogin.tag}:{}),token:reply.token,room:reply.room,role:roleOf(reply),
       revision:reply.revision,time:Date.now(),base:item.snapshot,title:parse(item.snapshot).title};
     await writeState(state,epoch);
     return state;
   }catch(e){
     // Only the just-created room or just-issued membership can be rolled back.
     try{if(launch)await cloud.request(activeLogin,'cloud/detach',{token:reply.token});else await api('leave',reply.token,{})}catch{}
     throw e;
   }
 }
 let legacyServer=false;
 async function pull(m,revision=m.revision){
   const path='trip?since='+revision;
   if(!m.owner&&!legacyServer){
     try{return await api(path+'&role='+roleOf(m),m.token)}
     catch(e){
       // The original standalone Go server doesn't accept the role parameter.
       if(e.status!==400)throw e;
       legacyServer=true;
     }
   }
   return api(path,m.token);
 }
 async function push(m,version,raw){
   ensure(!readOnly(m),'当前旅行只读，本机修改未上传。');
   const reply=await api('trip',m.token,{revision:version,trip:parse(size(raw))});
   ensure(reply?.revision===version+1);
   return reply.revision;
 }
 async function accept(m,epoch,revision,base){
   await flush();
   const next={...m,revision,base,title:parse(base).title,time:Date.now(),conflict:false};
   delete next.partialRevision;delete next.ledgerTime;delete next.count;
   await writeState(next,epoch);
   issues.delete(m.id);
 }
 async function sync(m,interactive,rechecked=false){
   const epoch=generation;
   try{
     await flush();valid(epoch);
     if(launch&&!m.accountTag)throw Error('先将此旧版共享绑定到账号。');
     m=await renew(m);
     const reply=await pull(m);
     await flush();valid(epoch);
     if(m.partialRevision)ensure(reply&&rev(reply.revision)>=m.partialRevision,'服务端版本回退，请先核对账本与备份。');
     // Never publish edits made in viewer mode, even if another device
     // later promotes this member. Keep a local archival copy before pulling.
     if(!m.owner&&reply){
       if(reply.role)ensure(['viewer','editor'].includes(reply.role));
       const next={...m,role:reply.role||roleOf(m)};
       if(readOnly(m)||readOnly(next)){
         const revision=rev(reply.revision);
         ensure(revision>=m.revision,'服务端版本回退，请核对备份。');
         const local=snapshot(m.id),remote=size(json(reply.trip));
         // A remote deletion can also orphan a private photo that isn't in
         // the projected snapshot. Reuse the merge engine's preservation test.
         const archive=local!==remote&&(local!==m.base||parse(engine.plan(m.id,m.base,remote)).status==='conflict');
         const copy=parse(engine.apply(m.id,local,remote,archive));
         await accept(next,epoch,revision,copy.snapshot);
         if(archive){
           const note='权限或内容已更新。本机修改已存入「已归档」，没有上传。';
           if(!interactive)issues.set(m.id,note);
           return note;
         }
         return readOnly(next)?'已更新只读旅行。':'管理员已允许编辑。';
       }
     }
     if(readOnly(m)&&!reply&&snapshot(m.id)!==m.base)return '只读旅行的修改仅保留在本机。';
     if(!reply){
       const local=snapshot(m.id);
       if(local===m.base){
         if(m.conflict)await accept(m,epoch,m.revision,local);
         else m.time=Date.now();
         issues.delete(m.id);return '双方已同步';
       }
       const version=await push(m,m.revision,local);
       await accept(m,epoch,version,local);return '已上传本机修改';
     }
     let latest=rev(reply.revision);
     ensure(latest>m.revision,'服务端版本回退，请核对备份。');
     const remote=size(json(reply.trip));
     snapshot(m.id);
     const plan=parse(engine.plan(m.id,m.base,remote));
     if(plan.status==='conflict'){
       // Only the independently merged rows advance their common ancestor.
       // Keep the old revision so future polls cannot skip the unresolved fields.
       let base=m.base;
       const partial=plan.partial&&(plan.partial.upload||plan.partial.download||plan.partial.base!==base)?plan.partial:null;
       if(partial){
         base=size(partial.base);
         if(partial.upload)latest=await push(m,latest,partial.upload);
         valid(epoch);
         if(partial.download)engine.apply(m.id,plan.local,size(partial.download),false);
         await flush();valid(epoch);
       }
       const held={...m,base,conflict:true,count:plan.conflicts?.length||0,
         ...(partial?{ledgerTime:Date.now(),partialRevision:latest}:{})};
       if(!m.conflict||partial||held.count!==m.count)await writeState(held,epoch);
       issues.delete(m.id);
       if(interactive){
         if(partial){
           if(rechecked)throw Error('旅伴刚刚还有新修改，请再点一次「处理冲突」。');
           return sync(held,true,true);
         }
         conflictView(held,{...plan,latest,remote});
       }
       return null;
     }
     ensure(['merge','pull','push','same'].includes(plan.status));
     let merged=size(plan.merged);
     if(['merge','push'].includes(plan.status))latest=await push(m,latest,merged);
     valid(epoch);
     if(merged!==plan.local)merged=parse(engine.apply(m.id,plan.local,merged,false)).snapshot;
     await accept(m,epoch,latest,merged);
     return {same:'双方已同步',push:'已上传本机修改',pull:'已收到同行人的修改',merge:'已合并双方修改'}[plan.status];
   }catch(e){
     if(epoch===generation){
       issues.set(m.id,e.message);
       if(e.status===401){
         if(launch)await cloud.verify();
         if(epoch===generation)await writeState({...m,revoked:true,auto:false},epoch);
       }
       if(e.status===403&&!m.owner)await writeState({...m,role:'viewer',conflict:false},epoch);
     }
     throw e;
   }
 }
 // Re-read the server revision, the local snapshot and the session immediately
 // before applying choices. Never silently reuse choices on a different pair.
 async function resolveConflict(m,c,choices){
   const epoch=generation;
   await flush();
   ensure(links.get(m.id)?.token===m.token&&!readOnly(m),'共享已变化，请重新同步。');
   ensure(!await pull(m,c.latest),'云端有新修改，请返回并重新比较。');
   valid(epoch);
   const unchanged=()=>ensure(snapshot(m.id)===c.local,'本机有新修改，请返回并重新比较。');
   unchanged();
   let chosen;
   if(choices==='remote')chosen=c.remote;
   else if(choices==='local')chosen=size(parse(engine.plan(m.id,m.base,c.remote,json({whole:'local'}))).merged);
   else{
     const agreed=parse(engine.plan(m.id,m.base,c.remote,json(choices)));
     ensure(agreed.local===c.local&&['merge','pull','push','same'].includes(agreed.status)&&agreed.merged,agreed.summary||'这些选择无法组合，请调整后重试。');
     chosen=size(agreed.merged);
   }
   const replacingServer=chosen!==c.remote,replacingLocal=chosen!==c.local;
   let latest=c.latest;
   if(replacingServer){
     engine.apply('','',c.remote,true);
     await flush();valid(epoch);unchanged();
     latest=await push(m,latest,chosen);
     valid(epoch);unchanged();
   }
   if(replacingLocal)chosen=parse(engine.apply(m.id,c.local,chosen,choices!=='local')).snapshot;
   await accept(m,epoch,latest,chosen);
   await home('已同步所选内容。替换前的版本已在这台设备的「已归档」中保留。');
 }

 // A separate sheet leaves the itinerary editor's own <dialog> state intact.
 // All untrusted data, including server errors and device names, is text only.
 const node=(tag,parent,content,cls)=>{
   const el=document.createElement(tag);
   if(cls)el.className='ts-'+cls;
   if(content!==undefined)el.textContent=content;
   parent.append(el);return el;
 };
 const group=parent=>node('div',parent,undefined,'buttons');
 const hint=(parent,value)=>node('p',parent,value);
 const button=(parent,title,fn,cls)=>{
   const b=node('button',parent,title,cls);b.type='button';
   b.onclick=()=>run(fn);return b;
 };
 // Presentation-only line icons, with the action text as the accessible name.
 function glyph(name){
   const d={
     sync:'M3 10a9 9 0 0 1 15-4l2 2M20 3v5h-5M21 14a9 9 0 0 1-15 4l-2-2M4 21v-5h5',
     share:'M16 6a3 3 0 1 0 6 0 3 3 0 1 0-6 0M16 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0M2 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0M8 11l8-4M8 13l8 4',
     info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5M12 7.5v.25',
     waves:'M3 13q2.2-2.4 4.5 0t4.5 0 4.5 0 4.5 0M3 18q2.2-2.4 4.5 0t4.5 0 4.5 0 4.5 0M7 8a5 5 0 0 1 10 0',
     person:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 20a8 6 0 0 1 16 0',
     lock:'M7 10V8a5 5 0 0 1 10 0v2M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM12 14v3',
     eye:'M2 12q10-15 20 0-10 15-20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
     hidden:'M3 3l18 18M9 5.2Q16 3 22 12q-1 2-3 3.8M5.3 8Q3 10 2 12q6 9 14 6.9M9 10a3.5 3.5 0 0 0 5 5',
     device:'M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2ZM11 18h2',
     ticket:'M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4ZM15 6v2m0 3v2m0 3v2',
     cloud:'M7 19a5 5 0 0 1-1-10 6.5 6.5 0 0 1 12.5 1A4.5 4.5 0 0 1 18 19ZM12 15V9m-3 3 3-3 3 3',
     key:'M10 15a6 6 0 1 1 2.5 2.5L9 21H4v-4ZM18 7h.01',
     network:'M2 9q10-9 20 0M5 12.5q7-6.5 14 0M8.5 16q3.5-3.5 7 0M12 19.5v.1'
   };
   const ns='http://www.w3.org/2000/svg';
   const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
   svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
   svg.classList.add('ts-icon');path.setAttribute('d',d[name]);svg.append(path);return svg;
 }
 function menuItem(parent,icon,title,fn){
   const item=button(parent,undefined,fn);
   item.append(glyph(icon));
   return node('span',item,title);
 }
 function explain(parent,title,...lines){
   const details=node('details',parent,undefined,'help');
   node('summary',details,title).prepend(glyph('info'));
   for(const line of lines)hint(details,line);
   details.ontoggle=()=>{if(details.open)details.scrollIntoView({block:'nearest'})};
 }
 function announce(value,bad=false){
   if(!panel)return;
   const note=panel.querySelector('[role="status"]');
   note.textContent=value;note.hidden=!value;note.classList.toggle('ts-error',bad);
   const sheet=panel.querySelector('.ts-sheet');
   if(value&&sheet.classList.contains('ts-welcome')){
     const invalid=sheet.querySelector('[aria-invalid="true"]');
     const target=bad&&invalid?(invalid.closest('.ts-password')||invalid.closest('label')):sheet.querySelector('.ts-switch');
     target.after(note);
     note.scrollIntoView({block:'nearest'});
   }else if(value)sheet.scrollTop=0;
 }
 // iOS can keep the layout viewport full-height while the keyboard covers
 // a fixed sheet. Give the focused field enough room to scroll above it.
 function revealField(){
   const sheet=panel?.querySelector('.ts-sheet'),view=window.visualViewport;
   if(!sheet||!view)return;
   const field=sheet.querySelector('input:focus');
   const inset=window.innerHeight-view.height;
   if(view.scale!==1||inset<100){sheet.style.removeProperty('--ts-keyboard');return}
   if(!field)return;
   sheet.style.setProperty('--ts-keyboard',Math.ceil(inset)+'px');
   const bottom=field.getBoundingClientRect().bottom;
   const overflow=bottom+36-(view.offsetTop+view.height);
   if(overflow>0)sheet.scrollTop+=overflow;
 }
 window.visualViewport?.addEventListener('resize',revealField);
 function layout(label,back){
   panel.replaceChildren();
   const sheet=node('div',panel,undefined,'sheet');
   sheet.onfocusin=revealField;
   const heading=node('div',sheet,undefined,'heading');
   if(back)button(heading,'‹ 返回',typeof back==='function'?back:()=>home(),'plain');
   node('strong',heading,label);
   if(!locked())button(heading,'关闭',close,'plain');
   node('div',sheet,'','status').setAttribute('role','status');
   announce('');
   panel.setAttribute('aria-label',label);
   panel.focus({preventScroll:true});
   return node('div',sheet,undefined,'main');
 }
 const stop=()=>panel?.isConnected;
 function close(){
   if(!panel||locked())return;
   panel.remove();panel=null;waitingScreen=null;
   document.documentElement.classList.remove('ts-active');
   inactive.forEach(el=>el.inert=false);inactive=[];
   lastFocus?.focus({preventScroll:true});
   queueMicrotask(showPendingInvite);
 }
 function open(invitation='',target='',manual=false,showAccount=false,review=null){
   if(stop())return;
   lastFocus=document.activeElement;
   inactive=[...document.body.children].filter(el=>!el.inert&&el.matches('div,main,header,section,footer,nav,button,aside'));
   inactive.forEach(el=>el.inert=true);
   document.documentElement.classList.add('ts-active');
   panel=node('div',document.body,undefined,'overlay');
   panel.id='tb-sync';panel.tabIndex=-1;panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');
   panel.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();if(!busy&&!panel.querySelector('.ts-rescue'))close()}};
   panel.onclick=e=>{if(e.target===panel&&!busy&&!panel.querySelector('.ts-rescue'))close()};
   layout(review?'同步与记录':showAccount?'账号与云端':'同行同步',false);
   // Wait until an existing automatic request settles before reading links.
   const show=async()=>{
     await refresh();
     if(review)reviewPage(review.id,review.tab);
     else if(showAccount)await cloud.open('',typeof showAccount==='string'?showAccount:'');
     else if(target)await showTrip(target);
     else if(invitation||manual)await form(false,invitation);
     else await home();
   };
   if(busy){waitingScreen=show;announce('正在完成同步…');return}
   run(show);
 }
 async function run(job){
   if(busy)return;
   busy=true;panel?.setAttribute('aria-busy','true');
   try{await job()}
   catch(e){announce(e.message||'操作未完成，请稍后重试。',true)}
   finally{busy=false;panel?.removeAttribute('aria-busy');changed();showPendingInvite()}
 }
 const formatTime=value=>new Date(value).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
 async function checkNow(m){
   announce('正在与旅伴同步…');
   try{
     const done=await sync(m,true);
     if(done)await home(done);
   }catch(e){await home();throw e}
 }
 async function home(notice=''){
   const empty=visible().length===0;
   const main=layout('同行同步',false);
   if(!navigator.onLine)node('small',main,'已离线 · 本机仍可编辑');
   const actions=group(main);
   if(!sea)button(actions,'凭码加入',()=>form(false),'primary').prepend(glyph('ticket'));
   if(books().some(t=>!links.has(t.id)))button(actions,'发起共享',()=>form(true),sea?'primary':'').prepend(glyph('share'));
   else if(sea)button(actions,'返回旅行库',()=>IslandHost.exit(),'primary');
   for(const m of visible()){
     const card=node('section',main,undefined,'card');
     const hold=m.revoked?'授权失效':m.conflict?'待处理冲突':!m.auto?'已暂停':readOnly(m)?'只读':unsent(m)?'待上传':'自动同步';
     const strip=node('div',card,undefined,'strip');
     node('small',strip,m.owner?'我发起的':'同行旅行');
     node('span',strip,hold,m.conflict||m.revoked?'attention':'tag');
     node('h3',card,books().find(t=>t.id===m.id)?.title||m.title);
     hint(card,m.device+' · 上次同步 '+formatTime(m.time));
     if(readOnly(m))hint(card,'仅可查看云端版本。本机修改不会上传。');
     else if(m.conflict){
       hint(card,(m.count?m.count+' 项冲突待选择。':'需要核对旅行版本。')+
         (m.auto?'其余可合并的账目继续同步。':'自动同步已暂停。'));
       if(m.ledgerTime)hint(card,'最近独立同步账本 · '+formatTime(m.ledgerTime));
     }
     if(issues.get(m.id))node('p',card,issues.get(m.id),'error');
     if(engine.review&&books().some(t=>t.id===m.id)){
       const badge=reviewBadge(m.id);
       const check=node('button',card,undefined,'audit');
       check.type='button';check.onclick=()=>run(()=>reviewPage(m.id,badge.duplicates?'duplicates':'history'));
       node('span',check,badge.label);
       node('strong',check,badge.duplicates?'疑似重复 '+badge.duplicates+' 组 ›':'修改历史 ›');
       if(badge.duplicates)check.classList.add('ts-warning');
     }
     const row=group(card);
     if(launch&&!m.accountTag){
       if(sea)button(row,'返回旅行库绑定',()=>IslandHost.exit(),'primary');
       else button(row,'绑定到账号',()=>cloud.bind(m),'primary');
     }else if(!m.revoked)button(row,m.conflict?'处理冲突':'立即同步',()=>checkNow(m),'primary');
     button(row,'管理共享',async()=>settings(await renew(m)));
   }
   if(launch)for(const t of books().filter(t=>queued(t.id)&&!links.has(t.id))){
     const card=node('section',main,undefined,'card');
     node('strong',card,t.title);
     const review=needsReview(t.id);
     const retry=async()=>{await createPending(t.id);await home('已开启云同步。')};
     if(review){
       hint(card,'未能确认云端是否已创建「'+t.title+'」。本机已保留，自动重试已暂停。请先到「账号与云端」核对。');
       button(card,'核对云端旅行',()=>cloud.open(),'primary');
       button(card,'重新创建',()=>confirm('重新创建云旅行','请先确认云端没有这趟旅行。若上次已创建成功，继续操作会生成重复旅行。',retry,'确认没有，重新创建'),'plain');
       button(card,'保留本机并移除提醒',()=>{unqueue(t.id);return home('已移除提醒，未删除任何云端旅行。')},'plain');
     }else{
       hint(card,issues.get(t.id)||'待开启云同步，联网后会自动重试。');
       button(card,'立即重试',retry,'primary');
       button(card,'改为仅本机',()=>{unqueue(t.id);return home('已改为仅本机保存。')},'plain');
     }
   }
   if(sea&&empty)hint(main,'需要加入其他旅行？请返回旅行库，选择「同行同步」。');
   const tools=node('div',main,undefined,'menu');
   if(!sea&&cloud)menuItem(tools,'person','账号与云端',()=>cloud.open());
   menuItem(tools,'network','测试连接',async()=>{announce('正在连接…');await health();announce('已连接 TripBook 服务 · 协议 1')});
   if(!launch&&await localSetting('creator').catch(()=>null)){
     button(tools,'忘记创建密钥',()=>confirm('忘记创建密钥',
       '仅删除这个浏览器或主屏幕应用里保存的创建密钥。现有共享和设备权限保持不变。',async()=>{
         await vault('readwrite',s=>s.delete('creator'));await home('已从本机移除创建密钥。');
       },'确认忘记'),'plain');
   }
   explain(main,'同步说明',
     '共享行程、清单、账本、修改历史和回收站。照片、私聊和密钥留在本机。',
     '关闭此面板后，前台约每 10 秒同步一次。离线编辑会在联网后重试。',
     '服务地址 · '+location.host);
   hint(main,'清除网站数据会删除本机资料。换机前请绑定旅行并备份。');
   announce(notice);
 }
 async function copy(value,notice='已复制，请私下发给旅伴。'){
   try{await navigator.clipboard.writeText(value);announce(notice)}
   catch{
     const target=panel.querySelector('[role="status"]');
     announce('浏览器未允许复制，请长按下方内容手动复制。',true);
     node('code',target,value,'manual');
   }
 }
 async function form(owner,invitation='',target='',useKey=false){
   const user=cloud&&!useKey?await cloud.identity().catch(()=>null):null;
   if(launch){ensure(user?.username);await cloud.exact(user)}
   const account=owner&&user?.username?user:null;
   const saved=!launch&&owner&&!!await localSetting('creator').catch(()=>null);
   const name=await localSetting('device').catch(()=>null);
   const main=layout(owner?'发起共享':invitation?'收到同行邀请':'凭码加入',true);
   const card=node('div',main,undefined,'card');
   let choice;
   if(owner&&target){
     const t=books().find(t=>t.id===target);
     ensure(t&&active()===target&&!links.has(target),'当前旅行已变化，请重新打开。');
     node('small',card,'只共享这趟旅行');
     node('h2',card,t.title);
   }else if(owner){
     const trips=books().filter(t=>!links.has(t.id));
     ensure(trips.length,'没有可共享的旅行。');
     const label=node('label',card,'选择旅行');
     choice=node('select',label);
     for(const t of trips){
       const option=node('option',choice,t.title+(t.archived?' · 已归档':''));
       option.value=t.id;if(t.id===active())option.selected=true;
     }
   }
   const input=(title,placeholder,type,length)=>{
     const field=node('input',node('label',card,title));
     field.type=type;field.placeholder=placeholder;field.maxLength=length;
     field.autocomplete='off';field.autocapitalize='none';field.spellcheck=false;
     return field;
   };
   const device=input('设备名称','例如 小林的 iPhone','text',64);
   device.value=name||user?.device||(/Android/i.test(navigator.userAgent)?'我的安卓手机':'我的 iPhone');
   let secret;
   if(account){
     node('small',card,'同步到 '+account.username);
     hint(card,'仅受邀者可加入。共享所有方案、清单、称呼、账本、带昵称的近期修改及账目回收站。');
     if(!launch)button(card,'改用创建密钥',()=>form(true,'',target,true),'plain');
   }else if(owner){
     const prompt=()=>{
       secret=input(saved?'新的创建密钥':'创建密钥','由服务管理员提供','password',256);
       hint(card,'共享成功后在本机加密保存，之后可直接发起。请使用自己的设备。');
     };
     if(saved){
       const row=node('div',card,undefined,'strip');
       node('small',row,'已保存创建密钥');
       button(row,'更换密钥',()=>{row.remove();prompt();secret.focus()},'plain');
     }else prompt();
     hint(card,'确认后向本站共享所有方案、清单、称呼和账单，包括近期修改和账目回收站。');
   }else if(invitation){
     // The short code should never appear in a text field on the direct path.
     const source=node('details',card,undefined,'source');
     node('summary',source,'已识别一次性邀请 · 查看来源');
     node('small',source,location.origin);
     hint(card,'请核对邀请来源。权限由发起人设置，本机旅行保留。');
   }else{
     node('small',card,'将加入 '+location.host+' 的共享旅行');
     secret=input('邀请链接或一次性邀请码','粘贴本站链接或 22 位邀请码','text',512);
     secret.addEventListener('input',()=>{
       if(secret.value.length>22){
         try{secret.value=parseInvite(secret.value)}catch{/* Validate on submit. */}
       }
     });
     button(card,'粘贴邀请',async()=>{
       let value;
       try{value=await navigator.clipboard.readText()}
       catch{secret.focus();throw Error('请长按输入框，选择「粘贴」。')}
       secret.value=parseInvite(value);
       announce('已填入邀请，请确认是否加入。');
     });
     hint(card,'仅接受可信邀请。权限由发起人设置，本机旅行保留。');

   }
   button(main,owner?'确认并共享':'加入旅行',async()=>{
     announce(owner?'正在创建共享…':'正在加入旅行…');
     const code=account?'':owner?(secret?secret.value.trim():await savedSecret()):(invitation||parseInvite(secret.value));
     ensure(!target||target===active(),'请重新打开这趟旅行。');
     const id=target||choice?.value||'';
     const m=account?await cloud.create(account,id,device.value.trim()):await connect(id,device.value.trim(),code);
     if(secret)secret.value='';
     let warning='';
     try{await remember(m.device,owner&&secret?code:null)}
     catch{warning=' 当前浏览器未能记住设置，下次可能需重新输入。'}
     if(launch&&owner)unqueue(id);
   if(owner)settings(m,(account?'已关联云端账号，':'共享已创建，')+'可邀请同行人。'+warning);
     else await home('已加入「'+m.title+'」，请从旅行库打开。'+(readOnly(m)?'只读权限，修改不上传。':'')+warning);
   },'primary');
   if(owner&&!account&&cloud&&!sea)button(main,'改用账号登录',async()=>{
     const resume=()=>form(true,'',target);
     const current=await cloud.identity();
     if(current)return current.username?resume():cloud.open();
     cloud.signIn(resume);
   },'plain');
   if(invitation&&!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches){
     const transfer=node('aside',main,undefined,'transfer');
     node('strong',transfer,'想在主屏幕版使用？');
     hint(transfer,'邀请只能用一次。请先复制，再从主屏幕图标打开，选择「同行同步 → 凭码加入 → 粘贴邀请」。');
     button(transfer,'复制邀请到主屏幕版',()=>copy(inviteBase+invitation,'已复制，请在主屏幕版粘贴。'));
   }
 }
 function confirm(title,text,job,action=title){
   const main=layout(title,true);
   hint(main,text);
   button(main,action,job,'danger');
   button(main,'取消',()=>home());
 }
 function settings(m,notice='',back=true){
   if(launch&&m.accountTag&&m.accountTag!==activeLogin.tag&&!m.revoked)return renew(m).then(fresh=>settings(fresh,notice,back));
   const main=layout('管理共享',back);
   node('h2',main,m.title);
   hint(main,m.device+' · '+roleName(m)+(m.accountTag?' · 已绑定账号':''));
   if(readOnly(m))hint(main,'只读修改仅存本机。需共同编辑时请联系管理员。');
   const tasks=node('div',main,undefined,'menu');
   if(m.owner&&!m.revoked&&(!launch||m.accountTag)){
     menuItem(tasks,'share','邀请同行人',()=>invite(m));
     if(!legacyServer)menuItem(tasks,'eye','邀请只读同行人',()=>invite(m,true));
     menuItem(tasks,'device','管理设备',()=>devices(m));
   }
   if(launch&&!m.accountTag&&!sea)menuItem(tasks,'person','绑定到账号',()=>cloud.bind(m));
   if(!m.revoked&&(!launch||m.accountTag)){
     menuItem(tasks,'sync',m.auto?'暂停自动同步':'恢复自动同步',async()=>{
       await writeState({...m,auto:!m.auto},generation);await home();
     });
     const action=m.owner?'结束共享':'退出共享';
     button(main,action,()=>confirm(action,m.owner?
       '将删除这趟云端旅行并撤销所有授权。各设备的本机副本和独立备份会保留。':
       m.accountTag?'将退出当前账号下这趟同行旅行，其他已登录设备也将停止同步。本机副本保留。':
       '停止同步并撤销本机授权。本机副本保留，未上传修改不会发给旅伴。',async()=>{
         const reply=await api('leave',m.token,{});
         ensure(reply.ok===true);await forget(m.id);await home('已'+action+'，本机副本已保留。');
       },'确认'+action),'danger');
   }
   button(main,'仅本机解绑',()=>confirm('仅本机解绑',m.accountTag?'解除此设备的旅行同步并保留本机副本。可在「账号与云端」重新恢复，其他设备不受影响。':'仅删除本机的同步凭证，保留双方行程与服务器数据。'+
     (m.owner?'你会失去管理权限，无法撤销已有成员。':'下次加入需要新邀请码。'),async()=>{
       if(m.accountTag&&!m.revoked)await cloud.detach(m);
       await forget(m.id);await home('本机已解绑。');
     },'确认解绑'),'plain');
   announce(notice);
 }
 async function devices(m){
   const reply=await api('devices',m.token);ensure(Array.isArray(reply?.devices));
   const main=layout('管理设备',()=>settings(m));
   node('h2',main,m.title);
   if(reply.devices.some(d=>d.role))hint(main,'标有「账号」的成员按账号管理，其他成员按单台设备管理。');
   for(const d of reply.devices){
     const card=node('section',main,undefined,'card');
     const strip=node('div',card,undefined,'strip');
     node('strong',strip,d.device);node('span',strip,roleName(d),'tag');
     if(!d.role)legacyServer=true;
     if(d.owner)continue;
     const row=group(card);
     if(d.role){
       const change=readOnly(d)?'允许编辑':'改为只读';
       button(row,change,()=>confirm(change,'更改「'+d.device+'」的授权。已绑定成员的所有设备会同时更新。',async()=>{
         ensure((await api('role',m.token,{id:d.id,role:readOnly(d)?'editor':'viewer'}))?.ok);
         await devices(m);announce('权限已更新。');
       },'确认更改'));
     }
     button(row,'移除',()=>confirm('移除设备','将停止「'+d.device+'」的后续同步，并撤销待使用的邀请码。已绑定成员的所有设备会一起移除，本机副本仍保留。',async()=>{
       const reply=await api('revoke',m.token,{id:d.id});ensure(reply.ok===true);
       await devices(m);announce('已移除设备。');
     },'确认移除'),'danger');
   }
 }
 async function invite(m,viewer=false){
   let result;
   try{result=await api('invite',m.token,viewer?{role:'viewer'}:{})}
   catch(e){
     if(!viewer||e.status!==400)throw e;
     legacyServer=true;
     throw Error('当前服务尚未支持只读邀请。请先升级服务器。');
   }
   ensure(isInvite(result?.invite));
   const link=inviteBase+result.invite;
   const main=layout('邀请旅伴',true);
   node('h2',main,m.title);
   const ticket=node('div',main,undefined,'ticket');
   if(typeof window.tripInviteQr==='function'){
     try{
       const qr=window.tripInviteQr(link);
       qr.setAttribute('aria-label','扫码打开一次性邀请');qr.setAttribute('role','img');
       ticket.append(qr);
     }catch{/* Links and single-use codes still work on unusually long hosts. */}
   }
   node('small',ticket,(viewer?'只读':'可编辑')+' · 一次性邀请码');
   node('code',ticket,result.invite);
   hint(ticket,'15 分钟内有效，使用或重新生成后失效。');
   const share=group(main);
   button(share,'复制邀请链接',()=>copy(link),'primary');
   if(navigator.share)button(share,'分享邀请',async()=>{
     try{await navigator.share({title:'旅行手记 · 同行邀请',url:link})}
     catch(e){if(e.name!=='AbortError')throw Error('无法分享，请改用复制邀请链接。')}
   });
   hint(main,(viewer?'对方只能查看云端行程和账本。':'对方可以修改行程和账本。')+'请仅私下发给一名旅伴。');
   if(!legacyServer)button(main,viewer?'改发可编辑邀请':'改发只读邀请',()=>invite(m,!viewer));
   const row=group(main);
   button(row,'复制邀请码',()=>copy(result.invite));
   button(row,'复制地址',()=>copy(location.origin));
   hint(main,'也可分开发送站点地址和邀请码。旅伴在相同站点选择「凭码加入」。');
   node('code',main,location.origin);
 }
 // Render the same signed-in, device-local journal on both ledger pages.
 // Opening the journal and restoring a receipt never require a round trip.
 function reviewData(id){
   ensure(id&&books().some(t=>t.id===id),'请重新打开这趟旅行。');
   return parse((engine||window.tripSync).review(id,links.get(id)?.base||''));
 }
 function reviewBadge(id,data){
   const m=links.get(id);
   try{data=data||reviewData(id)}catch{return {label:'暂时无法核对账目'}}
   const pending=data.pending;
   const label=!m?queued(id)?needsReview(id)?'待核对云端旅行':'待开启云同步':'仅保存在本机'
      :m.revoked?'授权失效 · 仅本机':readOnly(m)?'只读 · 修改仅留本机'
      :pending?pending+' 笔账目待上传':m.conflict?'无待传账目 · 有冲突'
      :data.dirty?'本机有修改待同步':'账目已同步';
   return {label,pending,duplicates:data.duplicates.length,trash:data.trash.length};
 }
 const reviewTabs={history:'修改历史',duplicates:'重复提醒',trash:'回收站'};
 function reviewPage(id,tab='history',notice=''){
   const m=links.get(id),data=reviewData(id),badge=reviewBadge(id,data);
   if(!Object.hasOwn(reviewTabs,tab))tab='history';
   const main=layout('同步与记录',()=>home());
   const title=node('div',main,undefined,'hero');
   node('small',title,books().find(t=>t.id===id).title+' · 全部方案');
   node('h2',title,badge.label);
   if(m){
     const info=[roleName(m),'上次完整同步 '+formatTime(m.time)];
     if(!navigator.onLine)info.push('手机离线');
     if(!m.auto)info.push('自动同步已暂停');
     hint(title,info.join(' · '));
     if(m.ledgerTime)hint(title,'最近独立同步账本 · '+formatTime(m.ledgerTime));
     if(!m.revoked&&(!launch||m.accountTag))
       button(title,m.conflict?'处理冲突':'立即同步',()=>checkNow(m),'light');
     if(issues.get(id))node('p',main,issues.get(id),'error');
   }
   const tabs=node('div',main,undefined,'switch');tabs.classList.add('ts-review');
   for(const [key,name] of Object.entries(reviewTabs)){
     const option=button(tabs,name,()=>reviewPage(id,key));
     option.setAttribute('aria-pressed',String(key===tab));
   }
   const rows=data[tab];
   if(tab==='history'){
     hint(main,'保留最近 120 条修改，按设备记录的时间排列。设置与用户名不同的昵称，同行人就能看到你的昵称。');
     if(!rows.length)hint(main,'还没有修改记录。旧版已有数据会保留，后续改动从这里查看。');
     const feed=node('ol',main,undefined,'feed');
     for(const item of rows){
       const li=node('li',feed);
       node('small',li,formatTime(item.at)+' · '+item.who);
       node('div',li,item.text);
     }
   }else{
     const trash=tab==='trash';
     hint(main,trash?'仅可恢复最近 120 条修改中的已删账目。恢复前请核对是否已重新记账。':
       '同一方案内，日期、金额及类别或项目相同的消费可能重复。所有记录都会保留，请核对后在对应方案里修改。');
     if(!rows.length)node('p',main,trash?'暂无可恢复的账目。':'暂未发现疑似重复的消费。','empty');
     for(const item of rows){
       const card=node('section',main,undefined,'card');
       node('strong',card,item.title);
       node('p',card,item.detail,'receipt');
       if(trash)button(card,'恢复这笔',()=>{
         const back=()=>reviewPage(id,tab);
         const body=layout('恢复账目？',back);
         node('strong',body,item.title);node('p',body,item.detail,'receipt');
         hint(body,'这笔费用会重新计入对应方案的实付。'+
           (m&&!m.revoked&&!readOnly(m)?'同步后同行人也能看到。':'本次恢复将保存在本机。'));
         button(body,'确认恢复',async()=>{
           await flush();if(launch)await cloud.exact(activeLogin);
           ensure(engine.safe(id),'请先完成当前编辑。');
           engine.recover(id,item.key);
           await flush();
           reviewPage(id,tab,'已恢复这笔费用。请到相应方案的账本核对。');
         },'primary');
         button(body,'取消',back,'plain');
       });
     }
   }
   announce(notice);
 }
 function conflictView(m,c){
   const main=layout('比较修改',true),fields=c.conflicts||[];
   node('h2',main,m.title);
   if(m.ledgerTime)hint(main,'最近独立同步账本 · '+formatTime(m.ledgerTime));
   const offerWhole=parent=>{
     const whole=(choice,label)=>confirm('替换整趟旅行？','选择「'+label+'」会同步整趟旅行，并放弃另一版尚未合并的改动。另一份会保存在本机「已归档」。',
       ()=>resolveConflict(m,c,choice),'确认'+label);
     button(parent,'采用同行版本',()=>whole('remote','采用同行版本'));
     button(parent,'采用本机版本',()=>whole('local','采用本机版本'));
   };
   if(!fields.length){
     // Shape changes (e.g. an ambiguous cross-day move) may have no safe
     // field-level solution. Make the scope clear and confirm before replacing.
     node('p',main,c.summary,'diff');
     hint(main,'当前内容无法逐项合并。以下操作将替换整趟旅行。请先核对未同步的账目。');
     offerWhole(main);
   }else{
     hint(main,'逐项选择要保留的内容。没有冲突的修改自动合并，替换前的版本将保存在本机「已归档」。');
     const picks=Object.create(null),controls=[];
     const list=node('div',main,undefined,'stack');
     const foot=node('div',main,undefined,'decision');
     const progress=node('small',foot);
     progress.setAttribute('aria-live','polite');
     const save=button(foot,'确认并同步',()=>resolveConflict(m,c,picks),'primary');
     const update=()=>{
       const n=Object.keys(picks).length;
       progress.textContent='已选 '+n+' / '+fields.length+' 项';
       save.disabled=n!==fields.length;
       for(const {key,side,btn} of controls)btn.setAttribute('aria-pressed',String(picks[key]===side));
     };
     if(fields.length>1){
       const shortcuts=group(list);
       for(const [side,title] of [['local','全选本机'],['remote','全选同行']]){
         button(shortcuts,title,()=>{for(const f of fields)picks[f.key]=side;update()});
       }
     }
     const pageSize=8,shown=node('div',list,undefined,'stack');
     const showPage=offset=>{
       shown.replaceChildren();controls.length=0;
       for(const [i,f] of fields.slice(offset,offset+pageSize).entries()){
         const card=node('section',shown,undefined,'card');
         node('strong',card,(i+1+offset)+' · '+f.label);
         const select=node('div',card,undefined,'choice');
         select.setAttribute('role','group');select.setAttribute('aria-label',f.label);
         for(const [side,title] of [['local','本机'],['remote','同行']]){
           const btn=button(select,'',()=>{picks[f.key]=side;update()});
           node('small',btn,title);node('span',btn,f[side]);
           controls.push({key:f.key,side,btn});
         }
       }
       if(fields.length>pageSize){
         const row=group(shown);
         button(row,'上一页',()=>showPage(offset-pageSize)).disabled=offset===0;
         button(row,'下一页',()=>showPage(offset+pageSize)).disabled=offset+pageSize>=fields.length;
         panel.querySelector('.ts-sheet').scrollTop=0;
       }
       update();
     };
     showPage(0);
     const more=node('details',main,undefined,'source');
     node('summary',more,'需要保留整趟版本？');
     offerWhole(group(more));
   }
   button(main,'稍后处理',()=>home(),'plain');
 }
 const needsReview=id=>window.PWAStore?.getItem('@sync:'+id)==='review';
 const queued=id=>needsReview(id)||window.PWAStore?.getItem('@sync:'+id)==='requested';
 function unqueue(id){window.PWAStore?.removeItem('@sync:'+id);issues.delete(id);changed()}
 function schedule(id){
   if(needsReview(id))return;
   window.PWAStore.setItem('@sync:'+id,'requested');changed();
   setTimeout(poll,180);
 }
 async function createPending(id){
   if(!queued(id))return;
   if(!links.has(id)){
     try{await cloud.create(activeLogin,id,activeLogin.device)}
     catch(e){issues.set(id,e.message);throw e}
   }
   unqueue(id);
 }
 async function poll(){
   if(stopping||!engine||panel||busy||document.hidden||!navigator.onLine||!engine.safe())return;
   busy=true;
   try{
     await refresh();
     if(launch)for(const t of books())if(!panel&&queued(t.id)&&!needsReview(t.id)&&engine.safe(t.id)){
       try{await createPending(t.id)}catch{/* Only retry if no create request could have been sent. */}
     }
     for(const m of visible()){
       if(panel||document.hidden)break;
       if((launch&&!m.accountTag)||!m.auto||m.revoked||!engine.safe(m.id)||!books().some(t=>t.id===m.id))continue;
       try{await sync(m,false)}catch{/* next foreground poll retries transient errors */}
     }
   }catch{/* the manual panel reports local storage failures */}
   finally{
     busy=false;changed();
     const next=waitingScreen;waitingScreen=null;
     if(panel)await run(next||(()=>home()));else showPendingInvite();
   }
 }
 /* account-client */
 const cloud=typeof accountClient==='function'?accountClient():null;
 /* gate */
 if(launch){await enterAccount();await refresh()}
 // A lock change should not create a cloud trip, bypass a pause or force
 // a conflict choice. Run the normal poll once the local write is durable.
 let lockPoll;
 function planChanged(id){
   const link=links.get(id);
   if(!link||!link.auto||link.revoked||readOnly(link))return;
   clearTimeout(lockPoll);lockPoll=setTimeout(poll,350);
 }
 window.TripSync=Object.freeze({
   planChanged,planAccess:id=>{
     const m=links.get(id);
     return m?(m.revoked||readOnly(m)?'viewer':'shared'):'local';
   },
   activity:id=>reviewBadge(id),
   review:(id,tab)=>open('','',false,false,{id,tab}),
   author:()=>activeLogin?.nickname&&activeLogin.nickname!==activeLogin.username?activeLogin.nickname:'网页用户',
   open:()=>open(),account:action=>{if(cloud&&!sea)open('','',false,action||true)},schedule,profile:()=>cloud?.profile(),avatar:id=>avatarIcon(id).outerHTML,status,forget,reset:()=>forget(),shortcut,
   openTrip:()=>{const id=active();if(id)open('',id)},
   scan:()=>{
     if(sea||panel||!window.tripScanner)return;
     window.tripScanner({parseInvite,submit:code=>open(code,'',!code)});
   }
 });
 /* ai-client */
 if(launch){
   launch();
   engine=window.tripSync;
   ensure(engine&&!standalone);
   close();
   await refresh();
   changed();
 }
 // Wait for the library's initial render. Never redeem an invitation simply
 // because a link was opened by a person, a preview or a QR reader.
 function showPendingInvite(){
   if(!pendingInvite||busy||panel||document.querySelector('dialog[open]'))return;
   const code=pendingInvite;pendingInvite='';open(code);
 }
 function receiveInvite(){
   if(sea||window.libraryError)return;
   const code=window.consumeTripInvite?.();
   if(isInvite(code)){pendingInvite=code;showPendingInvite()}
 }
 window.addEventListener('tripinvite',receiveInvite);
 document.addEventListener('close',()=>queueMicrotask(showPendingInvite),true);
 queueMicrotask(()=>{receiveInvite();if(!panel)refresh().then(changed,()=>{})});
 window.addEventListener('online',()=>{changed();poll()});
 window.addEventListener('offline',changed);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll()});
 setInterval(poll,10000);
 setTimeout(poll,1900);
})(/* enter */);
