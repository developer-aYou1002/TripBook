
;(()=>{
 if(!window.Native?.mobile&&!window.TripAI)return;
 const sea=typeof IslandHost!=='undefined', free=()=>!sea&&!['overview','ledger','day','checks'].includes(page);
 const guard=(v,msg='建议不完整，请补充信息后重试。')=>{if(!v)throw Error(msg)};
 const copy=x=>JSON.parse(JSON.stringify(x));
 const int=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max;
 const title=x=>{guard(typeof x==='string'&&x.trim()&&x.length<=60&&!/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(x));return x.trim()};
 const moneyOk=x=>Number.isFinite(x)&&x>=0&&x<=9999999&&Math.abs(x*100-Math.round(x*100))<1e-6;
 const trip=()=>sea?IslandHost.record:current;
 const scope=()=>free()?'general':trip().id+'/'+(sea?model.active:current.active);
 const revision=()=>free()?'general':scope()+'#'+JSON.stringify(sea?model:current);
 let pending,rev;
 const fixed=(p,r)=>!!(r.a.done||r.a.closed||r.a.lock||r.a.category==="rail"||p.entries.some(e=>e.item===r.a.id));
 function info(){
   const t=trip(),p=plan(),a=sea?scenario():analyze(p);
   const groups=sea?a.groups:a.days.map(d=>d.rows);
   const costs=sea?availableItems().map(([id,cat,name])=>({id,cat,name})):null;
   const rows=groups.map((g,i)=>g.map(r=>{
     if(sea)return {id:r.key,name:r.title,time:showPeriod(r.start,r.end),min:r.duration,done:isDone(r.key),locked:islandAdvisor.protectedRow(r),
       editable:i<2&&islandAdvisor.flexible(i).some(b=>b.key===r.key)?islandAdvisor.limits[r.key]:false};
     return {id:r.a.id,name:r.a.title,time:time(r.start)+'–'+time(r.end),min:T.duration(r.a),done:r.a.done,locked:fixed(p,r),cat:r.a.category,
       cost:T.cost(r.a)/100,editable:!fixed(p,r),modes:r.a.options.map(o=>[o.mode,o.duration,o.cost]),chosen:r.a.selected};
   }));
   const entries=sea?state().entries:p.entries;
   const spent={};
   for(const e of entries){
     const cat=sea?(itemFor(e.item)?.[1]||e.item.replace('extra-','')):e.category;
     spent[cat]=(spent[cat]||0)+(sea?e.amount:dollar(e.amount));
   }
   return {type:sea?'南澳':'普通',name:t.title,city:sea?'汕头市':t.destination,start:t.start,people:t.people,plan:sea?model.active:p.title,
     budget:sea?rangeLabel(totalRange()):t.budget,paidByCategory:Object.fromEntries(Object.entries(spent).map(([k,v])=>[k,v/100])),
     forecast:sea?nativeLedger().expected:a.forecast/100,returnInfo:sea?{arrival:showTime(a.forecast.arrival),target:showTime(a.forecast.target),train:state().train,buffer:scheduleState().buffer||90,mode:byCar()?"驾车":"分段"}:{station:p.station,departure:p.departure,buffer:p.buffer},
     warnings:(sea?a.problems:a.issues).map(x=>x.title||x.message),days:rows,billItems:costs};
 }
 function bill(x){
   const t=trip(),name=title(x.title),d=x.day-1,amt=x.amount,n=x.payer??0;
   guard(int(x.day,1,sea?2:plan().days.length)&&moneyOk(amt)&&amt>0&&int(n,0,t.people),'请核对第几天、付款人和金额（最多两位小数）。');
   const cat=x.category,id=x.item||'';
   const cats=sea?categoryNames:category;
   guard(Object.hasOwn(cats,cat));
   const item=sea?availableItems().find(v=>v[0]===id):plan().days[d].items.find(v=>v.id===id);
   guard(!id||item&&(sea?item[1]:item.category)===cat,'未找到对应费用项目，请改为额外支出。');
   const who=n?(sea?splitNames():t.names)[n-1]:'共同支付';
   const entry=sea?{id:Date.now()+'-'+Math.random().toString(36).slice(2),day:d?'01-02':'01-01',item:id||'extra-'+cat,memo:name,amount:Math.round(amt*100),payer:['both','me','other'][n]}:
     {id:unique(),day:d,item:id,title:name,category:cat,amount:amt,payer:n-1,memo:''};
   const old=sea?state().entries:plan().entries;
   const dup=old.some(e=>e.amount===entry.amount&&e.day===entry.day);
   const label='第 '+x.day+' 天  ·  '+cats[cat]+'\n'+name+'   ¥'+amt.toFixed(2)+'\n'+who+'  ·  '+(id?(sea?item[2]:item.title):'额外支出')+(dup?'\n⚠ 当天已有同额记录，请核对是否重复。':'');
   return [label,()=>{if(sea){const next=copy(state());next.entries.push(entry);saveIsland(next)}else mutate(p=>p.entries.push(entry))}];
 }
 function saveIsland(next){
   guard(!lockedSave,'本机保存不可用');
   localStorage.setItem(localPlan,JSON.stringify({...model,[model.active]:next}));
   model[model.active]=next;drawLedger();persist();refreshPlanner();
 }
 function validTime(t){return typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t)}
 function rearrange(ids,order,canMove){
   if(order==null)return [...ids];
   guard(Array.isArray(order)&&order.length===ids.length&&new Set(order).size===ids.length&&order.every(k=>ids.includes(k)),'新顺序必须完整保留当天的每一段。');
   ids.forEach((id,i)=>{
     const j=order.indexOf(id);
     if(i!==j)guard(ids.slice(Math.min(i,j),Math.max(i,j)+1).every(canMove),'不能跨过锁定、已完成或受保护的行程。');
   });
   return [...order];
 }
 function islandEdit(x){
   guard(int(x.day,1,2)&&Array.isArray(x.changes)&&x.changes.length<=30);
   const d=x.day-1,before=scenario(),original=before.groups[d],group=plan().days[d],adv=islandAdvisor;
   const flexible=new Set(adv.flexible(d).map(r=>r.key)),ids=original.map(r=>r.key);
   const pivot=x.resume?ids.indexOf(x.resume.id):0;
   guard(pivot>=0&&(!x.resume||validTime(x.resume.at)),'请确认当前时间及下一段安排。');
   const enabled=id=>ids.indexOf(id)>=pivot&&flexible.has(id);
   const order=rearrange(ids,x.order,enabled);
   const oldBuffer=scheduleState().buffer||90;
   const result=adv.inspect(model.active,()=>{
     const prefs=scheduleState(),used=new Set();
     if(x.order)prefs.order[group]=order;
     if(x.buffer!=null){
       guard([60,75,90,105,120,150].includes(x.buffer)&&x.buffer>=oldBuffer,'不可缩短现有返程预留。');
       prefs.buffer=x.buffer;
     }
     if(x.resume){
       const r=original[pivot];
       guard(!original.slice(pivot).some(z=>isDone(z.key))&&order[pivot]===r.key&&!adv.protectedRow(r)&&!r.terminal&&!r.override&&minutesOf(x.resume.at)>=r.start,'续排时间不能早于原安排，也不能覆盖锁定或已完成的时段。');
       prefs.edits[r.key]={...editFor(r.key),mode:'earliest',start:x.resume.at};
     }
     for(const v of x.changes){
       guard(enabled(v.id)&&!used.has(v.id)&&Object.keys(v).every(k=>['id','minutes'].includes(k)),'这段行程不可由助手更改。');
       used.add(v.id);
       const [lo,hi]=adv.limits[v.id];guard(int(v.minutes,lo,hi),'停留时长须在 '+lo+'–'+hi+' 分钟之间。');
       prefs.edits[v.id]={...editFor(v.id),duration:v.minutes};
     }
     const after=scenario(),f=after.forecast;
     const matched=[];
     if(d===1&&f.leave>before.forecast.leave&&x._missing)guard(false,'有路线未查到，不能推迟离岛时间。');
     for(const leg of x._legs||[]){
       const mode=byCar()?'driving':({bus:'transit',taxi:'driving',bike:'electrobike'})[transit.mode('return-2')];
       if(d!==1||leg.mode!==mode||!leg.to.includes('汕头站')||!leg.from.includes(byCar()?'青澳':'后宅'))continue;
       const step=f.rows.find(r=>r.key===(byCar()?'ride-0':'return-2'));
       if(step){
         guard(leg.minutes<=step.duration,'高德返程用时超出已排时间，请先加长返程段后重排。');
         matched.push('高德返程参考 '+leg.minutes+' 分 · 计划 '+step.duration+' 分');
       }
     }
     guard(!after.problems.length&&f.arrival<=f.target&&!f.incomplete&&!f.capLate,after.problems.map(p=>p.title).join('\n')||'请保留完整的返程路线和到站余量。');
     guard(after.groups[0].at(-1)?.end<=1440,'首日安排不能跨日。');
     const lines=[];
     before.groups.forEach((g,index)=>g.forEach((r,i)=>{
       const n=after.groups[index].find(b=>b.key===r.key);
       guard(n);
       if(n.start===r.start&&n.end===r.end&&after.groups[index][i].key===r.key)return;
       guard(!adv.protectedRow(r)&&!(index===d&&i<pivot),'会移动已完成、锁定或已付款行程：'+r.title);
       lines.push(r.title+'\n'+showPeriod(r.start,r.end)+' → '+showPeriod(n.start,n.end));
     }));
     if(oldBuffer!==(prefs.buffer||90))lines.push('到站预留 '+oldBuffer+' → '+prefs.buffer+' 分');
     guard(lines.length,'没有需要调整的时间。');
     if(matched.length)lines.push(...new Set(matched));
     if(x.order)lines.unshift('新顺序 · '+after.groups[d].map(v=>v.title).join(' → '));
     const summary='第 '+x.day+' 天 · 预计支出不变\n离岛 '+showTime(before.forecast.leave)+' → '+showTime(f.leave)+'\n到站 '+showTime(before.forecast.arrival)+' → '+showTime(f.arrival)+' · 发车 '+state().train+'\n预留 '+f.margin+' 分钟（目标 '+showTime(f.target)+' 前）';
     return {text:summary+'\n\n'+lines.join('\n'),schedule:copy(prefs)};
   });
   return [result.text,()=>saveIsland({...state(),schedule:result.schedule})];
 }
 function added(x){
   guard(int(x.minutes,1,720)&&moneyOk(x.cost??0)&&Object.hasOwn(category,x.category));
   return {id:unique(),title:title(x.title),place:x.place?title(x.place):"",duration:x.minutes,category:x.category,estimate:x.cost||0};
 }
 function edit(x){
   const d=x.day-1,p=plan(),q=copy(p);
   guard(int(x.day,1,p.days.length)&&Array.isArray(x.changes)&&int(x.changes.length,0,30));
   const list=q.days[d].items,seen=new Set(),before=analyze(p);
   const prev=before.days[d].rows,ids=prev.map(r=>r.a.id),pivot=x.resume?ids.indexOf(x.resume.id):0;
   guard(pivot>=0&&(!x.resume||validTime(x.resume.at)),'请指定续排时间和起点。');
   const homebound=!!p.departure&&d===p.days.length-1;
   const history=prev.reduce((n,r,i)=>r.a.done?i:n,-1);
   if(x.resume)guard(pivot>history,'续排起点应在已完成安排之后。');
   const tail=ids.at(-1);
   const order=rearrange(ids,x.order,id=>ids.indexOf(id)>history&&ids.indexOf(id)>=pivot&&!fixed(p,prev[ids.indexOf(id)])&&!(homebound&&id===tail));
   if(x.order){const byId=new Map(list.map(a=>[a.id,a]));list.splice(0,list.length,...order.map(id=>byId.get(id)))}
   if(x.buffer!=null){guard(!!p.departure&&int(x.buffer,p.buffer,360),'返程保护不能缩短到站预留。');q.buffer=x.buffer}
   if(x.resume){
     const lag=T.minutes(x.resume.at)-prev[pivot].start;
     guard(lag>=0&&!fixed(p,prev[pivot])&&order[pivot]===x.resume.id,'请从未锁定、未完成的首段开始顺延。');
     if(lag)list.splice(pivot,0,added({title:'现场延误 · 恢复行程前',minutes:lag,category:'other'}));
   }
   for(const v of x.changes){
     guard(!x.resume||ids.indexOf(v.id)>=pivot,'不能更改续排前的行程。');
     const i=list.findIndex(a=>a.id===v.id),a=list[i];
     if(v.add){guard((i>=0||v.id==='first')&&i>=history,'不能向已经过的时段插入安排。');list.splice(i+1,0,added(v.add));continue}
     guard(a&&ids.indexOf(a.id)>history&&!seen.has(a.id)&&!fixed(p,{a}),'无法更改锁定、已完成或已记账的安排。');seen.add(a.id);
     if(homebound&&a.id===tail)guard(!v.remove&&!v.title&&(v.minutes===undefined||v.minutes>=T.duration(a))&&v.mode===undefined,'不能删除或缩短最后的返程段。');
     if(x.resume)guard(!(x.resume.id===a.id&&v.remove));
     if(v.remove===true){guard(!a.photo&&!a.note&&!a.place&&!a.options.length,'含照片、备注、地点或交通选项，请手动删除。');list.splice(i,1);continue}
     if(v.title!==undefined)a.title=title(v.title);
     if(v.minutes!==undefined){guard(!a.options.length&&int(v.minutes,1,720),'交通段请从已有方式中选择。');a.duration=v.minutes}
     if(v.mode!==undefined){guard(int(v.mode,0,a.options.length-1));a.selected=v.mode}
   }
   if(homebound)guard(list.at(-1)?.id===tail,'不能在返程之后添加安排。');
   const t={...current,plans:current.plans.map((v,i)=>i===current.active?q:v)};
   const candidate=normalize(t).plans[current.active],after=analyze(candidate);
   guard(!after.issues.length,after.issues.map(v=>v.message).join('\n'));
   if(homebound&&x._missing)guard(after.days[d].end<=before.days[d].end,'有路线未查到，请勿推迟到站时间。');
   guard(after.days[d].end<=1440||after.days[d].end<=before.days[d].end,'调整后跨日，请缩短行程。');
   const desc=r=>time(r.start)+'–'+time(r.end)+' '+r.a.title+(r.a.place?'（'+r.a.place+'）':'')+' '+(r.a.options[r.a.selected]?.mode||'')+' '+fmt(T.cost(r.a));
   const lines=[];
   for(const r of before.days[d].rows){
     const n=after.days[d].rows.find(b=>b.a.id===r.a.id);
     if(!n||desc(r)!==desc(n)){
       guard(!fixed(p,r)&&ids.indexOf(r.a.id)>=pivot,'会移动已锁定、已记账或已完成的安排。');
       lines.push(n?desc(r)+'\n→ '+desc(n):'删除 '+desc(r));
     }
   }
   for(const r of after.days[d].rows)if(!p.days[d].items.some(a=>a.id===r.a.id))lines.push('新增 '+desc(r));
   if(q.buffer!==p.buffer)lines.push('到站预留 '+p.buffer+' → '+q.buffer+' 分钟');
   guard(lines.length,'行程没有变化。');
   if(x.order)lines.unshift('新顺序 · '+candidate.days[d].items.map(a=>a.title).join(' → '));
   if(p.departure)lines.unshift('到站 '+time(before.days.at(-1).end)+' → '+time(after.days.at(-1).end)+' · 发车 '+p.departure+'\n预留 '+(after.spare+q.buffer)+' 分钟（目标 '+time(after.target)+' 前）');
   return ['第 '+x.day+' 天  ·  预计 '+fmt(before.forecast)+' → '+fmt(after.forecast)+'\n'+lines.join('\n'),()=>mutate(plan=>{plan.days[d]=candidate.days[d];plan.buffer=candidate.buffer})];
 }
 function create(x){
   guard(free()&&Array.isArray(x.days)&&int(x.days.length,1,30)&&int(x.people,1,20));
   const p=T.emptyPlan(1);
   p.days=x.days.map(d=>{guard(d.items?.length);return {start:d.start,items:d.items.map(added)}});
   if(x.departure){guard(validTime(x.departure)&&int(x.buffer??90,60,360));p.departure=x.departure;p.buffer=x.buffer??90;p.station=x.station?title(x.station):''}
   if(p.departure)guard(p.days.at(-1)?.items.at(-1)?.category==='bus','请把到站交通作为末段，保留返程时间。');
   const t=normalize({destination:x.destination?title(x.destination):'',id:unique(),title:title(x.title),start:x.start,people:x.people,budget:x.budget||0,plans:[p]});
   const a=analyze(t.plans[0]);guard(!a.issues.length,a.issues.map(v=>v.message).join('；'));
   const lines=a.days.map((g,i)=>'第 '+(i+1)+' 天\n'+g.rows.map(r=>time(r.start)+'–'+time(r.end)+' '+r.a.title+(r.a.place?'（'+r.a.place+'）':'')+' · '+category[r.a.category]+' '+fmt(T.cost(r.a))).join('\n'));
   return [t.title+' · '+t.start+' · '+t.people+'人'+(p.departure?'\n发车 '+p.departure+' · '+p.station+' · 预留 '+p.buffer+' 分':'')+'\n预算 ¥'+t.budget+' · 预计 '+fmt(a.forecast)+'\n'+lines.join('\n'),()=>{put(t);goTrip(t.id)}];
 }
 window.chatPort=(op,x)=>{
  try{
   if(op==='read'){
     pending=null;const context=free()?null:info();rev=revision();
     return {scope:scope(),label:free()?'自由对话':trip().title+' · '+(sea?'方案 '+model.active:plan().title),model:DS.model(),context};
   }
   guard(rev===revision(),'当前行程已变化，请重新提问。');
   if(op==='preview'){
     pending=null;guard(x&&typeof x==='object');
     guard(int(x._reserve??0,0,360));
     const references=[];
     const useLeg=(m,no)=>{
       const leg=x._legs?.[no-1];
       guard(leg&&int(no,1,x._legs.length)&&int(leg.minutes,1,720),'未查到指定的高德路线。');
       m.minutes=Math.max(leg.minutes,m.minutes??0);
       references.push(leg.from&&leg.to?leg.from+' → '+leg.to+' · 高德 '+leg.minutes+' 分 · 已排 '+m.minutes+' 分':'高德 '+leg.minutes+' 分');
     };
     if(x.type==='create'){
       if(x.departure)x.buffer=Math.max(x._reserve||0,x.buffer??90);
       for(const day of x.days||[])for(const v of day.items||[])if(v.route!=null){
         guard(v.category==='bus','路线时间只能用于交通段。');useLeg(v,v.route);
       }
     }
     if(x.type==='edit'){
       guard(!free());
       const baseline=sea?scheduleState().buffer||90:plan().buffer;
       if((sea||plan().departure)&&x._reserve>baseline)x.buffer=Math.max(x.buffer||0,x._reserve);
       x.changes??=[];
       guard(Array.isArray(x.changes));
       for(const v of x.changes){
         if(v.route!=null){
           guard(!sea,'南澳交通由返程编排和分段交通管理。');
           const m=v.add||v;
           guard(v.add?v.add.category==='bus':plan().days[x.day-1]?.items.some(a=>a.id===v.id&&a.category==='bus'),'路线时间只能应用于交通段。');
           useLeg(m,v.route);delete v.route;
         }
       }
     }
     const [detail,save]=x.type==='create'?create(x):!free()&&x.type==='bill'?bill(x):!free()&&x.type==='edit'?(sea?islandEdit:edit)(x):[];
     guard(save);
     const readback=x.type==='edit'?info().days[x.day-1]:[];
     const options=x.type==='edit'?x.changes.map(v=>{const row=readback?.find(r=>r.id===v.id);return v.add?'新增 '+v.add.title:(row?.name||v.id)+' · '+(v.remove?'删除':v.minutes!=null?v.minutes+' 分':v.title||'切换方式')}):[];
     const warning=x.type==='edit'||x.type==='create'?'\n\n交通耗时仅供参考，节假日请额外留出排队、换乘和拥堵时间。':'';
     pending=save;return {options,detail:detail+(references.length?'\n\n'+references.join('\n'):'')+warning,title:{create:'新建旅行',edit:'调整日程',bill:'新增支出'}[x.type]};
   }
   guard(op==='apply'&&pending,'建议已失效');const save=pending;pending=null;save();window.syncApp?.();return {ok:true};
  }catch(e){return {error:e.message||'无法处理这条建议'}}
 };
})();

