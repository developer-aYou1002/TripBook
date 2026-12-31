// Offline, bounded activity embedded in the trip. Event identity survives
// retries. Labels are descriptive only, never used to grant access.
const TravelActivity=(()=>{
 const {check,unique,fmt,dollar}=T;
 const clip=(s,n)=>String(s).replace(/[\s\u202a-\u202e\u2066-\u2069]+/g,' ').trim().slice(0,n).replace(/[\ud800-\udbff]$/,'');
 const copy=x=>T.parse(JSON.stringify(x));
 const slots=t=>t.kind==='nanao'?[t.data?.A||{},t.data?.B||{}]:t.plans;
 const events=t=>t?.journal?.events||[];
 const index=p=>new Map((p?.entries||[]).map(e=>[e.id,e]));
 const planName=(t,i)=>t.kind==='nanao'?'南澳 '+(i?'B':'A'):slots(t)[i]?.title||'方案 '+(i+1);
 const amount=(t,e)=>t.kind==='nanao'?e.amount:dollar(e.amount);
 const name=e=>e.title||e.memo||({'extra-food':'餐饮','extra-room':'住宿','extra-other':'额外支出','extra-rail':'大交通','extra-bus':'当地交通'}[e.item])||e.item;
 const billTitle=(t,e)=>clip(name(e),48)+' '+fmt(amount(t,e));
 const day=e=>typeof e.day==='number'?'第 '+(e.day+1)+' 天':e.day==='pre'?'出发前':e.day;
 const payer=(t,p,e)=>typeof e.payer==='number'?t.names[e.payer]||'共同支付':
   e.payer==='me'?p.names?.[0]||'我':e.payer==='other'?p.names?.[1]||'同行人':'共同支付';
 const compare=(a,b)=>b.at-a.at||(a.id>b.id?1:a.id<b.id?-1:0);
 function union(...parts){
   const rows=new Map();
   for(const arr of parts)for(const e of arr)rows.set(e.id,e);
   return {version:1,events:[...rows.values()].sort(compare).slice(0,120)};
 }
 function author(){
   let who;
   try{who=window.TripSync?.author?.()||window.Native?.author?.()}catch{}
   return clip(who||'',48)||(window.Native?'安卓用户':'网页用户');
 }
 function record(t,type,plan,text,bill,ref){
   const e={id:unique(),at:Date.now(),who:author(),type,plan,text:clip(text,240)};
   if(ref)e.ref=ref;
   if(bill){e.bill=copy(bill);e.slot=planName(t,plan)}
   t.journal=union(events(t),[e]);
 }
 const info={title:'名称',start:'出发时间',budget:'预算',origin:'出发地',destination:'目的地',names:'同行人',people:'人数',days:'日程',checks:'清单',station:'车站',departure:'返程',buffer:'预留',steps:'打卡',closed:'结清',train:'车次',schedule:'编排',estimates:'估价'};
 const eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
 const plain=x=>typeof x==='string'||typeof x==='number';
 function changes(before,after){
   const updates=[];
   for(const [key,label] of Object.entries(info)){
     if(eq(before?.[key],after?.[key]))continue;
     const x=before?.[key],y=after?.[key];
     if(key==='days'&&Array.isArray(x)&&Array.isArray(y)){
       const d=x.findIndex((v,i)=>!eq(v,y[i]));
       if(d>=0&&y[d]){
         const a=x[d],b=y[d],i=b.items.findIndex((v,j)=>!eq(v,a.items[j]));
         const step=b.items[i]?.title||a.items.find(v=>!b.items.some(w=>w.id===v.id))?.title;
         updates.push('第 '+(d+1)+' 天'+(a.start!==b.start?' '+a.start+' → '+b.start:step?' · '+step:'行程'));
         continue;
       }
     }
     updates.push(label+(plain(x)&&plain(y)?' '+x+' → '+y:''));
   }
   return updates.join('、');
 }
 function track(old,t){
   if(!old||old.kind!==t.kind)return;
   // Undo and redo restore business content, never an earlier history.
   if(old.journal)t.journal=old.journal;
   const prev=slots(old),next=slots(t);
   const a=old.kind==='nanao'?old.data:old,b=t.kind==='nanao'?t.data:t;
   if(b?.planChosen&&(!a?.planChosen||a?.lockedPlan!==b.lockedPlan)){
     const selected=b.lockedPlan??a?.lockedPlan;
     const slot=t.kind==='nanao'?Number(selected==='B'):selected??0;
     record(t,'change',slot,(b.lockedPlan===undefined?'解除方案锁定':'锁定出行方案 · '+planName(t,slot)));
   }
   const title=changes(old,t);
   if(title)record(t,'change',0,'修改旅行 · '+title);
   if(prev.length!==next.length){record(t,'change',0,'方案数量 '+prev.length+' → '+next.length);return}
   next.forEach((p,i)=>{
     const a=prev[i],b=index(a),c=index(p),prefix=planName(t,i)+' · ';
     const summary=changes(a,p);
     if(summary)record(t,'change',i,prefix+'修改'+summary);
     for(const [id,entry] of c){
       const was=b.get(id);
       if(eq(was,entry))continue;
       let detail='';
       if(was){
         const fields={amount:'金额',day:'日期',payer:'付款人',memo:'备注',item:'关联行程',category:'分类',title:'名称'};
         detail=' · '+Object.keys(fields).filter(k=>was[k]!==entry[k]).map(k=>k==='amount'?'原为 '+fmt(amount(t,was)):fields[k]).join('、');
       }
       record(t,was?'edit':'add',i,prefix+(was?'修改':'新增')+'账目 '+billTitle(t,entry)+detail,null,id);
     }
     for(const [id,entry] of b)if(!c.has(id))record(t,'delete',i,prefix+'删除账目 '+billTitle(old,entry),entry,id);
   });
 }
 function trash(t){
   const seen=new Set(),out=[],bills=slots(t).map(index);
   const titles=slots(t).map((_,i)=>planName(t,i));
   const resized=events(t).filter(e=>e.type==='change'&&e.text.startsWith('方案数量 '));
   for(const e of events(t)){
     if(e.type!=='delete')continue;
     // Legacy plans have no immutable ID. Match a moved slot by unique
     // title; a removed plan must not donate expenses to its successor.
     const matches=titles.flatMap((name,i)=>name===e.slot?[i]:[]);
     if(matches.length!==1&&resized.some(change=>change.at>=e.at))continue;
     const plan=matches.length===1?matches[0]:e.plan;
     const k=plan+':'+e.bill.id;
     if(seen.has(k))continue;
     seen.add(k);
     if(!bills[plan]||bills[plan].has(e.bill.id))continue;
     out.push({...e,plan});
   }
   return out;
 }
 function review(t,base,dirty){
   const duplicates=[],history=events(t).map(({at,who,text})=>({at,who,text}));
   const former=base?slots(base):[];
   let pending=0;
   slots(t).forEach((p,i)=>{
     const b=index(former[i]),rows=index(p),groups=new Map();
     if(base)for(const k of new Set([...b.keys(),...rows.keys()]))if(!eq(b.get(k),rows.get(k)))pending++;
     for(const e of rows.values()){
       // Multiple payments with identical values can be valid. Report
       // matches within the same day/plan, never discard or auto-deduct.
       const key=JSON.stringify([e.day,amount(t,e),e.category||e.item]);
       if(!groups.has(key))groups.set(key,[]);
       groups.get(key).push(e);
     }
     for(const items of groups.values())if(items.length>1){
       const head=items[0];
       duplicates.push({title:planName(t,i)+' · '+day(head)+' · '+fmt(amount(t,head))+' × '+items.length,
         detail:items.slice(0,4).map(e=>clip(name(e),30)+'（'+payer(t,p,e)+'）').join('、')+(items.length>4?' 等':'')});
     }
   });
   if(base)for(const p of former.slice(slots(t).length))pending+=p.entries?.length||0;
   return {pending,dirty,duplicates,history,trash:trash(t).map(e=>({
     key:e.id,title:planName(t,e.plan)+' · '+billTitle(t,e.bill),
     detail:day(e.bill)+' · '+payer(t,slots(t)[e.plan],e.bill)+' · '+e.who+' 删除'+(e.bill.memo?' · '+clip(e.bill.memo,60):'')
   }))};
 }
 function recover(t,key){
   const event=trash(t).find(v=>v.id===key);
   check(event,'这笔账已恢复或已过期，请刷新。');
   const i=event.plan,p=slots(t)[i],e=copy(event.bill);
   if(t.kind==='custom'){
     check(e.day<p.days.length&&e.payer<t.people,'原消费日期或付款人已移除，请先恢复对应天数或人数。');
     if(e.item&&!p.days.some(d=>d.items.some(a=>a.id===e.item)))e.item='';
   }
   p.entries.push(e);
   record(t,'restore',i,planName(t,i)+' · 恢复账目 '+billTitle(t,e),null,e.id);
 }
 return {track,record,union,review,recover};
})();
