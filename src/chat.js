
;(()=>{
 if(!window.Native?.mobile)return;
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
 const fixed=(p,r)=>!!(r.a.done||r.a.closed||r.a.lock||p.entries.some(e=>e.item===r.a.id));
 function info(){
   const t=trip(),p=plan(),a=sea?scenario():analyze(p);
   const groups=sea?a.groups:a.days.map(d=>d.rows);
   const costs=sea?availableItems().map(([id,cat,name])=>({id,cat,name})):null;
   const rows=groups.map((g,i)=>g.map(r=>{
     if(sea)return {id:r.key,name:r.title,time:showPeriod(r.start,r.end),min:r.duration,
       editable:i<2&&islandAdvisor.flexible(i).some(b=>b.key===r.key)?islandAdvisor.limits[r.key]:false};
     return {id:r.a.id,name:r.a.title,time:time(r.start)+'–'+time(r.end),min:T.duration(r.a),cat:r.a.category,
       cost:T.cost(r.a)/100,editable:!fixed(p,r),modes:r.a.options.map(o=>[o.mode,o.duration,o.cost]),chosen:r.a.selected};
   }));
   const entries=sea?state().entries:p.entries;
   const spent={};
   for(const e of entries){
     const cat=sea?(itemFor(e.item)?.[1]||e.item.replace('extra-','')):e.category;
     spent[cat]=(spent[cat]||0)+(sea?e.amount:dollar(e.amount));
   }
   return {type:sea?'南澳':'普通',name:t.title,start:t.start,people:t.people,plan:sea?model.active:p.title,
     budget:sea?rangeLabel(totalRange()):t.budget,paidByCategory:Object.fromEntries(Object.entries(spent).map(([k,v])=>[k,v/100])),
     forecast:sea?nativeLedger().expected:a.forecast/100,returnInfo:sea?{arrival:showTime(a.forecast.arrival),target:showTime(a.forecast.target),train:state().train}:{departure:p.departure,buffer:p.buffer},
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
 function islandEdit(x){
   guard(int(x.day,1,2)&&Array.isArray(x.changes)&&x.changes.length);
   const d=x.day-1,rows=islandAdvisor.flexible(d);
   const changes=x.changes.map(v=>({id:1+rows.findIndex(r=>r.key===v.id),minutes:v.minutes}));
   const result=islandAdvisor.proposal(JSON.stringify({changes}),rows,false,d);
   guard(!result.warnings.length,result.warnings.join('\n'));
   const lines=result.changes.map(r=>{const b=result.before.groups[d].find(v=>v.key===r.key);return r.title+'\n'+showPeriod(b.start,b.end)+' → '+showPeriod(r.start,r.end)});
   return ['第 '+x.day+' 天\n'+lines.join('\n'),()=>saveIsland({...state(),schedule:result.schedule})];
 }
 function added(x){
   guard(int(x.minutes,1,720)&&moneyOk(x.cost??0)&&Object.hasOwn(category,x.category));
   return {id:unique(),title:title(x.title),duration:x.minutes,category:x.category,estimate:x.cost||0};
 }
 function edit(x){
   const d=x.day-1,p=plan(),q=copy(p);
   guard(int(x.day,1,p.days.length)&&Array.isArray(x.changes)&&int(x.changes.length,1,20));
   const list=q.days[d].items,seen=new Set(),before=analyze(p);
   for(const v of x.changes){
     const i=list.findIndex(a=>a.id===v.id),a=list[i];
     if(v.add){guard(i>=0||v.id==='first');list.splice(i+1,0,added(v.add));continue}
     guard(a&&!seen.has(a.id)&&!fixed(p,{a}),'无法更改锁定、已完成或已记账的安排。');seen.add(a.id);
     if(v.remove===true){guard(!a.photo&&!a.note&&!a.place&&!a.options.length,'含照片、备注、地点或交通选项，请手动删除。');list.splice(i,1);continue}
     if(v.title!==undefined)a.title=title(v.title);
     if(v.minutes!==undefined){guard(!a.options.length&&int(v.minutes,1,720),'交通段请从已有方式中选择。');a.duration=v.minutes}
     if(v.mode!==undefined){guard(int(v.mode,0,a.options.length-1));a.selected=v.mode}
   }
   const t={...current,plans:current.plans.map((v,i)=>i===current.active?q:v)};
   const candidate=normalize(t).plans[current.active],after=analyze(candidate);
   guard(!after.issues.length,after.issues.map(v=>v.message).join('\n'));
   const desc=r=>time(r.start)+'–'+time(r.end)+' '+r.a.title+' '+(r.a.options[r.a.selected]?.mode||'')+' '+fmt(T.cost(r.a));
   const lines=[];
   for(const r of before.days[d].rows){
     const n=after.days[d].rows.find(b=>b.a.id===r.a.id);
     if(!n||desc(r)!==desc(n)){
       guard(!fixed(p,r),'会移动已锁定、已记账或已完成的安排。');
       lines.push(n?desc(r)+'\n→ '+desc(n):'删除 '+desc(r));
     }
   }
   for(const r of after.days[d].rows)if(!p.days[d].items.some(a=>a.id===r.a.id))lines.push('新增 '+desc(r));
   guard(lines.length,'行程没有变化。');
   return ['第 '+x.day+' 天  ·  预计 '+fmt(before.forecast)+' → '+fmt(after.forecast)+'\n'+lines.join('\n'),()=>mutate(plan=>{plan.days[d]=candidate.days[d]})];
 }
 function create(x){
   guard(free()&&Array.isArray(x.days)&&int(x.days.length,1,30)&&int(x.people,1,20));
   const p=T.emptyPlan(1);
   p.days=x.days.map(d=>{guard(d.items?.length);return {start:d.start,items:d.items.map(added)}});
   const t=normalize({id:unique(),title:title(x.title),start:x.start,people:x.people,budget:x.budget||0,plans:[p]});
   const a=analyze(t.plans[0]);guard(!a.issues.length,'行程跨日重叠，请缩短用时。');
   const lines=a.days.map((g,i)=>'第 '+(i+1)+' 天\n'+g.rows.map(r=>time(r.start)+'–'+time(r.end)+' '+r.a.title+' · '+category[r.a.category]+' '+fmt(T.cost(r.a))).join('\n'));
   return [t.title+' · '+t.start+' · '+t.people+'人\n预算 ¥'+t.budget+' · 预计 '+fmt(a.forecast)+'\n'+lines.join('\n'),()=>{put(t);goTrip(t.id)}];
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
     const [detail,save]=x.type==='create'?create(x):!free()&&x.type==='bill'?bill(x):!free()&&x.type==='edit'?(sea?islandEdit:edit)(x):[];
     guard(save);pending=save;return {detail,title:{create:'新建旅行',edit:'调整日程',bill:'新增支出'}[x.type]};
   }
   guard(op==='apply'&&pending,'建议已失效');const save=pending;pending=null;save();window.syncApp?.();return {ok:true};
  }catch(e){return {error:e.message||'无法处理这条建议'}}
 };
})();

