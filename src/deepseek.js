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
 return Object.freeze({enabled,model,setModel,choices,hasKey,shared,personal,editKey:()=>native.aiEditKey(),erase:()=>native.aiEraseKey(),
   request:task=>start('reply',task),test:()=>start('test'),cancel});
})();

