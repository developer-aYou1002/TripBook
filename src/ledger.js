// 账本只读取当前方案。所有汇总、差额和分摊均用整数分计算。
function ledgerPage(){return travelLedger.page()}
function checkPage(){return travelLedger.checks()}

const travelLedger=(()=>{
 const modes={entries:'实付明细',budget:'预算对照',aa:'AA 分摊'};
 const colors={rail:'#1764ef',room:'#50718e',food:'#c17043',bus:'#87a474',spot:'#aa7794',other:'#819193'};
 const payerName=i=>i<0?'共同支付':current.names[i];
 const labelDay=i=>'第 '+(i+1)+' 天 · '+dayName(current.start,i);
 const listed=p=>p.days.flatMap((d,i)=>d.items.map(a=>({a,day:i})));
 const findItem=(p,id)=>listed(p).find(x=>x.a.id===id)?.a;
 const roundShare=(total,n,i)=>Math.floor(total/n)+(i<total%n?1:0);
 const bar=(n,d,color)=>`<div style="height:6px;background:#e3e9f0;border-radius:6px;overflow:hidden;margin-top:7px"><div style="background:${color};height:100%;width:${d?Math.min(100,100*n/d):0}%"></div></div>`;
 let lookup,scope='',view='entries',filter='',limit=40,expanded=null;
 function page(){
  const p=plan(),s=T.totals(p),budget=dollar(current.budget),rows=listed(p),delta=budget-s.forecast;
  const key=current.id+':'+current.active;
  if(scope!==key){scope=key;view='entries';filter='';limit=40;expanded=null}
  const balance=budget?(delta<0?'预计超支 '+fmt(-delta):'预计结余 '+fmt(delta)):'尚未设置总预算';
  const tabs=Object.entries(modes).map(([k,v])=>btn('billTab:'+k,v,k===view?'on':'','',`aria-pressed="${k===view}" style="flex:1;padding-inline:7px"`)).join('');
  return sectionTop('旅行账本','overview',btn('billCSV','导出 CSV','pill','export',p.entries.length?'':'disabled'))+
   `<section class="card summary"><div class="row"><small class="grow">${Number.isInteger(current.lockedPlan)?'已锁定 · ':''}${text(p.title)} · 实付 ${p.entries.length} 笔</small>${btn('billBudget','改预算','minibtn','edit')}</div>
    <div class="amount">${fmt(s.actual)}</div><small>${current.people} 人 · 人均约 ${fmt(Math.round(s.actual/current.people))}</small>
    <div class="divider"></div><div class="row"><span>预计 ${fmt(s.forecast)}</span><span>预算 ${budget?fmt(budget):'—'}</span></div>
    ${budget?bar(s.forecast,budget,delta<0?'#f4a579':'#87caff'):''}
    <div class="row" style="margin-top:8px"><small>预计还需 ${fmt(s.forecast-s.actual)}</small><b style="font-size:14px;color:${budget&&delta<0?'#ffca9f':'#dfedff'}">${balance}</b></div></section>`+
    planControl(current)+btn('bill','记一笔','primary full','add')+`<div class="selector" style="margin-top:12px">${tabs}</div>`+
    (view==='aa'?aaPage(p,s):view==='budget'?budgetPage(p,s,rows):entryPage(p,s,rows));
 }
 function entryPage(p,s,rows){
  BillLookup.scope(scope);
  if(!p.entries.length){BillLookup.update();return empty('还没有实付记录','记账时可以关联行程，途中临时买的东西选「额外支出」。')}
  const items=new Map(rows.map(({a})=>[a.id,a])),byCat=new Map();
  for(const e of p.entries)byCat.set(e.category,(byCat.get(e.category)||0)+dollar(e.amount));
  const cats=[...byCat].sort((a,b)=>b[1]-a[1]);
  if(!byCat.has(filter))filter='';
  const costs=cats.map(([c,n])=>`<div style="width:${100*n/s.actual}%;background:${colors[c]}"></div>`).join('');
  const pills=cats.map(([c,n])=>`<button type="button" class="chip ${c===filter?'on':''}" data-a="billCat:${c}" aria-pressed="${c===filter}"><i style="width:9px;height:9px;border-radius:50%;background:${colors[c]}"></i>${category[c]} ${fmt(n)}</button>`).join('');
  const results=BillLookup.custom(current,p,items,filter);
  lookup=results.lookup;
  const entries=results.found.reverse().sort((a,b)=>b.day-a.day);
  const sums=p.days.map(()=>0);for(const e of entries)sums[e.day]+=dollar(e.amount);
  let out=`<section class="card"><div class="tb-lookup-head"><h3>分类实付</h3>${BillLookup.controls}</div>
   <div style="display:flex;border-radius:8px;overflow:hidden;height:9px;gap:2px;margin:12px 0">${costs}</div><div class="inline wrap">${pills}</div></section>`;
  if(!entries.length)return out;
  let prev=-1;
  for(const e of entries.slice(0,limit)){
   if(prev!==e.day){
    if(prev!==-1)out+='</section>';
    out+=heading(labelDay(e.day),badge((category[filter]||'合计')+' '+fmt(sums[e.day])))+'<section class="card menu">';
    prev=e.day;
   }
   const a=items.get(e.item),link=a?a.title+(a.closed?' · 已结清':''):'额外支出';
   out+=`<button type="button" class="linkrow" data-a="billEdit:${e.id}"><span>${text(e.title)}<small>${category[e.category]} · ${text(payerName(e.payer))} · ${text(link)}</small>${e.memo?'<small>'+text(e.memo)+'</small>':''}</span><strong class="num">${fmt(dollar(e.amount))}</strong>${icon('next')}</button>`;
  }
  return out+'</section>'+(entries.length>limit?btn('billMore','再看 '+Math.min(entries.length-limit,40)+' 笔','secondary full'):'');
 }
 function budgetPage(p,s,rows){
  const totals=Object.fromEntries(Object.keys(category).map(c=>[c,{paid:0,left:0}]));
  let extra=0;
  for(const e of p.entries){
   totals[e.category].paid+=dollar(e.amount);
   if(!e.item)extra+=dollar(e.amount);
  }
  // 消费记入实付分类，尚未支付的差额沿用行程分类。
  for(const {a} of rows)if(!a.closed)totals[a.category].left+=Math.max(0,T.cost(a)-(s.paid.get(a.id)||0));
  const parts=Object.entries(totals).filter(([,v])=>v.paid||v.left);
  let out=message('未结清时，按实付和预估中较高的金额计算。结清后只计实付。额外支出直接加入预计总额。');
  if(parts.length)out+='<section class="card">'+
   '<div class="row"><h3>分类对照</h3><small>实付 / 预计</small></div>'+
   parts.map(([c,v])=>`<div style="margin-top:13px"><div class="row sub"><span>${category[c]}</span><strong>${fmt(v.paid)} / ${fmt(v.paid+v.left)}</strong></div>${bar(v.paid,v.paid+v.left,colors[c])}</div>`).join('')+
   (extra?'<div class="divider"></div>'+hint('已包含额外支出 '+fmt(extra)):'')+'</section>';
  if(!rows.length)return out+empty('还没有行程','添加行程和预计费用后，可以在这里逐项核对。',btn('day','去日程','secondary','calendar'));
  out+=heading('逐项核对',badge(rows.filter(({a})=>a.closed).length+' / '+rows.length+' 已结清'));
  // 按日折叠，避免在长旅行中连续滚动数百段。
  p.days.forEach((d,i)=>{
   if(!d.items.length)return;
   out+=`<details data-bill-day="${i}" class="card" ${(expanded?expanded.has(i):i===dayIndex)?'open':''}><summary><b>${labelDay(i)}</b>　<small>${d.items.length} 段</small></summary>`;
   for(const a of d.items){
    const paid=s.paid.get(a.id)||0,est=T.cost(a);
    out+=`<div class="moneyline"><div class="grow"><b>${text(a.title)}</b><div class="record ${paid>est?'warn':''}">实付 ${fmt(paid)} · 预估 ${fmt(est)}</div><small>${a.closed?'已结清':paid>est?'超预估 '+fmt(paid-est):'预计还需 '+fmt(est-paid)}</small></div>
      <div style="display:grid;flex:none">${btn('bill:'+a.id,'记账','minibtn','add')}${btn('billClose:'+a.id,a.closed?'取消结清':'结清','minibtn '+(a.closed?'plain':''),a.closed?'undo':'check')}</div></div>`;
   }
   out+='</details>';
  });
  return out;
 }
 function rememberDays(){
  if(view==='budget'&&ui.querySelector('[data-bill-day]'))expanded=new Set([...ui.querySelectorAll('[data-bill-day][open]')].map(v=>+v.dataset.billDay));
 }
 function aaPage(p,s){
  const n=current.people,paid=current.names.map(()=>0);
  let common=0;
  for(const e of p.entries){if(e.payer<0)common+=dollar(e.amount);else paid[e.payer]+=dollar(e.amount)}
  const net=s.actual-common,owe=[],receive=[];
  let cards='';
  current.names.forEach((name,i)=>{
   const share=roundShare(net,n,i),diff=paid[i]-share;
   if(diff!==0)(diff<0?owe:receive).push({name,amount:Math.abs(diff)});
   cards+=`<div class="moneyline"><div class="grow"><b>${text(name)}</b><div class="record">垫付 ${fmt(paid[i])} · 应摊 ${fmt(share)}</div></div><strong class="${diff<0?'warn':'positive'}">${diff?(diff>0?'应收 ':'应补 ')+fmt(Math.abs(diff)):'已平衡'}</strong></div>`;
  });
  let transfers='';
  for(const src of owe)while(src.amount>0){
   const dst=receive[0],amount=Math.min(src.amount,dst.amount);
   transfers+=moneyline(src.name+' → '+dst.name,fmt(amount));
   src.amount-=amount;dst.amount-=amount;
   if(!dst.amount)receive.shift();
  }
  return message('共同支付视为大家已分摊。其余垫付款由全员均分，不足一分的尾差按名单顺序分配。')+
   '<section class="card">'+moneyline('共同支付',fmt(common))+moneyline('个人垫付合计',fmt(net))+'</section>'+
   heading('转账建议')+(transfers?'<section class="card menu">'+transfers+'</section>'+hint('按全部实付一次结算。转账无需重复记账。'):message(n===1?'单人旅行无需转账。':'目前无需转账。'))+
   heading('分摊明细',badge(n+' 人'))+'<section class="card menu">'+cards+'</section>';
 }
 function reopenIfEmpty(p,id){
  if(!id||p.entries.some(e=>e.item===id))return;
  const a=findItem(p,id);if(a)a.closed=false;
 }
 function billForm(id='',existing){
  const p=plan(),rows=listed(p),links=new Map(rows.map(row=>[row.a.id,row])),s=T.totals(p);
  const first=links.get(id),item=first?.a;
  check(!id||item,'这段行程已不存在');
  const remaining=a=>a?Math.max(0,T.cost(a)-(s.paid.get(a.id)||0))/100||'':'';
  const opts=rows.map(({a,day})=>`<option value="${a.id}" ${a.id===id?'selected':''}>D${day+1} · ${text(a.title)} · ${fmt(T.cost(a))}${a.closed?' · 已结清':''}</option>`).join('');
  const link=`<label>关联行程<select name="item"><option value="">额外支出</option>${opts}</select></label>`;
  const days=p.days.map((_,i)=>labelDay(i));
  const payers=`<label>谁付的钱<select name="payer"><option value="-1">共同支付</option>${current.names.map((name,i)=>`<option value="${i}" ${existing?.payer===i?'selected':''}>${text(name)}垫付</option>`).join('')}</select></label>`;
  const name=existing?.title??item?.title??'',price=existing?.amount??remaining(item);
  const body=link+two(amount('amount','实付金额（元）',price,true),select('category','分类',category,existing?.category??item?.category??'other'))+
   txt('title','消费名称',name)+two(select('day','消费日期',days,existing?.day??first?.day??dayIndex),payers)+
   '<div id="billLink"><div class="record" id="billEstimate"></div><label class="check"><input type="checkbox" name="closed"><span>结清这段行程，预计只计实付</span></label></div>'+
   area('memo','备注（选填）',existing?.memo||'')+
   (existing?btn('billRemove:'+existing.id,'删除这笔','minibtn warn','trash'):'');
  form(existing?'修改账目':'记一笔',body,f=>{
   const e={id:existing?.id||unique(),title:f.title,day:+f.day,category:f.category,item:f.item,amount:+f.amount,payer:+f.payer,memo:f.memo};
   check(f.title.trim(),'请填消费名称');
   check(e.amount>0&&e.amount<=9999999&&Math.abs(e.amount-dollar(e.amount)/100)<1e-9,'请填写大于 0 的金额，最多两位小数');
   rememberDays();
   if(filter!==e.category)filter='';
   mutate(q=>{
    if(existing){
     const ix=q.entries.findIndex(x=>x.id===existing.id);check(ix>=0,'找不到原账目');
     q.entries[ix]=e;if(existing.item!==e.item)reopenIfEmpty(q,existing.item);
    }else q.entries.push(e);
    if(e.item)findItem(q,e.item).closed=!!f.closed;
   },(existing?'已修改 ':'已记下 ')+fmt(dollar(e.amount)));
  },existing?'保存修改':'记入账本');
  const fields=$('fields').elements;
  const named=k=>fields.namedItem(k);
  let lastTitle=name,lastAmount=String(price);
  function sync(changed){
   const row=links.get(named('item').value),a=row?.a;
   $('billLink').hidden=!a;
   named('closed').checked=!!a?.closed;
   $('billEstimate').textContent=a?'预估 '+fmt(T.cost(a))+' · 当前已付 '+fmt(s.paid.get(a.id)||0):'';
   if(!changed)return;
   if(a){
    named('category').value=a.category;
    named('day').value=row.day;
   }
   if(!existing){
    const title=named('title'),price=named('amount');
    if(!title.value||title.value===lastTitle)title.value=a?.title||'';
    if(!price.value||price.value===lastAmount)price.value=remaining(a);
    lastTitle=a?.title||'';lastAmount=String(remaining(a));
   }
  }
  named('item').onchange=()=>sync(true);
  sync(false);
 }
 function csv(){
  const p=plan(),items=new Map(listed(p).map(({a})=>[a.id,a.title]));
  check(p.entries.length,'当前方案还没有实付记录');
  const rows=[['旅行','方案','日期','消费名称','分类','实付金额（元）','付款人','关联行程','备注']];
  for(const e of p.entries)rows.push([current.title,p.title,plus(current.start,e.day),e.title,category[e.category],e.amount.toFixed(2),payerName(e.payer),items.get(e.item)||'额外支出',e.memo]);
  // CSV 文字字段始终加引号，阻止表格软件把用户内容当作公式执行。
  const quote=s=>'"'+(/^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/u.test(s)?"'":'')+s.replaceAll('"','""')+'"';
  const body='\ufeff'+rows.map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n';
  const title=(current.title+'-'+p.title).replace(/[^\p{L}\p{N}_-]+/gu,'_').slice(0,45);
  StoragePort.save(title+'-账本.csv','text/csv',body);
 }
 function checks(){
  const p=plan(),n=p.checks.length,done=p.checks.filter(c=>c.done).length;
  const head=sectionTop('旅行清单','overview',btn('ckAdd','新增','pill','add'))+
   `<section class="card summary"><small>${text(p.title)} · 准备进度</small><div class="amount">${done} / ${n}</div>${bar(done,n,'#87caff')}<div style="margin-top:12px">${n===0?'从第一件要做的事开始。':done===n?'准备好了，祝旅途愉快！':'还有 '+(n-done)+' 项待办'}</div></section>`;
  if(!n)return head+empty('添加出行提醒','例如订票、带证件或给相机充电。',btn('ckAdd','添加清单项','primary','add'));
  return head+'<section class="card checklist">'+p.checks.map((c,i)=>
   `<div class="row"><label class="check grow" style="min-height:54px"><input type="checkbox" data-a="ckToggle:${i}" ${c.done?'checked':''}><span>${text(c.title)}</span></label>${ib('ckEdit:'+i,'edit','编辑 '+c.title,'minibtn')}${ib('ckRemove:'+i,'trash','删除 '+c.title,'minibtn plain')}</div>`
  ).join('')+btn('ckAdd','继续添加','full minibtn','add')+'</section>';
 }
 function ckForm(index){
  const c=plan().checks[index];
  form(c?'修改清单项':'添加清单项',txt('title','事项',c?.title||''),f=>{
   check(f.title.trim(),'请填写事项');
   mutate(q=>{
    if(c)q.checks[index].title=f.title;
    else q.checks.push({title:f.title,done:false});
   });
  },c?'保存修改':'添加');
 }
 Object.assign(actions,{
  bill:id=>billForm(id),
  billEdit:id=>{const e=plan().entries.find(x=>x.id===id);check(e,'找不到原账目');billForm(e.item,e)},
  billRemove:id=>{
   const e=plan().entries.find(x=>x.id===id);check(e,'找不到原账目');
   const reset=e.item&&findItem(plan(),e.item)?.closed&&plan().entries.filter(x=>x.item===e.item).length===1;
   confirmAction('删除这笔实付？',message(e.title+' · '+fmt(dollar(e.amount))+(reset?'。这段行程将恢复按预估费用计算。':'')),()=>mutate(p=>{
    p.entries=p.entries.filter(x=>x.id!==id);reopenIfEmpty(p,e.item);
   },'已删除账目'),'删除',true);
  },
  billTab:k=>{view=k;limit=40;render()},
  billCat:k=>{filter=k===filter?'':k||'';limit=40;render()},
  billMore:()=>{limit+=40;render()},
  billBudget:()=>form('旅行总预算',amount('budget','全员预算（元）',current.budget)+hint('本次旅行的所有方案共用此预算。填 0 可取消预算。'),f=>mutate((p,t)=>{t.budget=+f.budget},'已更新预算')),
  billClose:id=>{
   rememberDays();
   const p=plan(),a=findItem(p,id),paid=T.totals(p).paid.get(id)||0;
   const save=()=>mutate(q=>{findItem(q,id).closed=!a.closed},a.closed?'已恢复预算对照':'已按实付结清');
   if(!paid&&!a.closed&&T.cost(a))confirmAction('按零元结清？',message('还没有关联实付，结清后将从预计总额减去 '+fmt(T.cost(a))+'。'),save,'按零元结清');
   else save();
  },
  billCSV:csv,
  ckAdd:()=>ckForm(),ckEdit:i=>ckForm(+i),
  ckToggle:i=>mutate(p=>{p.checks[i].done=!p.checks[i].done}),
  ckRemove:i=>confirmAction('删除清单项？',message(plan().checks[i].title),()=>mutate(p=>{p.checks.splice(+i,1)},'已删除清单项'),'删除',true)
 });
 function mount(){
   if(!N&&ui.querySelector('[data-bill-find]'))BillLookup.bind(ui,lookup,v=>{
     BillLookup.update(v);if(v.clear)filter='';
     limit=40;render();
   });
 }
 return {page,checks,mount};
})();
