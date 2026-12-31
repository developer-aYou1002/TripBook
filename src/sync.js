// Trip-level sync boundary. Android owns credentials, transport and the last
// acknowledged revision. Neither the whole library nor its backups cross here.
;(()=>{
 const sea=typeof IslandHost!=='undefined';
 if(standalone)return;
 if(sea)window.trackIslandChanges=TravelActivity.track;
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
 // The wire contains only the explicit group choice, never a browsing tab
 // or a 3.13 device-only lock. 'none' is an intentional shared unlock.
 function expand(wire){
   if(!Object.hasOwn(wire,'planLock'))return normalize(wire);
   const key=wire.planLock,sea=wire.kind==='nanao';
   check(key==='none'||(sea?key==='A'||key==='B':
     typeof key==='string'&&/^[0-7]$/.test(key)&&wire.plans?.length>1&&wire.plans[+key]),bad);
   const t={...wire};
   delete t.planLock;
   const state=sea?(t.data={...wire.data}):t;
   state.planChosen=true;
   if(key!=='none')state.lockedPlan=sea?key:+key;
   return normalize(t);
 }
 function project(trip){
   const t=normalize(trip);
   t.id='shared';t.modified=0;
   const state=t.kind==='nanao'?t.data:t;
   if(state?.planChosen)t.planLock=String(state.lockedPlan??'none');
   delete t.planChosen;
   delete t.syncCopy;delete t.archived;delete t.undo;delete t.cover;delete t.active;delete t.lockedPlan;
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
     const raw=T.parse(s),t=project(expand(raw));
     // No defaults, extra keys, dropped bill references, injected local fields,
     // or silently clamped amounts are accepted from another device.
     check(same(raw,t)&&validStrings(t));
     return t;
   }catch{throw Error(bad)}
 }
 const safe=id=>!window.libraryError&&!document.querySelector('dialog[open]')&&
   (sea?ready&&!lockedSave&&!editable&&!document.getElementById('amount').value&&!document.getElementById('memo').value.trim()&&(id===undefined||IslandHost.record?.id===id)&&!document.querySelector('.dragging')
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
 const labels={planLock:'出行方案',data:'双方案',doneLabel:'完成状态',station:'车站',place:'地点',category:'类型',estimate:'预估费用',origin:'出发地',destination:'目的地',title:'名称',people:'人数',names:'同行人',start:'开始时间',departure:'发车时间',buffer:'预留时间',
   budget:'预算',amount:'实付金额',payer:'付款人',memo:'消费备注',entries:'账本',closed:'结清状态',day:'消费日期',
   order:'行程顺序',items:'行程顺序',checks:'清单',steps:'完成状态',plans:'方案',days:'日程',train:'返程车次',
   lock:'锁定时间',duration:'用时',done:'完成状态',note:'行程备注',selected:'交通方式',options:'交通方案',
   edits:'编排',custom:'新增行程',legs:'分段交通',mode:'方式',transport:'返程方式',estimates:'估价',A:'南澳 A',B:'南澳 B'};
 class Conflict extends Error{}
 // One synchronous comparison at a time. The UI must check both snapshots
 // again before sending choices. Keys depend only on the compared field path.
 let comparison;
 const compact=x=>Array.from(String(x).replace(/[\s\u202a-\u202e\u2066-\u2069]+/g,' ')).slice(0,100).join('')||'空白';
 function show(x,path){
   if(path[0]==='planLock'){
     if(x===undefined)return '尚未共享选择';
     if(x==='none')return '解除锁定';
     if(x==='A'||x==='B')return '锁定方案 '+x;
     return '锁定第 '+(+x+1)+' 套 · '+compact(comparison?.titles?.[+x]||'');
   }
   if(x===undefined)return '已删除';
   if(path.at(-1)==='amount')return '¥'+(path[0]==='data'?x/100:x).toFixed(2);
   if(typeof x==='boolean')return x?'是':'否';
   if(Array.isArray(x))return compact(x.map(a=>a?.title||a?.mode||a?.id||a).join(' → '));
   if(object(x))return compact([x.title||x.item,x.amount!==undefined?show(x.amount,[...path,'amount']):'',x.note||x.memo].filter(Boolean).join(' ')||encode(x));
   return compact(x);
 }
 function conflict(path,left,right){
   const label=path.map((k,i)=>typeof k==='number'?'第 '+(k+1)+(path[i-1]==='days'?' 天':' 项'):labels[k]||k).join(' · ');
   throw new Conflict((label||'旅行')+' 有相互冲突的修改'+(arguments.length===3?'\n本机 '+show(left,path)+'\n同行 '+show(right,path):''));
 }
 function choose(path,left,right){
   if(!comparison)conflict(path,left,right);
   const key=encode(path),answer=comparison.answers[key];
   if(answer==='local'||answer==='remote'){
     comparison.used.add(key);
     return answer==='local'?left:right;
   }
   const label=path.map((k,i)=>{
     if(typeof k==='number')return '第 '+(k+1)+({days:' 天',plans:' 套方案'}[path[i-1]]||' 项');
     if(k==='plans'||k==='days'||k==='data'||k==='items'&&path[i+1]!==undefined)return '';
     return labels[k]||k;
   }).filter(Boolean).join(' · ');
   comparison.rows.push({key,label:label+(comparison.name?' · '+comparison.name:''),local:show(left,path),remote:show(right,path)});
   return left;
 }
 const index=rows=>new Map(rows.map(r=>[r.id,r]));
 function byId(base,left,right,path){
   const [b,l,r]=[base,left,right].map(index);
   const [bs,ls,rs]=[b,l,r].map(m=>[...m.keys()]);
   let ids;
   if(path.at(-1)==='entries'){
     // Treat identity as authoritative even for edit-vs-delete. Apply the
     // order of the common ancestor, then deterministic concurrent additions.
     for(const m of [l,r])if(!same([...m.keys()].filter(k=>b.has(k)),bs.filter(k=>m.has(k))))conflict(path);
     ids=[...bs,...[...new Set([...ls,...rs])].filter(k=>!b.has(k)).sort()];
   }else{
     if(same(ls,bs))ids=rs;
     else if(same(rs,bs)||same(ls,rs))ids=ls;
     else if([ls,rs].every(a=>a.length===bs.length&&a.every(id=>b.has(id))))
       ids=choose([...path,'order'],left,right)===left?ls:rs;
     else conflict(path);
     for(const [id,item] of b){
       if(!l.has(id)&&r.has(id)&&!same(r.get(id),item)||!r.has(id)&&l.has(id)&&!same(l.get(id),item))
         conflict(path,l.get(id),r.get(id));
     }
   }
   return ids.map((key,i)=>{
     const row=l.get(key)||r.get(key)||b.get(key),old=comparison?.name;
     if(comparison)comparison.name=compact(row.title||row.memo||row.item||row.id);
     try{return merge(b.get(key),l.get(key),r.get(key),[...path,i])}
     finally{if(comparison)comparison.name=old}
   }).filter(x=>x!==undefined);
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
       if(!path.length&&k==='journal'){
         result.journal=TravelActivity.union(l.journal?.events||[],r.journal?.events||[]);
         continue;
       }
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
     if(['plans','days'].includes(key)&&(b.length!==l.length||b.length!==r.length))conflict(path);
     if(['plans','days','checks','names'].includes(key)&&b.length===l.length&&b.length===r.length){
       if(key==='plans'||key==='checks'){
         const titles=new Set(b.map(v=>v.title));
         if([l,r].some(rows=>rows.some((v,i)=>v.title!==b[i].title&&titles.has(v.title))))conflict(path);
       }
       return b.map((v,i)=>merge(v,l[i],r[i],[...path,i]));
     }
   }
   return choose(path,l,r);
 }
 function restoreLocal(t,old){
   if(!old)return true;
   t.id=old.id;t.cover=old.cover;t.archived=old.archived;
   if(old.syncCopy)t.syncCopy=true;
   if(t.kind==='nanao'){
     const synced=t.data.planChosen;
     t.data={...t.data,active:t.data.lockedPlan||old.data?.active||'B',
       ...(synced?{}:pick(old.data||{},['lockedPlan']))};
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
   t.active=t.lockedPlan??(selected<0?Math.min(old.active,t.plans.length-1):selected);
   // A removed/ambiguous selection requires explicit reconciliation and a
   // local copy. Never transfer the lock to the same index by default.
   let complete=t.planChosen||old.lockedPlan===undefined||selected>=0;
   if(!t.planChosen&&old.lockedPlan!==undefined&&selected>=0&&t.plans.length>1)t.lockedPlan=selected;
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
 const plans=t=>t.kind==='nanao'?[t.data.A,t.data.B]:t.plans;
 // When a full reconciliation is blocked, merge each bill independently.
 // The old revision stays pinned. Only rows agreed on by both replicas
 // advance the synthetic common ancestor. An interrupted PUT can be replayed.
 function partial(base,local,remote){
   const source=[base,local,remote],out=source.map(t=>T.parse(encode(t)));
   const [B,L,R]=out.map(plans),agreed=new Set();
   // A copied/reordered plan can share bill IDs with the original. There
   // is no stable plan key in legacy trips, so do not guess its destination.
   if(B.length!==L.length||B.length!==R.length)return;
   const moved=(list,i)=>list[i].title!==B[i].title&&B.some(p=>p.title===list[i].title);
   // Unrelated itinerary conflicts need not leave users on the wrong
   // ledger. With stable slots we can advance an uncontested lock too.
   if(!B.some((_,i)=>moved(L,i)||moved(R,i))){
     const [b,l,r]=source.map(t=>t.planLock);
     const agreedLock=l===r||b===r?l:b===l?r:undefined;
     if(agreedLock!==undefined)for(const t of out)t.planLock=agreedLock;
   }
   for(let i=0;i<B.length;i++){
     if(moved(L,i)||moved(R,i))continue;
     const slots=[B[i],L[i],R[i]],maps=slots.map(p=>index(p.entries));
     const custom=base.kind==='custom';
     const linked=custom?slots.map(p=>new Set(p.days.flatMap(d=>d.items.map(a=>a.id)))):[];
     const ids=[...maps[0].keys(),...[...new Set(maps.flatMap(m=>[...m.keys()]))].filter(id=>!maps[0].has(id)).sort()];
     for(const id of ids){
       const [b,l,r]=maps.map(m=>m.get(id));
       if(same(b,l)&&same(b,r)){agreed.add(i+':'+id);continue}
       let e;
       try{e=merge(b,l,r,['entries'])}catch(error){if(error instanceof Conflict)continue;throw error}
       if(custom&&e&&slots.some((p,j)=>e.day>=p.days.length||e.payer>=out[j].people||e.item&&!linked[j].has(e.item)))continue;
       agreed.add(i+':'+id);
       for(const map of maps)if(e===undefined)map.delete(id);else map.set(id,e);
     }
     slots.forEach((p,j)=>{p.entries=ids.filter(id=>maps[j].has(id)).map(id=>maps[j].get(id))});
   }
   const released=[local,remote].flatMap(t=>(t.journal?.events||[]).filter(e=>e.ref&&agreed.has(e.plan+':'+e.ref)));
   if(released.length)for(const t of out)t.journal=TravelActivity.union(t.journal?.events||[],released);
   const [next,download,upload]=out.map((t,i)=>same(t,source[i])?'':encode(decoded(encode(t))));
   if(download||upload||next)return {download,upload,base:next||encode(base)};
 }
 function plan(id,baseText,remoteText,choicesText='{}'){
   const old=read(id),local=project(old),base=decoded(baseText),remote=decoded(remoteText);
   check(base.kind===local.kind&&remote.kind===base.kind,bad);
   const answers=T.parse(choicesText||'{}');check(object(answers),bad);
   const result={status:'conflict',local:encode(local),merged:'',summary:'',conflicts:[]};
   if(answers.whole==='local'){
     const chosen=T.parse(result.local);
     if(remote.planLock!==undefined&&chosen.planLock===undefined){
       chosen.planLock=remote.planLock;
       if(remote.kind==='custom'&&remote.planLock!=='none'){
         const title=remote.plans[+remote.planLock].title;
         const hits=chosen.plans.map((p,i)=>p.title===title?i:-1).filter(i=>i>=0);
         chosen.planLock=hits.length===1&&chosen.plans.length>1&&remote.plans.filter(p=>p.title===title).length===1?String(hits[0]):'none';
       }
     }
     chosen.journal=TravelActivity.union(local.journal?.events||[],remote.journal?.events||[]);
     TravelActivity.record(chosen,'resolve',0,'整趟采用本机版本，保留双方修改记录');
     return encode({...result,status:'push',merged:encode(decoded(encode(chosen))),summary:'已保留双方修改记录'});
   }
   const ctx={rows:[],answers,used:new Set(),name:'',titles:local.plans?.map(p=>p.title)};
   try{
     comparison=ctx;
     // Plans in v1 have no IDs. A concurrent deletion/reorder must not
     // move a new lock to a different plan which happens to use that index.
     if(base.kind==='custom'){
       for(const [a,b] of [[local,remote],[remote,local]]){
         if(a.planLock===base.planLock||a.planLock===b.planLock||a.planLock==='none'||a.planLock===undefined)continue;
         const i=+a.planLock;
         if(!same(b.plans,base.plans)&&!same(a.plans,b.plans)&&
            (!b.plans[i]||!base.plans[i]||b.plans[i].title!==base.plans[i].title&&
              (b.plans.length!==base.plans.length||b.plans.some(p=>p.title===base.plans[i].title))))conflict(['plans']);
       }
     }
     const candidate=merge(base,local,remote);
     check(Object.keys(answers).length===ctx.used.size,'冲突内容已变化，请重新比较。');
     if(ctx.rows.length){
       result.conflicts=ctx.rows;
       const first=ctx.rows[0];
       result.summary=first.label+' 有相互冲突的修改\n本机 '+first.local+'\n同行 '+first.remote;
     }else{
       if(ctx.used.size)TravelActivity.record(candidate,'resolve',0,'逐项处理了 '+ctx.used.size+' 处冲突');
       const out=decoded(encode(candidate));
       if(!restoreLocal(expand(out),old)&&!ctx.used.size)throw new Conflict('同行人的修改会影响本机照片或锁定方案，请先保留副本');
       result.status=same(local,remote)?'same':same(out,remote)?'pull':same(out,local)?'push':'merge';
       result.summary={same:'双方内容一致',pull:'同行人的更新可接收',push:'本机修改待上传',merge:'双方改动可合并'}[result.status];
       result.merged=encode(out);
     }
   }catch(e){
     result.summary=e instanceof Conflict?e.message:'两边的修改合在一起会导致数据不一致';
   }finally{comparison=null}
   if(result.status==='conflict'){
     try{result.partial=partial(base,local,remote)}catch{/* Never send an unvalidated hybrid snapshot. */}
   }
   return encode(result);
 }
 function store(t){
   if(sea)StoragePort.write('tb_'+t.id,encode(t));
   else put(t);
 }
 function display(t,old){
   const choice=x=>(x?.kind==='nanao'?x.data:x);
   const before=choice(old),after=choice(t);
   const changed=old&&after?.planChosen&&(!before?.planChosen||before.lockedPlan!==after.lockedPlan);
   const notice=changed?(after.lockedPlan===undefined?'已同步 · 解除方案锁定':
     '已同步锁定 · '+T.planView(t).planChoices.find(p=>p.selected).title):'';
   if(sea){
     for(const key of ['A','B']){
       if(model[key].train!==t.data[key].train||!same(model[key].schedule,t.data[key].schedule)){
         historyByPlan[key]={before:[],after:[]};
         if(key===model.active)resetConfirmation();
       }
     }
     if(!t.journal)delete IslandHost.record.journal;
     Object.assign(IslandHost.record,t);
     // Avoid aliasing the stored snapshot. IslandHost uses it for dirty checks.
     if(model.active!==t.data.active)resetConfirmation();
     delete model.lockedPlan;delete model.planChosen;
     Object.assign(model,T.parse(encode(t.data)));
     showPlan();window.syncApp?.();if(notice)showSnack(notice);
   }else{
     if(current?.id===t.id){
       if(current.active!==t.active)BillLookup.scope('');
       current=t;undo=[];redo=[];
       dayIndex=Math.min(dayIndex,t.plans[t.active].days.length-1);
     }
     render();
     if(notice&&(current?.id===t.id||page==='home'||page==='totals'))toast(t.title+' · '+notice);
   }
 }
 function apply(id,expectedLocalText,mergedText,keepCopy=false){
   check(safe(!id&&keepCopy?undefined:id),'请先完成当前编辑，再同步。');
   const join=id==='',old=join?null:read(id);
   check(!join||(!sea||keepCopy===true)&&expectedLocalText==='',bad);
   const wire=decoded(mergedText),changed='本机已变化，请重新同步。';
   if(old){
     check(wire.kind===old.kind,bad);
     check(same(project(old),decoded(expectedLocalText)),changed);
     const persisted=StoragePort.read('tb_'+id);
     check(persisted&&same(normalize(T.parse(persisted)),normalize(old)),changed);
   }
   const next=expand({...wire,id:join?T.unique():id,modified:Date.now()});
   check(restoreLocal(next,old)||keepCopy===true,'本机照片或锁定方案可能受影响，请先保留本机副本。');
   const saved=normalize(next),value=encode(project(saved));
   check(same(wire,T.parse(value)),bad);
   if(keepCopy===true){
     const source=old||saved;
     const title=source.title.slice(0,50).replace(/[\ud800-\udbff]$/,'')+(old?' · 同步前副本':' · 同行人副本');
     if(old)store(normalize({...old,id:T.unique(),title,syncCopy:true,archived:true,modified:Date.now()}));
     else{
       saved.title=title;saved.syncCopy=true;saved.archived=true;
       store(saved);if(!sea)render();
       return encode({id:saved.id,snapshot:encode(project(saved))});
     }
   }
   if(sea){
     window.applyingPlanSync=true;
     try{store(saved);display(saved,old)}
     finally{queueMicrotask(()=>{window.applyingPlanSync=false})}
   }else{store(saved);display(saved,old)}
   return encode({id:saved.id,snapshot:value});
 }
 function review(id,baseText=''){
   const t=project(read(id)),base=baseText?decoded(baseText):null;
   return encode(TravelActivity.review(t,base,!!base&&!same(base,t)));
 }
 function recover(id,key){
   const before=snapshot(id),draft=decoded(before);
   TravelActivity.recover(draft,key);
   return apply(id,before,encode(draft),false);
 }
 window.tripSync=Object.freeze({snapshot,plan,apply,safe,review,recover});
})();
