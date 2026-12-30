// Shared by both packaged, local-only WebView documents. No API key crosses the bridge.
const DS=(()=>{
 if(window.TripAI)return window.TripAI;
 const native=window.Native, enabled=typeof native?.aiRequest==='function';
 const choices={'deepseek-flash':'Flash','deepseek-v4-pro':'V4 Pro'};
 const pref='tripbook.ds.model';
 let job=null;
 const model=()=>{try{const id=window.localStorage.getItem(pref);if(Object.hasOwn(choices,id))return id}catch{}return 'deepseek-flash'};
 function setModel(id){if(Object.hasOwn(choices,id))window.localStorage.setItem(pref,id)}
 const hasKey=()=>{try{return enabled&&native.aiHasKey()===true}catch{return false}};
 const shared=()=>{try{return enabled&&native.aiShared?.()===true}catch{return false}};
 const personal=()=>{try{return enabled&&(native.aiPersonal?native.aiPersonal():hasKey())===true}catch{return false}};
 const webSearch=()=>{try{return enabled&&native.aiWebSearch?.()===true}catch{return false}};
 const thinking=()=>{try{return enabled&&native.aiThinking?.()===true}catch{return false}};
 const setThinking=on=>{try{return enabled&&native.aiSetThinking?.(on===true)===true}catch{return false}};
 const setWebSearch=on=>{try{return enabled&&native.aiSetWebSearch?.(on===true)===true}catch{return false}};
 function cancel(){
  if(!job)return;
  const {id,stop}=job;
  stop(Error('已停止等待，原行程未变。'));try{native.aiCancel(id)}catch{}
 }
 function start(type,task){
   return new Promise((resolve,reject)=>{
     if(job)return reject(Error('有一项请求正在处理，请稍候。'));
     if(!hasKey())return reject(Error('请先在手机上设置 DeepSeek API Key。'));
     const id='ds-'+Array.from(crypto.getRandomValues(new Uint32Array(3)),x=>x.toString(36)).join('-');
     const end=()=>{clearTimeout(job.timer);job=null};
     const stop=err=>{end();reject(err)};
     const timer=setTimeout(()=>{if(job?.id===id){stop(Error('等待超时，请缩短行程或稍后重试。'));native.aiCancel(id)}},type==='test'?42000:495000);
     job={id,type,timer,stop,finish:o=>{end();resolve(o)}};
     try{
       if(type==='test')native.aiTest(id);
       else native.aiRequest(id,model(),task.system,task.user,task.maxTokens);
     }catch{stop(Error('当前无法发起请求，请重新打开应用。'))}
   });
 }
 window.onDeepSeek=data=>{
  if(!data||typeof data!=='object')return;
  if(data.type==='key'){
   document.dispatchEvent(new CustomEvent('dskey',{detail:{ok:data.ok===true,message:String(data.message||'')}}));return;
  }
  if(job&&data.id===job.id&&data.type===job.type){
   if(data.ok===true)job.finish(data);
   else job.stop(Error(data.message||'DeepSeek 暂时不可用。'));
  }
 };
 window.addEventListener('pagehide',cancel);
 return Object.freeze({enabled,model,setModel,choices,hasKey,shared,personal,webSearch,setWebSearch,thinking,setThinking,editKey:()=>native.aiEditKey(),erase:()=>native.aiEraseKey(),
   request:task=>start('reply',task),test:()=>start('test'),cancel});
})();


// Both planners share the account's switches. The Android panels paint
// native controls and read AiAccess at send time, without a WebView re-render.
const PlannerModes=(()=>{
 const deep=()=>DS.thinking?.()===true;
 const limit=base=>deep()?Math.min(24576,base+4096):base;
 const send=task=>DS.request({...task,maxTokens:limit(task.maxTokens)});
 function restingSubmit(root){
   return root.querySelector('[data-a="aiSend"]:enabled,.na-actions .na-main:enabled');
 }
 function bind(root,failed){
   const modes=root.querySelector('.tb-ai-modes');
   if(!modes||!window.TripAI)return;
   modes.addEventListener('click',async event=>{
     const button=event.target.closest('button[data-ai-mode]');
     if(!button||button.disabled)return;
     // Keep a rapid second tap from sending with stale preferences or a
     // token limit calculated before the new mode was saved.
     const submit=restingSubmit(root);
     if(submit)submit.disabled=true;
     window.TripAI.paintModes(modes.parentElement,true);
     try{await window.TripAI.toggleMode(button.dataset.aiMode)}
     catch(e){if(modes.isConnected)failed(e.message)}
     finally{
       if(submit?.isConnected)submit.disabled=false;
       if(modes.isConnected)window.TripAI.paintModes(modes.parentElement);
     }
   });
 }
 return {deep,limit,send,bind};
})();

// Only the transport can supply search metadata. Never interpret a model's
// draft fields as references. Both the regular and island planner use this UI.
const WebReferences=(()=>{
 const enabled=()=>DS.webSearch?.()===true;
 const notice=()=>enabled()?'已开启联网搜索。先由 Flash 查资料，再按所选模型规划，可能增加用量。':'';
 function clean(info){
   if(!info||!['used','failed','unused'].includes(info.status))return;
   const sources=[],seen=new Set();
   if(info.status==='used'&&Array.isArray(info.sources))for(const row of info.sources.slice(0,12)){
     if(typeof row?.url!=='string'||row.url.length>2048||!/^(https:\/\/)[^\s\\]+$/i.test(row.url))continue;
     try{
       const u=new URL(row.url);
       if([...u.searchParams.keys()].some(k=>/^(?:api[_-]?key|key|access[_-]?token|auth(?:orization)?|token|password|secret|signature)$/i.test(k)))continue;
       if(u.username||u.password||u.port||u.protocol!=='https:'||!/\.[a-z]{2,63}$/i.test(u.hostname)||
         /\.(?:local|localhost|internal|home|lan)$/i.test(u.hostname)||seen.has(u.href))continue;
       seen.add(u.href);
       const title=String(row.title||'').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,96);
       sources.push({title:title||u.hostname,url:u.href});
       if(sources.length===5)break;
     }catch{}
   }
   return {status:sources.length?'used':info.status==='unused'?'unused':'failed',sources};
 }
 function render(info){
   const result=clean(info);if(!result)return null;
   const box=document.createElement('section'),summary=document.createElement('strong');
   box.className='ds-web-sources';
   summary.textContent=result.status==='used'?'联网参考 · '+result.sources.length+' 条':
     result.status==='unused'?'本次未使用网页资料':'未获得可核对的网页来源';
   box.append(summary);
   for(const item of result.sources){
     const a=document.createElement('a'),host=new URL(item.url).hostname;
     a.href=item.url;a.target='_blank';a.rel='noreferrer noopener';a.referrerPolicy='no-referrer';
     a.textContent=(item.title===host?'':item.title+' · ')+host+' ↗';
     box.append(a);
   }
   return box;
 }
 return Object.freeze({enabled,notice,clean,render,html:data=>render(data)?.outerHTML||''});
})();
