// Installed only after the account gate, never in a downloaded HTML copy.
// Keep credentials in the encrypted device vault, outside PWAStore and exports.
if(launch)await (async()=>{
 const owner=activeLogin, choices={'deepseek-flash':'Flash','deepseek-v4-pro':'V4 Pro'};
 const pref='tripbook.ds.model', book=window.PWAStore;
 const model=()=>Object.hasOwn(choices,book.getItem(pref))?book.getItem(pref):'deepseek-flash';
 function setModel(id){if(Object.hasOwn(choices,id))book.setItem(pref,id)}
 let unverified=false,state='unknown',direct='',mapKey='',job=null,consent='',panelAI=null,loading=null,readError=false;
 const current=async()=>{try{await cloud.exact(owner);return Date.now()<owner.expires}catch{return false}};
 const announce=()=>window.dispatchEvent(new Event('tripbook-ai-source'));
 const shared=()=>state==='shared'||state==='waiting',personal=()=>!!direct;
 const hasKey=()=>state==='shared'||(state==='personal'&&personal());
 const tools=()=>!!mapKey;
 async function loadPrivate(){
   const row=await localSetting('ai');
   if(!row){direct=mapKey='';return}
   const v=parse(await unseal(row));
   ensure(v.account===owner.account&&typeof v.deepseek==='string'&&typeof v.amap==='string');
   direct=v.deepseek;mapKey=v.amap;
 }
 try{await loadPrivate()}catch{readError=true}
 async function storePrivate(deepseek,amap){
   if(job||!await current())throw Error('账号已切换或请求尚未结束，请重试。');
   const record=deepseek||amap?await seal(json({account:owner.account,deepseek,amap})):null;
   await cloud.exact(owner);
   await vault('readwrite',s=>record?s.put(record,localKey('ai')):s.delete(localKey('ai')));
   direct=deepseek;mapKey=amap;readError=false;consent='';announce();
 }
 function update(next){
   if(state===next)return;
   state=next;consent='';announce();
 }
 // Resolve on demand so a slow or sleeping home server never holds up startup.
 async function refresh(){
   if(loading)return loading;
   loading=(async()=>{
     try{
       const prior=direct,priorMap=mapKey;
       try{await loadPrivate();readError=false}catch{readError=true;direct=mapKey=''}
       if(direct!==prior||priorMap!==mapKey){consent='';announce()}
       const p=await cloud.request(owner,'ai/policy',{},7000);
       ensure(['personal','shared'].includes(p.mode)&&typeof p.ready==='boolean'&&!!p.revision);
       // Persist only the last confirmed mode. It can prevent a fallback but
       // never grants shared access, even if the device database is edited.
       if(await localSetting('ai-last-mode')!==p.mode)
         await vault('readwrite',s=>s.put(p.mode,localKey('ai-last-mode')));
       if(unverified){unverified=false;consent='';announce()}
       update(p.mode==='shared'?(p.ready?'shared':'waiting'):'personal');
     }catch(e){
       // Like Android, ask for explicit personal billing on each connection
       // failure. A rejected session, HTTP error or prior grant never qualifies.
       unverified=e.status===0&&navigator.onLine&&!shared()&&personal()&&await current()&&
         await localSetting('ai-last-mode').catch(()=>null)==='personal';
       consent='';update(unverified?'personal':'unknown');announce();
     }
     return state;
   })();
   try{return await loading}finally{loading=null}
 }
 const changed='AI 使用方式已变化，请核对后重新发送。';
 function checkSource(before){
   if(state!==before)throw Error(changed);
   if(state==='unknown')throw Error('无法确认 AI 使用方式，请联网并检查旅行手记服务器。');
   if(!hasKey())throw Error(shared()?'请等待管理员配置服务器密钥。':'请先配置个人 DeepSeek 密钥。');
 }
 function cancel(){job?.abort()}
 window.addEventListener('pagehide',()=>{cancel();consent=''});
 window.addEventListener('offline',()=>{cancel();update('unknown')});
 const retry=()=>{if(panelAI||job||document.querySelector('.dsRoot,#tb-chat[open]'))void refresh()};
 setInterval(()=>{if(!document.hidden&&navigator.onLine)retry()},31000);
 window.addEventListener('online',retry);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)retry()});
 function failStatus(status,relay){
   const hints={
    400:'请求不符合要求，请缩短输入或更换模型。',401:relay?'登录已失效，请重新登录。':'请检查个人 DeepSeek 密钥。',
    402:relay?'管理员的 DeepSeek 额度不足。':'个人 DeepSeek 额度不足。',
    403:relay?changed:'无法访问 DeepSeek，请检查个人密钥和网络。',409:changed,
    413:'输入太长，请精简行程或新建对话。',422:'请核对模型和输入内容。',429:'请求过于频繁，请稍后再试。',
    502:'上游服务不可用，请核对管理员密钥或稍后重试。',504:'响应超时，请稍后重试。'
   };
   throw Error(hints[status]||'AI 服务暂时不可用，请稍后重试。');
 }
 const interrupted='回复不完整，请重试。';
 function completed(reason){
   if(reason==='length')throw Error('回复超出长度限制，请缩短天数或拆分问题。');
   ensure(reason==='stop',interrupted);
 }
 // A UTF-8 character, JSON event or tool argument can span multiple chunks.
 async function stream(res,onText,verify){
   ensure(res.body&&/text\/event-stream/i.test(res.headers.get('content-type')||''),interrupted);
   const reader=res.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true}),calls=[];
   let buffer='',content='',reason='',end=false,size=0;
   function line(raw){
     if(!raw.startsWith('data:'))return;
     const data=raw.slice(5).trim();
     if(!data)return;
     if(data==='[DONE]'){end=true;return}
     let part;
     try{part=parse(data)}catch{throw Error(interrupted)}
     ensure(!part.error&&!end,interrupted);
     const c=part.choices?.[0];if(!c)return;
     const delta=c.delta||{};
     if(delta.content){
       ensure(typeof delta.content==='string'&&content.length+delta.content.length<=150000,interrupted);
       content+=delta.content;onText?.(content);
     }
     for(const item of delta.tool_calls||[]){
       const i=item.index;
       ensure(Number.isInteger(i)&&i>=0&&i<10,interrupted);
       const call=calls[i]??={type:'function',id:'',function:{name:'',arguments:''}};
       call.id+=item.id||'';
       call.function.name+=item.function?.name||'';
       call.function.arguments+=item.function?.arguments||'';
       ensure(call.function.arguments.length<=16000&&call.id.length<=256,interrupted);
     }
     if(c.finish_reason)reason=c.finish_reason;
   }
   try{
     while(!end){
       const {done,value}=await reader.read();
       verify();
       if(done){line(buffer+decoder.decode());break}
       ensure((size+=value.length)<=6000000,interrupted);
       const lines=(buffer+decoder.decode(value,{stream:true})).split('\n');
       buffer=lines.pop();
       for(const raw of lines)line(raw);
     }
   }finally{reader.cancel().catch(()=>{})}
   ensure(end&&!!reason,interrupted);
   if(reason==='tool_calls'){
     ensure(calls.length,interrupted);
     for(const call of calls)ensure(call?.id&&/^amap_(weather|places|route)$/.test(call.function.name),interrupted);
   }else{completed(reason);ensure(!calls.length&&content.trim(),interrupted)}
   return {content,calls};
 }
 async function run(kind,input={}){
   if(job)throw Error('已有 AI 请求在处理中。');
   ensure(navigator.onLine,'当前离线，联网后可继续使用 AI。');
   const controller=job=new AbortController(),signal=controller.signal,before=state;
   const probe=kind==='test',talk=kind==='chat',withMaps=talk&&tools();
   let timeout=false;
   const stop=()=>controller.abort();
   input.signal?.addEventListener('abort',stop,{once:true});
   const timer=setTimeout(()=>{timeout=true;stop()},probe?41000:490000);
   function live(){ensure(!signal.aborted&&!input.signal?.aborted&&!stopping,'请求已停止。')}
   try{
     if(loading)await loading;
     await refresh();live();
     checkSource(before==='unknown'?state:before);
     const source=state,initialKey=direct,initialMap=mapKey,relay=shared(),ticket=source+(withMaps?'+map':'');
     const selected=Object.hasOwn(choices,input.model)?input.model:model();
     if(unverified){
       ensure(window.confirm('暂时连不上账号服务器，无法确认最新授权。仅本次用本机个人密钥直连 DeepSeek，费用由你承担。'+
         (withMaps?'天气、地点或路线查询可能发送至高德。':'')+'继续吗？'),'已取消发送。');
     }else if(!probe&&consent!==ticket){
       const via=relay?'相关对话或行程将通过旅行手记服务器发送至 DeepSeek，费用由管理员承担。':
         '相关对话或行程将直连 DeepSeek，费用由你的个人密钥承担。';
       ensure(window.confirm(via+(withMaps?'\n查询时会将城市和地点发给高德，查询结果交给 DeepSeek。':'')+'\n请勿发送敏感信息。继续吗？'),'已取消发送。');
       consent=ticket;
     }
     async function send(body,again=false){
       if(again)await refresh();
       live();checkSource(source);ensure((relay||direct===initialKey)&&(!withMaps||initialMap===mapKey),changed);await cloud.exact(owner);live();
       const path=relay?'/v1/ai/'+(probe?'models':'chat'):'https://api.deepseek.com/'+(probe?'models':'chat/completions');
       const get=probe&&!relay;
       const headers={Authorization:'Bearer '+(relay?owner.token:direct),Accept:talk?'text/event-stream':'application/json'};
       if(!get)headers['Content-Type']='application/json';
       const res=await fetch(path,{method:get?'GET':'POST',headers,signal,cache:'no-store',credentials:'omit',
         mode:relay?'same-origin':'cors',redirect:'error',referrerPolicy:'no-referrer',body:get?undefined:json(body)});
       await cloud.exact(owner);live();
       if(!res.ok){
         if(relay&&[401,403,409].includes(res.status))await refresh();
         failStatus(res.status,relay);
       }
       const reply=talk?await stream(res,input.onText,live):await res.json();
       await cloud.exact(owner);live();checkSource(source);
       return reply;
     }
     if(probe){
       const res=await send({});
       ensure(Array.isArray(res.data)&&res.data.length,'未获取到模型列表，请检查密钥。');
       return {ok:true,message:'连接成功',available:res.data.some(m=>m.id===selected)};
     }
     const base={model:selected,thinking:{type:'disabled'},stream:talk};
     if(!talk){
       const res=await send({...base,messages:[{role:'system',content:input.system},{role:'user',content:input.user}],
         response_format:{type:'json_object'},max_tokens:input.maxTokens});
       const first=res.choices?.[0];completed(first?.finish_reason);
       ensure(typeof first.message?.content==='string'&&first.message.content.length<=300000,interrupted);
       return {content:first.message.content,totalTokens:Number(res.usage?.total_tokens)||0};
     }
     const kit=withMaps&&mapKey?createTripTools({key:mapKey,signal,onStatus:input.onStatus}):null;
     const messages=input.messages.map(({role,content})=>({role,content}));
     if(kit)messages.unshift({role:'system',content:kit.rules});
     let count=0;
     for(let round=0;round<=3;round++){
       const body={...base,messages,max_tokens:8192};
       if(kit&&round<3&&count<10)body.tools=kit.schemas;
       const {content,calls}=await send(body,round>0);
       if(!calls.length)return {content,legs:kit?.legs||[],facts:kit?.facts||[],missing:!!kit?.missing};
       ensure(body.tools&&(count+=calls.length)<=10,'地图查询次数已达上限，请减少地点。');
       messages.push({role:'assistant',content,tool_calls:calls});
       for(const call of calls){
         live();await cloud.exact(owner);checkSource(source);
         let args;
         try{args=parse(call.function.arguments)}catch{throw Error('地图查询参数不完整，请重试。')}
         const result=await kit.invoke(call.function.name,args);
         messages.push({role:'tool',tool_call_id:call.id,content:result});
       }
     }
   }catch(e){
     if(timeout)throw Error('等待超时，请缩短行程或稍后重试。');
     if(signal.aborted||input.signal?.aborted)throw Error('请求已停止。');
     if(e instanceof TypeError||e instanceof DOMException||e instanceof SyntaxError)throw Error('网络中断或返回格式异常，请重试。');
     throw e;
   }finally{
     clearTimeout(timer);input.signal?.removeEventListener('abort',stop);stop();job=null;
   }
 }
 /* ai-settings */
 window.TripAI=Object.freeze({enabled:true,choices:Object.freeze(choices),model,setModel,shared,personal,hasKey,tools,current,
   refresh,settings,editKey:settings,cancel,test:()=>run('test'),request:input=>run('plan',input),chat:input=>run('chat',input),
   source:()=>state,unverified:()=>unverified});
})();
