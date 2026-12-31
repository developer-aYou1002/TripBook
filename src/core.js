// 统一数据边界。导入、建旅行、离线回读共用校验。金额在文件中为人民币元，运算使用分。
const T=(()=>{
 const category={rail:'大交通',room:'住宿',food:'餐饮',bus:'当地交通',spot:'游玩',other:'其他'};
 const dollar=n=>Math.round((n+Number.EPSILON)*100);
 const fmt=n=>'¥'+Number(n/100).toLocaleString('zh-CN',{maximumFractionDigits:2});
 const unique=()=>Array.from(crypto.getRandomValues(new Uint8Array(10)),i=>i.toString(16).padStart(2,'0')).join('');
 const iso=d=>d.toISOString().slice(0,10);
 const plus=(date,i)=>iso(new Date(Date.parse(date+'T00:00:00Z')+86400000*i));
 const dayName=(date,i)=>plus(date,i).slice(5).replace('-','.');
 // Match calendar dates in the phone's time zone, including midnight and DST.
 function todayIndex(t,now=new Date()){
   const today=iso(new Date(now.getTime()-now.getTimezoneOffset()*60000));
   return Math.max(0,t.plans[t.active].days.findIndex((_,i)=>plus(t.start,i)===today));
 }
 const minutes=s=>+s.slice(0,2)*60 + +s.slice(-2);
 const time=n=>(n<0?'前日 ':n>=1440?(n<2880?'次日 ':'+'+Math.floor(n/1440)+'日 '):'')+[Math.floor(((n%1440)+1440)%1440/60),((n%60)+60)%60].map(a=>('0'+a).slice(-2)).join(':');
 function check(ok,why='文件格式不正确'){if(!ok)throw new Error(why)}
 const parse=s=>JSON.parse(s,(k,v)=>{check(!['__proto__','prototype','constructor'].includes(k),'文件有不受支持的字段');return v});
 const str=(v,l=60,required=false)=>{v??='';check(typeof v==='string'&&v.length<=l&&(!required||v.trim()),'请检查必填文字和长度（最多 '+l+' 字）');return v.trim()};
 const num=(v,lo=0,hi=9999999,integer=true)=>{check(typeof v==='number'&&Number.isFinite(v)&&lo<=v&&v<=hi&&(!integer||Number.isInteger(v)),'数字超出范围 '+lo+'–'+hi);return v};
 const money=v=>dollar(num(v??0,0,9999999,false))/100;
 const hm=v=>{v??='';check(typeof v==='string'&&(!v||/^([01]\d|2[0-3]):[0-5]\d$/.test(v)),'时间请使用 24 小时制');return v};
 const list=(v,hi,lo=0)=>{check(Array.isArray(v)&&v.length<=hi&&v.length>=lo,'列表应有 '+lo+' 至 '+hi+' 条');return v};
 const kind=v=>{check(!v||Object.hasOwn(category,v),'不支持的费用类别');return v||'other'};
 const photo=v=>{if(!v)return '';check(typeof v==='string'&&v.length<=14500000&&/^data:image\/(jpeg|png|webp);base64,[0-9a-zA-Z+/]+={0,2}$/.test(v),'请使用内嵌照片或包含照片的 ZIP');return v};
 const id=v=>{if(!v)return unique();check(typeof v==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(v),'无效的记录编号');return v};
 const checkIds=xs=>check(new Set(xs.map(x=>x.id)).size===xs.length,'同一方案内存在重复编号');
 function journal(j,island){
  check(j&&j.version===1,'修改记录版本不受支持');
  const events=list(j.events,120).map(e=>{
   check(typeof e.id==='string'&&/^[a-f0-9]{20}$/.test(e.id)&&['add','edit','delete','restore','change','resolve'].includes(e.type),'修改记录无效');
   const row={id:e.id,at:num(e.at,1,Number.MAX_SAFE_INTEGER),who:str(e.who,48,true),type:e.type,plan:num(e.plan,0,island?1:7),text:str(e.text,240,true)};
   if(e.ref!==undefined){check(typeof e.ref==='string'&&e.ref.length<=80);row.ref=e.ref}
   if(e.type==='delete'){
    const b=e.bill;
    check(b&&typeof b.id==='string'&&b.id.length>0&&b.id.length<=80&&typeof b.item==='string'&&b.item.length<=80,'回收站记录无效');
    if(island){
     check(['pre','01-01','01-02'].includes(b.day)&&[undefined,'me','other','both'].includes(b.payer)&&typeof b.memo==='string'&&b.memo.length<=80);
     row.bill={id:b.id,item:b.item,amount:num(b.amount,1,999999900),...(b.payer?{payer:b.payer}:{}),day:b.day,memo:b.memo};
    }else row.bill={id:id(b.id),item:b.item?id(b.item):'',title:str(b.title,60,true),category:kind(b.category),amount:money(num(b.amount,0.01,9999999,false)),day:num(b.day,0,59),payer:num(b.payer,-1,19),memo:str(b.memo,500)};
    row.slot=str(e.slot,60,true);
   }
   return row;
  });
  checkIds(events);
  return {version:1,events};
 }
 function normalize(x){
  check(x&&typeof x==='object','旅行内容为空');
  const t={id:id(x.id),title:str(x.title,60,true),kind:x.kind??'custom',origin:str(x.origin),destination:str(x.destination),
    start:str(x.start,10,true),people:num(x.people??2,1,20),budget:money(x.budget),currency:'CNY',cover:photo(x.cover),
    archived:x.archived===true,modified:num(x.modified??Date.now(),0,Number.MAX_SAFE_INTEGER)};
  if(x.journal!==undefined)t.journal=journal(x.journal,t.kind==='nanao');
  if(x.syncCopy===true)t.syncCopy=true;
  check(/^\d{4}-\d{2}-\d{2}$/.test(t.start)&&t.start>='1900-01-01'&&t.start<'9999-01-01'&&plus(t.start,0)===t.start,'出发日期无效');
  check(!x.currency||x.currency==='CNY','目前仅支持人民币');
  if(t.kind==='nanao'){
   if(x.data){try{t.data=validateIsland(x.data)}catch{throw Error('南澳行程有无效的时间、交通或账目，请检查原始备份。')}}
   if(x.undo)t.undo=validateIsland(x.undo);
   return t;
  }
  check(t.kind==='custom','无法识别旅行类型');
  t.names=Array.from({length:t.people},(_,i)=>str(x.names?.[i],24)||'旅客'+(i+1));
  check(new Set(t.names).size===t.people,'同行人称呼须不同');
  t.plans=list(x.plans,8,1).map(p=>{
   const plan={title:str(p.title,60,true),station:str(p.station),departure:hm(p.departure),buffer:num(p.buffer??90,0,360),
    checks:list(p.checks||[],500).map(h=>({title:str(h.title,60,true),done:h.done===true}))};
   plan.days=list(p.days,60,1).map(d=>({start:hm(d.start)||'09:00',items:list(d.items,100).map(a=>{
    const options=list(a.options??[],12).map(o=>({mode:str(o.mode,24,true),duration:num(o.duration,0,1440),cost:money(o.cost)}));
    return {id:id(a.id),title:str(a.title,60,true),category:kind(a.category),duration:num(a.duration,0,1440),lock:hm(a.lock),note:str(a.note,500),place:str(a.place,160),estimate:money(a.estimate),photo:photo(a.photo),done:a.done===true,closed:a.closed===true,options,selected:num(a.selected??0,0,Math.max(0,options.length-1))};
   })}));
   const activities=plan.days.flatMap(d=>d.items);checkIds(activities);
   plan.entries=list(p.entries??[],30000).map(e=>{
    const item=e.item?id(e.item):'',a=activities.find(l=>l.id===item);
    return {id:id(e.id),item:a?item:'',title:str(e.title,60,true),category:kind(e.category||a?.category),amount:money(num(e.amount,0.01,9999999,false)),day:num(e.day??0,0,plan.days.length-1),payer:num(e.payer??-1,-1,t.people-1),memo:str(e.memo,500)};
   });checkIds(plan.entries);
   return plan;
  });
  t.active=num(x.active??0,0,t.plans.length-1);
  // Before 3.14, a lock was private. Never publish an old device preference
  // until the user explicitly chooses to share it. Keep the marker on unlock.
  if(x.planChosen===true)t.planChosen=true;
  if(t.plans.length>1&&Number.isInteger(x.lockedPlan)&&t.plans[x.lockedPlan])
    t.active=t.lockedPlan=x.lockedPlan;
  check(JSON.stringify(t).length<18000000,'这份旅行过大，请减少图片后再保存');
  return t;
 }
 function island(){return normalize({id:'nanao',title:'汕头 · 南澳岛',kind:'nanao',origin:'深圳北',destination:'汕头',start:'2027-01-01',people:2,budget:1800})}
 function emptyPlan(n=2,title='我的方案'){return {title,days:Array.from({length:n},()=>({start:'09:00',items:[]})),entries:[],station:'',departure:'',buffer:90,checks:['证件和充电器','确认车票与住宿','查看天气和当地交通'].map(title=>({title,done:false}))}}
 const duration=a=>a.options[a.selected]?.duration??a.duration;
 const cost=a=>dollar(a.options[a.selected]?.cost??a.estimate);
 function schedule(d){
  let cursor=minutes(d.start);
  const rows=d.items.map(a=>{
   const lock=a.lock?minutes(a.lock):cursor,start=Math.max(cursor,lock),wait=start-cursor;
   cursor=start+duration(a);
   return {a,start,end:cursor,conflict:start-lock,wait};
  });return {rows,end:cursor};
 }
 function totals(p){
  let forecast=0,actual=0;
  const paid=new Map();
  for(const e of p.entries){
   const amt=dollar(e.amount);
   actual+=amt;
   if(!e.item)forecast+=amt;
   else paid.set(e.item,(paid.get(e.item)||0)+amt);
  }
  for(const d of p.days)for(const a of d.items){
    const n=paid.get(a.id)||0;forecast+=a.closed?n:Math.max(n,cost(a));
  }
  return {forecast,actual,paid};
 }
 function analyze(p){
   const days=p.days.map(schedule),last=days.at(-1),rows=days.flatMap(d=>d.rows);
   const issues=[];
   days.forEach((d,i)=>{
    for(const r of d.rows)if(r.conflict)issues.push({day:i,message:r.a.title+' 比锁定时间晚 '+r.conflict+' 分钟'});
    if(days[i+1]&&d.end>1440+minutes(p.days[i+1].start))issues.push({day:i,message:'与次日出发时间重叠'});
   });
   const target=p.departure?minutes(p.departure)-p.buffer:null;
   const spare=target===null?null:target-last.end;
   if(target!==null&&(!last.rows.length||spare<0))issues.push({day:p.days.length-1,message:!last.rows.length?'请补充去车站或机场的行程':'比到站目标晚 '+(-spare)+' 分钟'});
   return {days,rows,issues,spare,target,done:rows.filter(r=>r.a.done).length,...totals(p)};
 }
 // 方案选择属于本机偏好。统一用字符串 key 与原生交互，金额在边界内一律用分。
 function planView(t){
  const sea=t.kind==='nanao',state=sea?(t.data||{}):t;
  const keys=sea?['A','B']:t.plans.map((_,i)=>String(i));
  const active=String(state.active??'B');
  let excluded=0;
  const planChoices=keys.map(key=>{
   const p=sea?state[key]:t.plans[+key],entries=p?.entries||[];
   const amount=entries.reduce((sum,e)=>sum+(sea?e.amount:dollar(e.amount)),0);
   if(key!==active)excluded+=amount;
   let title=sea?'方案 '+key:p.title;
   if(!sea&&t.plans.filter(x=>x.title===title).length>1)title+='（第 '+(+key+1)+' 套）';
   return {key,title,actual:fmt(amount),count:entries.length,selected:key===active};
  });
  const others=planChoices.filter(p=>!p.selected&&p.count);
  const other=others.length===1?others[0].title+' 另有 '+others[0].count+' 笔 '+others[0].actual+'，未计入':
    others.length?others.length+' 套其他方案另有 '+others.reduce((n,p)=>n+p.count,0)+' 笔 '+fmt(excluded)+'，未计入':'';
  return {locked:state.lockedPlan!==undefined,sharedChoice:state.planChosen===true,planChoices,other};
 }
 function selectPlan(t,key,lock){
  const {planChoices,locked}=planView(t);
  const target=planChoices.find(p=>p.key===String(key));
  check(target&&planChoices.length>1,'方案已变化，请重新选择');
  if(locked&&lock!==true)check(target.selected,'请先解锁当前方案');
  const next={...t};
  const fresh=()=>({entries:[],closed:[],estimates:{},steps:[],checks:[],train:'19:00'});
  const sea=t.kind==='nanao',state=sea?(next.data=t.data?{...t.data}:{A:fresh(),B:fresh()}):next;
  state.active=sea?target.key:+target.key;
  if(lock===true){state.lockedPlan=state.active;state.planChosen=true}
  if(lock===false)delete state.lockedPlan;
  return normalize(next);
 }
 function stats(t){
  if(t.kind==='nanao'){
    const data=t.data?.[t.data.active],actual=data?.entries?.reduce((a,e)=>a+e.amount,0)||0;
    return {actual,count:data?.entries?.length||0,days:2,plans:2};
  }
  const p=t.plans[t.active];
  return {...totals(p),days:p.days.length,plans:t.plans.length,count:p.entries.length};
 }
 function fromPackage(data){
  if(data?.format==='shantou-nanao-dual-v2'&&data.version===1){check(data.data,'缺少南澳行程');return normalize({...island(),data:data.data,title:'汕头 · 南澳岛（导入）'})}
  check(data?.format==='tripbook-trip'&&data.version===1,'请使用旅行手记 v1 攻略，或原南澳双方案备份');
  return normalize(data.trip);
 }
 function parseImport(text){
  if(text.trimStart().startsWith('<')){
   const result=/<script id="(tripData|guidePayload)" type="application\/json"[^>]*>([^<]*)<\/script>/.exec(text);
   check(result&&result[2].trim(),'此网页没有可导入的旅行数据');text=result[2];
  }
  const d=parse(text);
  return d?.format==='tripbook-library'?d:fromPackage(d);
 }
 const envelope=t=>{const {undo,journal,syncCopy,...trip}=t;return {format:'tripbook-trip',version:1,trip}};
 // 草稿和局部建议只用于预览；确认写入由旅行库统一处理。
 const planner=Object.freeze({version:1,get available(){return typeof DS!=='undefined'&&DS.hasKey()},
  generate(request){return PlannerEngine.generate(request)},
  revise(trip,day,instruction,ids){return PlannerEngine.revise(trip,day,instruction,ids)},
  preview(obj){const t=fromPackage(obj);check(t.kind==='custom');delete t.journal;delete t.syncCopy;delete t.lockedPlan;delete t.planChosen;t.archived=false;t.id=unique();t.cover='';t.names=Array.from({length:t.people},(_,i)=>'旅客'+(i+1));t.plans.forEach(p=>{p.entries=[];p.checks.forEach(a=>a.done=false);p.days.forEach(d=>d.items.forEach(a=>{a.done=false;a.closed=false;a.photo=''}))});return {trip:t,reports:t.plans.map(analyze)}}});
 return {category,fmt,dollar,unique,iso,plus,dayName,todayIndex,minutes,time,check,parse,normalize,island,emptyPlan,cost,duration,schedule,analyze,totals,stats,planView,selectPlan,parseImport,envelope,planner};
})();
