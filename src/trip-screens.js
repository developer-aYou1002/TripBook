// Native view models. Keep the existing planner, undo stack, forms and storage as
// the only source of truth. Photos are fetched separately by ID on Android.
(() => {
  let owner='', tab='entries', filter='', limit=40, openDays=new Set(), lastEntry='';
  const refresh=()=>window.syncApp?.();
  const stamp=i=>dayName(current.start,i);
  const dateLabel=i=>'第 '+(i+1)+' 天 · '+stamp(i);

  Object.assign(actions,{
    tripDrag:(from,to,index,id)=>{
      const items=day().items;
      check(+index===dayIndex&&items[+from]?.id===id&&Number.isInteger(+to)&&+to>=0&&+to<items.length,
        '日程已变化，请重新拖动。');
      if(+from!==+to)moveStep(+from,dayIndex,+to);
    },
    tripLedger:view=>{tab=view;limit=40;refresh()},
    tripFilter:key=>{filter=key===filter?'':key||'';limit=40;refresh()},
    tripMore:()=>{limit+=40;refresh()},
    tripBudgetDay:i=>{if(openDays.has(+i))openDays.delete(+i);else openDays.add(+i);refresh()}
  });

  window.findBills=v=>{
    if(page!=='ledger'||owner!==current.id+':'+current.active)return;
    BillLookup.update(v);if(v.clear)filter='';
    limit=40;
  };

  function returnInfo(p,s){
    if(!p.departure)return null;
    const last=s.days.at(-1), final=last.rows.at(-1);
    return {
      station:p.station||'返程',departure:p.departure,buffer:p.buffer,target:time(s.target),
      title:final?.a.title||'', end:final?time(last.end):'', spare:s.spare
    };
  }
  function finance(t,p,s){
    const cap=dollar(t.budget), delta=cap-s.forecast;
    return {
      budget:cap?fmt(cap):'未设', forecast:fmt(s.forecast), paid:fmt(s.actual),
      left:fmt(s.forecast-s.actual), each:fmt(Math.round(s.actual/t.people)),
      count:p.entries.length, people:t.people,
      progress:cap?Math.min(1,s.forecast/cap):-1, over:!!cap&&delta<0,
      balance:cap?(delta<0?'预计超支 ':'预计结余 ')+fmt(Math.abs(delta)):'未设置预算'
    };
  }
  function overview(t,p,s){
    return {
      route:[t.origin,t.destination].filter(Boolean).join(' → ')||t.title,
      cover:!!t.cover, range:showDate(t,p.days.length),active:t.active,
      plans:t.plans.map(x=>x.title), ai:AI.enabled(), ...finance(t,p,s),
      done:s.done,total:s.rows.length,train:returnInfo(p,s),
      checks:p.checks.length, checked:p.checks.filter(c=>c.done).length,
      days:p.days.map((d,i)=>({
        date:stamp(i),when:d.items.length?d.start+' – '+time(s.days[i].end):'待安排',
        label:d.items.slice(0,3).map(a=>a.title).join(' · ')+(d.items.length>3?' 等 '+d.items.length+' 段':''),
        done:!!d.items.length&&d.items.every(a=>a.done),issues:s.issues.filter(x=>x.day===i).length,
        photo:d.items.find(a=>a.photo)?.id||''
      }))
    };
  }
  function daily(t,p,s){
    const i=dayIndex, d=p.days[i], sched=s.days[i];
    return {
      ai:AI.enabled(),tabs:p.days.map((_,j)=>stamp(j)),start:d.start,
      end:time(sched.end),estimate:fmt(d.items.reduce((a,v)=>a+T.cost(v),0)),
      issues:s.issues.filter(x=>x.day===i).map(x=>x.message),
      last:i===p.days.length-1, train:i===p.days.length-1?returnInfo(p,s):null,
      rows:sched.rows.map(({a,start,end,wait,conflict})=>{
        const paid=s.paid.get(a.id)||0;
        return {
          id:a.id,title:a.title,when:time(start)+' – '+time(end),
          duration:T.duration(a),estimate:fmt(T.cost(a)),done:a.done,
          paid:paid||a.closed?fmt(paid):'',closed:a.closed,
          note:a.note,place:a.place,photo:!!a.photo,lock:a.lock,wait,conflict,
          selected:a.selected, options:a.options.map(v=>({title:v.mode,detail:v.duration+' 分 · '+fmt(dollar(v.cost))}))
        };
      })
    };
  }

  function entries(t,p,s){
    const items=new Map(s.rows.map(r=>[r.a.id,r.a])), sums=new Map();
    for(const e of p.entries)sums.set(e.category,(sums.get(e.category)||0)+dollar(e.amount));
    if(lastEntry!==p.entries.at(-1)?.id||!sums.has(filter))filter='';
    lastEntry=p.entries.at(-1)?.id;
    const cats=[...sums].sort((a,b)=>b[1]-a[1]).map(([key,n])=>({
      key,label:category[key],value:fmt(n),ratio:n/s.actual
    }));
    // Group without sorting or serializing every expense of a large trip.
    const groups=p.days.map((_,i)=>({label:dateLabel(i),total:0,entries:[]}));
    const {found,lookup}=BillLookup.custom(t,p,items,filter);
    let count=0;
    for(let i=found.length-1;i>=0;i--){
      const e=found[i];
      const g=groups[e.day];
      g.total+=dollar(e.amount);count++;
      if(g.entries.length<limit)g.entries.push(e);
    }
    let remaining=limit;
    const days=[];
    for(const g of groups.reverse()){
      if(!remaining)break;
      if(!g.entries.length)continue;
      const rows=g.entries.slice(0,remaining).map(e=>{
        const a=items.get(e.item),payer=e.payer<0?'共同支付':t.names[e.payer]+'垫付';
        return {id:e.id,title:e.title,category:e.category,amount:fmt(dollar(e.amount)),memo:e.memo,
          detail:category[e.category]+' · '+payer+' · '+(a?a.title+(a.closed?' · 已结清':''):'额外支出')};
      });
      days.push({label:g.label,total:fmt(g.total),rows});remaining-=rows.length;
    }
    return {filter,cats,days,lookup,more:Math.min(40,Math.max(0,count-limit))};
  }

  function budget(p,s){
    const byCat=Object.fromEntries(Object.keys(category).map(k=>[k,{paid:0,left:0}]));
    let extra=0,closed=0;
    for(const e of p.entries){
      const n=dollar(e.amount);
      byCat[e.category].paid+=n;
      if(!e.item)extra+=n;
    }
    for(const {a} of s.rows){
      if(a.closed)closed++;
      else byCat[a.category].left+=Math.max(0,T.cost(a)-(s.paid.get(a.id)||0));
    }
    const cats=Object.entries(byCat).filter(([,v])=>v.paid||v.left).map(([key,v])=>({
      key,label:category[key],value:fmt(v.paid)+' / '+fmt(v.paid+v.left),ratio:v.paid/(v.paid+v.left)
    }));
    const days=p.days.map((d,i)=>({
      index:i,label:dateLabel(i),count:d.items.length,open:openDays.has(i),
      rows:openDays.has(i)?d.items.map(a=>{
        const paid=s.paid.get(a.id)||0,est=T.cost(a);
        return {id:a.id,title:a.title,closed:a.closed,over:paid>est,
          detail:'实付 '+fmt(paid)+' · 预估 '+fmt(est),
          status:a.closed?'已结清':(paid>est?'超预估 ':'预计还需 ')+fmt(Math.abs(est-paid))};
      }):[]
    })).filter(d=>d.count);
    return {cats,extra:extra?fmt(extra):'',days,total:s.rows.length,closed};
  }

  function splitCosts(t,p,s){
    const paid=t.names.map(()=>0),debtors=[],creditors=[],transfers=[];
    let common=0;
    for(const e of p.entries){
      if(e.payer<0)common+=dollar(e.amount);else paid[e.payer]+=dollar(e.amount);
    }
    const net=s.actual-common;
    const members=t.names.map((name,i)=>{
      const share=Math.floor(net/t.people)+(i<net%t.people?1:0),diff=paid[i]-share;
      if(diff)(diff<0?debtors:creditors).push({name,amount:Math.abs(diff)});
      return {name,detail:'垫付 '+fmt(paid[i])+' · 应摊 '+fmt(share),owes:diff<0,
        status:diff?(diff>0?'应收 ':'应补 ')+fmt(Math.abs(diff)):'已平衡'};
    });
    for(const from of debtors)while(from.amount){
      const to=creditors[0],amount=Math.min(from.amount,to.amount);
      transfers.push({label:from.name+' → '+to.name,amount:fmt(amount)});
      from.amount-=amount;to.amount-=amount;if(!to.amount)creditors.shift();
    }
    return {common:fmt(common),net:fmt(net),members,transfers};
  }

  window.tripScreens=page=>{
    const t=current,p=plan();
    const data={id:t.id,title:t.title,destination:t.destination,dateISO:T.plus(t.start,page==="day"?dayIndex:0),plan:p.title,dayIndex,undo:!!undo.length,redo:!!redo.length};
    if(page==='checks')return {...data,checks:p.checks,checked:p.checks.filter(c=>c.done).length};
    const s=T.analyze(p);
    if(page==='overview')return {...data,...T.planView(t),...overview(t,p,s)};
    if(page==='day')return {...data,...daily(t,p,s)};
    if(page==='ledger'){
      const key=t.id+':'+t.active;
      if(owner!==key){
        owner=key;tab='entries';filter='';limit=40;openDays=new Set([dayIndex]);lastEntry='';
      }
      const details=tab==='aa'?splitCosts(t,p,s):tab==='budget'?budget(p,s):entries(t,p,s);
      return {...data,...T.planView(t),...finance(t,p,s),tab,...details};
    }
    return {web:true};
  };
})();
