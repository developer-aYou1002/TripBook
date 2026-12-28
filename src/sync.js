// Trip-level sync boundary. Android owns credentials, transport and the last
// acknowledged revision. Neither the whole library nor its backups cross here.
;(()=>{
 const sea=typeof IslandHost!=='undefined';
 if(standalone)return;
 const {check,normalize}=T, encode=JSON.stringify;
 const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const same=(a,b)=>{
   if(a===b)return true;
   if(Array.isArray(a))return Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>same(v,b[i]));
   if(!object(a)||!object(b))return false;
   const keys=Object.keys(a);
   return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
 };
 const pick=(x,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(x,k)).map(k=>[k,x[k]]));
 const mapFields=(x,fn)=>Object.fromEntries(Object.keys(x||{}).sort().map(k=>[k,fn(x[k])]));

 // The built-in island validator accepts extra keys for legacy files. Send an
 // explicit schema only. Normalize lazily-created defaults before comparing.
 function islandPlan(p){
   const s=p?.schedule||{},order=s.order||{};
   const visible=new Set(Object.values(order).flat());
   const included=k=>{
     if(k.startsWith('custom-'))return visible.has(k);
     const group=k.split('-')[0];
     return !order[group]||visible.has(k);
   };
   const selected=(x,keys)=>mapFields(Object.fromEntries(Object.entries(x||{}).filter(([k])=>included(k))),v=>pick(v,keys));
   const schedule={
     out:s.out||'07:54',in:s.in||'10:03',...pick(s,['buffer','uncapped','transport']),
     order:mapFields(order,ids=>ids),
     custom:selected(s.custom,['group','title','note','duration','custom']),
     edits:selected(s.edits,['title','note','mode','start','duration']),
     legs:mapFields(s.legs,v=>({mode:v.mode,minutes:mapFields(v.minutes,n=>n)}))
   };
   return {
     train:p?.train||'19:00',schedule,...(p?.names?{names:p.names}:{}),
     entries:(p?.entries||[]).map(e=>pick(e,['id','item','amount','payer','day','memo'])),
     checks:[...(p?.checks||[])].sort(),closed:[...(p?.closed||[])].sort(),
     steps:(p?.steps||[]).filter(included).sort(),estimates:mapFields(p?.estimates,n=>n)
   };
 }
 function project(trip){
   const t=normalize(trip);
   t.id='shared';t.modified=0;
   delete t.archived;delete t.undo;delete t.cover;delete t.active;
   if(t.kind==='nanao'){
     t.data={active:'B',A:islandPlan(t.data?.A),B:islandPlan(t.data?.B)};
   }else{
     for(const p of t.plans)for(const d of p.days)for(const a of d.items)delete a.photo;
   }
   return t;
 }
 const bad='共享旅行格式不兼容或数据不完整，未替换本机。';
 // Reject malformed UTF-16 instead of losing data on the UTF-8 transport or
 // failing later when a map link is URL encoded.
 function validStrings(x){
   if(typeof x==='string')return !/[\ud800-\udfff]/u.test(x);
   return !x||typeof x!=='object'||Object.values(x).every(validStrings);
 }
 function decoded(s){
   try{
     check(typeof s==='string'&&s.length<=5*1024*1024);
     const raw=T.parse(s),t=project(raw);
     // No defaults, extra keys, dropped bill references, injected local fields,
     // or silently clamped amounts are accepted from another device.
     check(same(raw,t)&&validStrings(t));
     return t;
   }catch{throw Error(bad)}
 }
 const safe=id=>!window.libraryError&&!document.querySelector('dialog[open]')&&
   (sea?ready&&!lockedSave&&(id===undefined||IslandHost.record?.id===id)&&!document.querySelector('.dragging')
       :page!=='ai'&&!drag&&!sheet.open);
 function read(id){
   const t=sea?IslandHost.record:allTrips.get(id);
   check(t&&t.id===id&&!window.libraryError,'找不到这次旅行，请返回旅行库核对。');
   if(sea)check(!lockedSave&&same(project(t),project({...t,data:model})),'南澳行程尚未保存，请稍后再试。');
   return t;
 }
 const snapshot=id=>{
   const t=project(read(id));
   check(validStrings(t),'请检查行程中的特殊字符。');
   return encode(t);
 };

 // A field edited on just one side wins. A delete against an edit or two
 // different values of one field require an explicit user choice.
 const labels={title:'名称',people:'人数',names:'同行人',start:'开始时间',departure:'发车时间',buffer:'预留时间',
   budget:'预算',amount:'实付金额',payer:'付款人',memo:'消费备注',entries:'账本',closed:'结清状态',day:'消费日期',
   order:'行程顺序',items:'行程顺序',checks:'清单',steps:'完成状态',plans:'方案',days:'日程',train:'返程车次',
   lock:'锁定时间',duration:'用时',done:'完成状态',note:'行程备注',selected:'交通方式',options:'交通方案',
   edits:'编排',custom:'新增行程',legs:'分段交通',mode:'方式',transport:'返程方式',estimates:'估价',A:'南澳 A',B:'南澳 B'};
 class Conflict extends Error{}
 function conflict(path,left,right){
   const label=path.map((k,i)=>typeof k==='number'?'第 '+(k+1)+(path[i-1]==='days'?' 天':' 项'):labels[k]).filter(Boolean).join(' · ');
   const show=x=>{
     if(x===undefined)return '已删除';
     if(path.at(-1)==='amount')return '¥'+(path[0]==='data'?x/100:x).toFixed(2);
     if(typeof x==='number')return String(x);
     if(typeof x==='string')return Array.from(x.replace(/[\s\u202a-\u202e\u2066-\u2069]+/g,' ')).slice(0,32).join('')||'空白';
     return '已修改';
   };
   const hint=arguments.length===3?'\n本机 '+show(left)+'\n同行 '+show(right):'';
   throw new Conflict((label||'旅行')+' 有相互冲突的修改'+hint);
 }
 function byId(base,left,right,path){
   const index=rows=>new Map(rows.map(r=>[r.id,r]));
   const [b,l,r]=[base,left,right].map(index);
   const [bs,ls,rs]=[b,l,r].map(m=>[...m.keys()]);
   let ids;
   if(same(ls,bs))ids=rs;
   else if(same(rs,bs)||same(ls,rs))ids=ls;
   else{
     // Ledger order is append-only. Preserve surviving order and converge
     // independently of which phone reaches the server first.
     if(path.at(-1)!=='entries')conflict(path);
     for(const m of [l,r])if(!same([...m.keys()].filter(k=>b.has(k)),bs.filter(k=>m.has(k))))conflict(path);
     const extra=[...new Set([...ls,...rs])].filter(k=>!b.has(k)).sort();
     ids=[...bs.filter(k=>l.has(k)&&r.has(k)),...extra];
   }
   for(const [id,item] of b){
     if(!l.has(id)&&r.has(id)&&!same(r.get(id),item)||!r.has(id)&&l.has(id)&&!same(l.get(id),item))
       conflict(path,l.get(id),r.get(id));
   }
   return ids.map((key,i)=>merge(b.get(key),l.get(key),r.get(key),[...path,i]));
 }
 // Daily arrays alone cannot distinguish a move to another day from a
 // deletion. Check identities across the entire plan before merging each day.
 function checkMoves(b,l,r,path){
   const positions=days=>new Map(days.flatMap((d,i)=>d.items.map(a=>[a.id,i])));
   const L=positions(l),R=positions(r);
   const describe=i=>i===undefined?undefined:'移至第 '+(i+1)+' 天';
   b.forEach((d,i)=>d.items.forEach((a,j)=>{
     const x=L.get(a.id),y=R.get(a.id);
     if(x!==i&&y!==i&&x!==y)conflict([...path,'days',i,'items',j],describe(x),describe(y));
   }));
 }
 // On the island, the active leg duration lives in edits, separately from
 // the selected mode. Never transfer an offline bus time to a taxi or bike.
 function checkLegs(b,l,r,path){
   for(const id of new Set([...Object.keys(l.legs),...Object.keys(r.legs),...Object.keys(b.legs)])){
     const mode=s=>s.legs[id]?.mode,minutes=s=>s.edits[id]?.duration;
     if(mode(l)!==mode(r)&&(mode(l)!==mode(b)&&minutes(r)!==minutes(b)||
        mode(r)!==mode(b)&&minutes(l)!==minutes(b)))conflict([...path,'legs','duration']);
   }
 }
 function merge(b,l,r,path=[]){
   if(same(l,r)||same(b,r))return l;
   if(same(b,l))return r;
   if(object(b)&&object(l)&&object(r)){
     if(Object.hasOwn(b,'options')&&(!same(l.options,b.options)&&r.selected!==b.selected||
        !same(r.options,b.options)&&l.selected!==b.selected))conflict([...path,'options']);
     // Expense days are indices. Avoid attributing an offline bill to a
     // different day if the other device shortened the schedule.
     if(b.days&&(l.days.length<b.days.length&&!same(r.entries,b.entries)||
        r.days.length<b.days.length&&!same(l.entries,b.entries)))conflict([...path,'days']);
     if(b.days)checkMoves(b.days,l.days,r.days,path);
     if(path.at(-1)==='schedule')checkLegs(b,l,r,path);
     const result={};
     for(const k of new Set([...Object.keys(b),...Object.keys(l),...Object.keys(r)])){
       const get=x=>Object.hasOwn(x,k)?x[k]:undefined;
       const v=merge(get(b),get(l),get(r),[...path,k]);
       if(v!==undefined)result[k]=v;
     }
     return result;
   }
   if(Array.isArray(b)&&Array.isArray(l)&&Array.isArray(r)){
     const key=path.at(-1);
     if(key==='items'||key==='entries')return byId(b,l,r,path);
     if(path[0]==='data'&&['closed','steps','checks'].includes(key)){
       const [B,L,R]=[b,l,r].map(x=>new Set(x));
       return [...new Set([...l,...r])].filter(k=>!B.has(k)||L.has(k)&&R.has(k)).sort();
     }
     // Plans, days and checklist rows have no stable IDs in local files.
     // Never align two independently resized lists by position.
     if(['plans','days','checks','names'].includes(key)&&b.length===l.length&&b.length===r.length){
       if(key==='plans'||key==='checks'){
         const titles=new Set(b.map(v=>v.title));
         if([l,r].some(rows=>rows.some((v,i)=>v.title!==b[i].title&&titles.has(v.title))))conflict(path);
       }
       return b.map((v,i)=>merge(v,l[i],r[i],[...path,i]));
     }
   }
   conflict(path,l,r);
 }
 function restoreLocal(t,old){
   if(!old)return true;
   t.id=old.id;t.cover=old.cover;t.archived=old.archived;
   if(t.kind==='nanao'){
     t.data={...t.data,active:old.data?.active||'B'};
     // Retain the local "undo deletion" slot on unrelated edits, e.g. a bill.
     for(const name of ['A','B']){
       const previous=old.data?.[name],next=t.data[name];
       if(previous?.schedule&&same(islandPlan(previous).schedule,next.schedule))
         t.data[name]={...next,schedule:previous.schedule};
     }
     if(old.undo)t.undo=old.undo;
     return true;
   }
   // Copied plans reuse their source's item IDs. After a deletion, moving
   // photos by array index alone can attach them to another plan's copy.
   const matching=(p,i)=>{
     const hits=t.plans.map((x,j)=>x.title===p.title?j:-1).filter(j=>j>=0);
     if(hits.length===1&&old.plans.filter(x=>x.title===p.title).length===1)return hits[0];
     if(t.plans.length!==old.plans.length)return -1;
     const title=t.plans[i].title;
     if(title===p.title||!hits.length&&!old.plans.some(x=>x.title===title))return i;
     return -1;
   };
   const selected=matching(old.plans[old.active],old.active);
   t.active=selected<0?Math.min(old.active,t.plans.length-1):selected;
   let complete=true;
   old.plans.forEach((p,i)=>{
     const next=t.plans[matching(p,i)];
     const items=new Map(next?.days.flatMap(d=>d.items.map(x=>[x.id,x])));
     for(const d of p.days)for(const x of d.items)if(x.photo){
       const row=items.get(x.id);
       if(!row||row.photo)complete=false;
       else row.photo=x.photo;
     }
   });
   return complete;
 }
 function plan(id,baseText,remoteText){
   const old=read(id),local=project(old),base=decoded(baseText),remote=decoded(remoteText);
   check(base.kind===local.kind&&remote.kind===base.kind,bad);
   const result={status:'conflict',local:encode(local),merged:'',summary:''};
   try{
     const candidate=merge(base,local,remote);
     const out=decoded(encode(candidate));
     if(!restoreLocal(normalize(out),old))throw new Conflict('同行人的修改会影响本机照片，请先保留副本');
     result.status=same(local,remote)?'same':same(out,remote)?'pull':same(out,local)?'push':'merge';
     result.summary={same:'双方内容一致',pull:'同行人的更新可接收',push:'本机修改待上传',merge:'双方改动可合并'}[result.status];
     result.merged=encode(out);
   }catch(e){
     result.summary=e instanceof Conflict?e.message:'两边的修改合在一起会导致数据不一致';
   }
   return encode(result);
 }
 function store(t){
   if(sea)StoragePort.write('tb_'+t.id,encode(t));
   else put(t);
 }
 function display(t){
   if(sea){
     for(const key of ['A','B']){
       if(model[key].train!==t.data[key].train||!same(model[key].schedule,t.data[key].schedule)){
         historyByPlan[key]={before:[],after:[]};
         if(key===model.active)resetConfirmation();
       }
     }
     Object.assign(IslandHost.record,t);
     // Avoid aliasing the stored snapshot. IslandHost uses it for dirty checks.
     Object.assign(model,T.parse(encode(t.data)));
     showPlan();window.syncApp?.();
   }else{
     if(current?.id===t.id){
       current=t;undo=[];redo=[];
       dayIndex=Math.min(dayIndex,t.plans[t.active].days.length-1);
     }
     render();
   }
 }
 function apply(id,expectedLocalText,mergedText,keepCopy=false){
   check(safe(id),'请先完成当前编辑，再同步。');
   const join=id==='',old=join?null:read(id);
   check(!join||!sea&&expectedLocalText==='',bad);
   const wire=decoded(mergedText),changed='本机已变化，请重新同步。';
   if(old){
     check(wire.kind===old.kind,bad);
     check(same(project(old),decoded(expectedLocalText)),changed);
     const persisted=StoragePort.read('tb_'+id);
     check(persisted&&same(normalize(T.parse(persisted)),normalize(old)),changed);
   }
   const next=normalize({...wire,id:join?T.unique():id,modified:Date.now()});
   check(restoreLocal(next,old)||keepCopy===true,'行程中有未共享的照片，请先保留本机副本。');
   const saved=normalize(next),value=encode(project(saved));
   check(same(wire,T.parse(value)),bad);
   if(keepCopy===true){
     const source=old||saved;
     const title=source.title.slice(0,50).replace(/[\ud800-\udbff]$/,'')+(old?' · 同步前副本':' · 同行人副本');
     if(old)store(normalize({...old,id:T.unique(),title,archived:true,modified:Date.now()}));
     else{
       saved.title=title;saved.archived=true;
       store(saved);render();
       return encode({id:saved.id,snapshot:encode(project(saved))});
     }
   }
   store(saved);display(saved);
   return encode({id:saved.id,snapshot:value});
 }
 window.tripSync=Object.freeze({snapshot,plan,apply,safe});
})();
