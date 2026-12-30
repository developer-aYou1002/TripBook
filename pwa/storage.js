// The shared itinerary engine expects a synchronous Storage API. Keep a
// consistent in-memory view and acknowledge each write only at IDB commit.
async function openTripBookStore(name,keysOnly=false){
 const connection=await new Promise((ok,no)=>{
   const r=indexedDB.open(name,1);
   r.onupgradeneeded=()=>r.result.createObjectStore('records');
   r.onsuccess=()=>ok(r.result); r.onerror=()=>no(r.error); r.onblocked=()=>no(Error('请先关闭其他旅行手记窗口'));
 });
 let memory=new Map(),serial=0,writeFailure=null,tail=Promise.resolve();
 await new Promise((ok,no)=>{
   const table=connection.transaction('records').objectStore('records');
   const req=keysOnly?table.openKeyCursor():table.openCursor();
   req.onerror=()=>no(req.error);
   req.onsuccess=()=>{const c=req.result;if(!c)return ok();
     if(c.key==='@serial')serial=c.value;else memory.set(c.key,keysOnly?null:c.value);c.continue()};
 });
 const alertStorage=msg=>{
   if(document.getElementById('disk-warning'))return;
   const warning=document.createElement('div');warning.id='disk-warning';warning.role='alert';
   warning.textContent=msg;document.body.prepend(warning);
 };
 const channel=typeof BroadcastChannel==='function'?new BroadcastChannel(name):null;
 function stop(err){
   writeFailure=err;alertStorage('未能保存到本机。请先导出当前行程，再关闭其他窗口并重新打开。');
 }
 function commit(change){
   if(writeFailure)throw writeFailure;
   tail=tail.then(()=>new Promise((ok,no)=>{
     const tx=connection.transaction('records','readwrite'),store=tx.objectStore('records');
     tx.onabort=()=>no(Error('本机存储失败或其他窗口已修改旅行'));
     const r=store.get('@serial');
     r.onsuccess=()=>{
       if((r.result||0)!==serial){tx.abort();return}
       change(store);store.put(serial+1,'@serial');
     };
     tx.oncomplete=()=>{serial++;channel?.postMessage(serial);ok()};
   }));
   tail.catch(stop);return tail;
 }
 if(channel)channel.onmessage=e=>{
   if(e.data>serial)stop(Error('请重新打开，另一窗口已更新行程'));
 };
 connection.onversionchange=()=>{connection.close();stop(Error('请重新打开'))};
 const api={
   close(){connection.close();channel?.close()},
   get length(){return memory.size},key(i){return [...memory.keys()][i]??null},
   keys(){return [...memory.keys()]},getItem(k){return memory.get(k)??null},
   setItem(k,v){
     v=String(v);if(memory.get(k)===v)return;
     commit(s=>s.put(v,k));memory.set(k,v);
     if(k.startsWith('tb_'))queueMicrotask(()=>window.dispatchEvent(new Event('tripbookedit')));
   },
   removeItem(k){if(!memory.has(k))return;commit(s=>s.delete(k));memory.delete(k)},
   async flush(){await tail;if(writeFailure)throw writeFailure},
   async replace(values){
     const next=new Map(Object.entries(values));
     await commit(s=>{s.clear();for(const [k,v] of next)s.put(v,k)});
     memory=next;
   }
 };
 if(!keysOnly)window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
 return api;
};
