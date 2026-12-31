
// 同一份日程同时驱动总览、日程卡、返程校验及账本。
function cleanPlan(p){
 p.entries=[];p.checks.forEach(c=>c.done=false);
 p.days.forEach(d=>d.items.forEach(a=>{a.closed=a.done=false}));
 return p;
}
function historyButtons(){
 return '<div class="tools small">'+btn('undo','撤销','','undo',undo.length?'':'disabled')+btn('redo','重做','','',redo.length?'':'disabled')+'</div>';
}
function returnCard(p,s){
 if(!p.departure)return menu('train','time','设置返程提醒','按最后一天的车次倒推应到站的时间');
 const last=s.days.at(-1),ok=last.rows.length,margin=s.spare;
 return `<div class="row"><h3>${text(p.station||'返程')} · ${p.departure}</h3>${btn('train','修改','minibtn','edit')}</div>
 ${moneyline('预留 '+p.buffer+' 分钟','应于 '+time(s.target)+' 到达')}
 ${message(ok?'按最后一段结束时间 '+time(last.end)+' 算，'+(margin>=0?'还可机动 '+margin+' 分钟':'需提前 '+(-margin)+' 分钟'):'请把前往车站或机场的路程加在最后一天。',!ok||margin<0)}
 ${ok?hint('最后一段 · '+last.rows.at(-1).a.title+'。以上按手填时间估算，不含实时路况。'):''}`;
}
function overviewPage(){
 const t=current,p=plan(),s=analyze(p),z=t.budget?dollar(t.budget)-s.forecast:null;
 const locked=Number.isInteger(t.lockedPlan);
 const deck=`<div class="selector planBar">${t.plans.map((v,i)=>btn('switchPlan:'+i,v.title,i===t.active?'on':'',
   locked&&i===t.active?'lock':'','aria-pressed="'+(i===t.active)+'"')).join('')}${ib('newPlan','add','添加方案','')}</div>`;
 const cover=t.cover?`<button class="photo-open" data-a="zoom"><img class="cover" src="${t.cover}" alt="旅行封面"></button>`:'';
 const range=showDate(t,p.days.length),note=[t.origin,t.destination].filter(Boolean).join(' → ');
 const cards=p.days.map((d,i)=>{
   const list=d.items,when=list.length?d.start+' – '+time(s.days[i].end):'待安排',count=s.issues.filter(x=>x.day===i).length;
   return `<button class="linecard dateCard" data-a="day:${i}"><span class="cal"><small>${dayName(t.start,i)}</small>D${i+1}</span><span class="grow"><b>${when}　</b>${count?'<em>'+count+' 处提醒</em>':''}<small>${text(list.length?list.slice(0,3).map(a=>a.title).join(' · ')+(list.length>3?' 等 '+list.length+' 段':''):'点此添加景点、交通和用餐')}</small></span>${icon('next')}</button>`;
 }).join('');
 return sectionTop(t.title,standalone?'standaloneInfo':'home',ib('export:'+t.id,'export','导出攻略'))+
  cover+`<div class="row"><small>${range} · ${t.people} 人</small>${btn('editTrip:'+t.id,'旅行信息','minibtn','edit')}</div>`+
  (note?'<h2 class="journey">'+text(note)+'</h2>':'')+deck+planControl(t)+
  `<section class="card summary"><div class="row"><span>${badge(s.done+' / '+s.rows.length+' 段已完成')}</span>${btn('planOptions','管理方案','minibtn','more')}</div>
  ${statsRow([['全程预算',t.budget?fmt(dollar(t.budget)):'未设'],['目前预计',fmt(s.forecast)],['实付',fmt(s.actual)]])}
  ${z!==null?'<div class="divider"></div><small>'+ (z>=0?'预计可结余 ':'预计超出预算 ')+fmt(Math.abs(z))+'</small>':''}</section>`+
  (s.issues.length?message(s.issues[0].message+(s.issues.length>1?'，共 '+s.issues.length+' 处提醒':''),true):'')+
  (AI.enabled()?'<div class="revisionRow">'+btn('aiRevise','AI 调整','secondary','spark')+(t.plans.length>1?btn('comparePlans','比较方案','outline','compare'):'')+'</div>':'')+
  heading('每日安排',btn('addDay','加一天','minibtn','add'))+cards+
  '<article class="card">'+returnCard(p,s)+'</article>'+two(btn('checks','行前清单','secondary','list'),btn('bill','记一笔','primary','wallet'))+historyButtons()+
  (standalone?hint('此文件为独立副本。修改后请点右上角再次导出。'):'');
}
function stepCard(r,i,s){
 const {a,start,end,wait,conflict}=r,spent=s.paid.get(a.id)||0;
 const map=a.place?`<a class="loc" href="https://ditu.amap.com/search?query=${encodeURIComponent(a.place)}">${icon('pin')}${text(a.place)} ↗</a>`:'';
 return `<article class="card step ${a.done?'done':''} ${conflict?'conflict':''}" data-idx="${i}">
 <div class="row"><button class="when" data-a="lock:${i}">${a.lock?icon('lock'):icon('time')}${time(start)} – ${time(end)}</button><div class="inline"><small>${T.duration(a)} 分</small><button class="drag" title="拖动调整顺序，轻点移动" aria-label="调整顺序" data-a="move:${i}">${icon('drag')}</button></div></div>
 ${conflict?message('锁定在 '+a.lock+'，按前段推算将迟到 '+conflict+' 分钟',true):wait?hint('前段结束后有 '+wait+' 分钟空余'):''}
 <div class="row"><button class="grow stepTitle" data-a="edit:${i}"><h3>${text(a.title)}</h3></button><b class="cost">${fmt(T.cost(a))}</b></div>
 ${map}${a.photo?'<button class="photo-open" data-a="zoom:'+i+'">'+photoImg(a.photo,'',a.title)+'</button>':''}
 ${a.note?'<p class="note">'+text(a.note)+'</p>':''}
 ${a.options.length?'<div class="selector">'+a.options.map((x,j)=>btn('mode:'+i+':'+j,x.mode+' · '+x.duration+'分 '+fmt(dollar(x.cost)),a.selected===j?'on':'')).join('')+'</div>':''}
 ${spent||a.closed?hint('已付 '+fmt(spent)+(a.closed?' · 已结清':'')):''}
 <div class="tools">${btn('finish:'+i,a.done?'已完成':'完成','','check')+btn('edit:'+i,'编辑','','edit')+btn('bill:'+a.id,'记账','','wallet')+ib('stepMore:'+i,'more','更多操作','')}</div></article>`;
}
function dayPage(){
 const p=plan(),s=analyze(p),today=day(),sched=s.days[dayIndex];
 const tabs=`<div class="tabs">${p.days.map((d,i)=>`<button data-a="day:${i}" class="${i===dayIndex?'on':''}">第 ${i+1} 天<small>${dayName(current.start,i)}</small></button>`).join('')}${btn('addDay','加一天','','add')}</div>`;
 const alerts=s.issues.filter(x=>x.day===dayIndex);
 return sectionTop(p.title,'overview',ib('daySetup','more','当日设置'))+tabs+
 `<div class="row">${btn('daySetup',today.start+' 出发','minibtn','time')}${historyButtons()}</div>`+
 (AI.enabled()?'<div class="aiBar">'+btn('aiRevise','AI 调整这一天','minibtn','spark')+'<small>只改所选行程</small></div>':'')+
 (alerts.length?message(alerts.map(x=>x.message).join('。'),true):'')+
 `<div class="row"><small>${sched.rows.length?sched.rows.length+' 段 · 预计 '+time(sched.end)+' 结束':'还没有安排'}</small>${btn('add','添加行程','pill','add')}</div>`+
 (sched.rows.length?hint('点时间可锁定，按住右侧六个点拖动排序。')+'<div class="steps">'+sched.rows.map((r,i)=>stepCard(r,i,s)).join('')+'</div>'+btn('add','追加一段','secondary full','add'):empty('先定下第一站','填写时间与预计花销，后面的安排会自动顺延。',btn('add','添加第一站','primary','add')))+
 (dayIndex===p.days.length-1?'<article class="card">'+returnCard(p,s)+'</article>':btn('day:'+(dayIndex+1),'下一天','outline full','arrow'));
}
function editPlan(copy=false,rename=false){
 const old=plan(),locked=Number.isInteger(current.lockedPlan);
 const leavingBills=!rename&&!locked&&old.entries.length>0;
 if(!rename)check(current.plans.length<8,'每次旅行最多 8 套方案');
 form(rename?'修改方案名':copy?'从当前方案复制':'新建方案',txt('title','方案名称',rename?old.title:copy?old.title.slice(0,55)+' · 副本':'方案 '+(current.plans.length+1))+
 (rename?'':copy?hint('副本只保留路线和清单，账本与进度从零开始。'):int('count','天数',old.days.length,1,60))+
 (!rename&&locked?hint('添加后继续使用已锁定的「'+old.title+'」。'):leavingBills?
   hint('保存后切换到新方案。原有 '+old.entries.length+' 笔实付仍在「'+old.title+'」，切回可查看。'):''),f=>{
   check(plan()===old,'方案已变化，请重新打开编辑。');
   mutate((p,t)=>{
    if(rename){p.title=f.title;return}
    const fresh=copy?cleanPlan(T.parse(JSON.stringify(p))):T.emptyPlan(+f.count);
    fresh.title=f.title;t.plans.push(fresh);
    if(!locked)t.active=t.plans.length-1;
   });go('overview');
   if(!rename&&locked)toast('已添加备选方案，当前方案仍锁定');
 },leavingBills?'保存并切换':'保存');
}
function dropPlan(){
 const trip=current,p=plan();
 check(!Number.isInteger(trip.lockedPlan),'当前方案已锁定，请先解锁再删除。');
 confirmAction('确认删除此方案？',message('会同时删除「'+p.title+'」的 '+p.entries.length+' 笔账目。其他方案保留。',true),()=>{
  check(current===trip&&plan()===p,'方案已变化，请重新确认。');
  mutate((_,t)=>{check(t.plans.length>1);t.plans.splice(t.active,1);t.active=0});
 },'删除方案',true);
}
function moveStep(i,dest,toIndex){
 mutate(p=>{
  const a=p.days[dayIndex].items.splice(i,1)[0];
  p.days[dest].items.splice(toIndex,0,a);
 },'已移动，后续时间已重排');
}
function modeFields(o,sel=false){
 return `<div class="transportLine" ${sel?'data-chosen="1"':''}><input maxlength="24" aria-label="交通方式" value="${text(o.mode)}" required><input type="number" aria-label="用时" min="0" max="1440" value="${o.duration}" inputmode="numeric" required><input type="number" aria-label="费用" value="${o.cost}" min="0" max="9999999" step=".01" inputmode="decimal" required><button type="button" aria-label="移除交通" data-remove-mode>${icon('close')}</button></div>`;
}
function editStep(idx){
 const add=idx===undefined,a=add?{duration:60,estimate:0,options:[],category:'spot',photo:''}:day().items[idx];
 form(add?'添加行程':'编辑行程',
  txt('title','行程名称',a.title)+two(select('category','费用类别',category,a.category),clockField('lock','锁定开始（可空）',a.lock))+
  two(int('duration','用时（分钟）',a.duration,0,1440),amount('estimate','预计全员花费（元）',a.estimate))+
  '<details id="routes" '+(a.options.length?'open':'')+'><summary>分段交通 · 添加可切换的出行方式</summary>'+
   hint('加入选项后，以选中的方式替代上面的用时和花费。所有数值均可按实际路况调整。')+
   '<div id="modes"><div class="transportLine"><small>方式</small><small>分钟</small><small>全员费用</small></div><div id="choices">'+a.options.map((x,j)=>modeFields(x,a.selected===j)).join('')+'</div></div>'+
   btn('addMode','增加一种','minibtn','add')+'</details>'+
  field('place','地点（可跳转地图）',a.place,'text','maxlength="160"')+area('note','旅行笔记',a.note)+imageField(a.photo,'添加照片'),
  f=>{
   const rows=[...$('choices').children],opts=rows.map(row=>{
    const [mode,d,c]=row.querySelectorAll('input');return {mode:mode.value,duration:+d.value,cost:+c.value};
   });
   const updated={...a,title:f.title,place:f.place,lock:f.lock,note:f.note,photo:f.image,category:f.category,duration:+f.duration,estimate:+f.estimate,options:opts,selected:Math.max(0,rows.findIndex(r=>r.dataset.chosen))};
   mutate(p=>{const items=p.days[dayIndex].items;if(add)items.push(updated);else items[idx]=updated},add?'已添加行程':'已重新安排时间');
   if(add)ui.querySelector('.step:last-child')?.scrollIntoView({block:'center'});
  });
 $('fields').elements.category.onchange=e=>{if(e.target.value==='bus')$('routes').open=true};
}

Object.assign(actions,{
 standaloneInfo:()=>modal('独立旅行手记',hint('此副本可离线打开。修改后请再次导出，在手机 App 内导入可另存为一趟旅行。')+menu('export:'+current.id,'export','导出最新攻略')),
 overview:()=>go('overview'),day:i=>{if(i!==undefined)dayIndex=+i;go('day')},ledger:()=>go('ledger'),checks:()=>go('checks'),
 comparePlans:()=>{
  const totals=current.plans.map(analyze),min=Math.min(...totals.map(s=>s.forecast)),locked=Number.isInteger(current.lockedPlan);
  const rows=current.plans.map((p,i)=>{
   const s=totals[i],travel=s.rows.filter(r=>['bus','rail'].includes(r.a.category)).reduce((n,r)=>n+T.duration(r.a),0);
   const extra=s.forecast-min;
   const costs=Object.entries(category).map(([key,name])=>{
     const estimates=s.rows.filter(r=>r.a.category===key).reduce((n,{a})=>n+T.cost(a),0);
     return estimates?moneyline(name,fmt(estimates)):'';
   }).join('');
   const choice=locked?badge(i===current.active?'已锁定':'备选'):i===current.active?badge('当前'):btn('switchPlan:'+i,'切换','minibtn');
   return '<section class="card">'+heading(p.title,choice)+
    statsRow([['交通用时',travel+' 分'],['预计',fmt(s.forecast)],['实付',fmt(s.actual)]])+
    hint(p.days.length+' 天 · '+s.rows.length+' 段 · '+(extra?'比最低多 '+fmt(extra):'预计花费最低'))+
    (p.departure&&s.days.at(-1).rows.length?moneyline(p.departure+' 发车',s.spare>=0?'可机动 '+s.spare+' 分':'晚于目标 '+(-s.spare)+' 分'):'')+
    (s.issues.length?message(s.issues[0].message,true):'')+
    '<details class="dsDetail"><summary>路线与原始预算</summary>'+
    p.days.map((d,j)=>'<p class="hint">第 '+(j+1)+' 天　'+text(d.items.map(a=>a.title).join(' → ')||'待安排')+'</p>').join('')+costs+
    hint('分类按行程原估价合计。上方预计已计入账本实付与结清。')+'</details></section>'
  });
  modal('比较方案',rows.join(''))
 },
 newPlan:()=>editPlan(),copyPlan:()=>editPlan(true),renamePlan:()=>editPlan(false,true),
 switchPlan:i=>{if(current.active===+i)return;requestPlanSwitch(current,+i,()=>mutate((p,t)=>{t.active=+i}))},
 planOptions:()=>modal(plan().title,(current.plans.length>1?menu('comparePlans','list','比较各套方案','查看时间、预计费用和返程余量'):'')+
   menu('renamePlan','edit','修改方案名称')+menu('copyPlan','copy','复制方案','保留路线，副本不含进度与实付')+menu('newPlan','add','再写一套方案')+
   (Number.isInteger(current.lockedPlan)?hint('已锁定，解锁后才能删除当前方案。'):current.plans.length>1?menu('dropPlan','trash','删除当前方案','','warn'):'')),
 dropPlan,
 addDay:()=>{check(plan().days.length<60,'每套方案最多 60 天');mutate(p=>p.days.push({start:'09:00',items:[]}),plan().departure?'返程提醒已移至新的一天':'已增加一天');actions.day(plan().days.length-1)},
 daySetup:()=>form('第 '+(dayIndex+1)+' 天',clockField('start','当天出发时间',day().start,true)+hint('调整出发时间后顺延所有活动，锁定的时刻会保留。')+
   (plan().days.length>1?btn('dropDay','删除这一天','minibtn warn','trash'):''),
   f=>mutate(p=>p.days[dayIndex].start=f.start)),
 dropDay:()=>{
   const ids=new Set(day().items.map(a=>a.id));
   check(!plan().entries.some(e=>e.day===dayIndex||ids.has(e.item)),'当天有关联账目，请先在账本里调整消费日期或关联行程。');
   confirmAction('删除第 '+(dayIndex+1)+' 天？',message('会删除当天 '+ids.size+' 项安排，后续日期将提前一天。',true),()=>mutate(p=>{
    p.days.splice(dayIndex,1);p.entries.forEach(e=>{if(e.day>dayIndex)e.day--})
   }),'确认删除',true);
 },
 train:()=>{
  const p=plan();
  form('返程时间倒推',txt('station','车站 / 机场',p.station,false)+two(clockField('departure','固定发车时间',p.departure),int('buffer','到站预留（分钟）',p.buffer,0,360))+
   hint('最后一段填写到站交通。到站目标 = 发车时间减去预留时间。清空发车时间可关闭提醒。'),
   f=>mutate(x=>Object.assign(x,{departure:f.departure,buffer:+f.buffer,station:f.station})));
 },
 add:()=>editStep(),edit:editStep,
 zoom:i=>modal(i===undefined?current.title:day().items[i].title,photoImg(i===undefined?current.cover:day().items[i].photo,'photoFrame')),
 addMode:()=>{
  const host=$('choices');check(host.children.length<12,'最多添加 12 种交通方式');
  const k=host.children.length;
  host.insertAdjacentHTML('beforeend',modeFields({mode:['公交','打车','租电动车','步行'][k]||'',duration:+$('fields').elements.duration.value,cost:+$('fields').elements.estimate.value}));
  host.lastElementChild.querySelector('input').focus();
 },
 finish:i=>mutate(p=>{const a=p.days[dayIndex].items[i];a.done=!a.done}),
 mode:(i,j)=>mutate(p=>p.days[dayIndex].items[i].selected=+j,'时间与预计费用已更新'),
 stepMore:i=>modal(day().items[i].title,(AI.enabled()?menu('aiRevise:'+i,'spark','AI 调整这一段'):'')+menu('lock:'+i,'lock','锁定或释放时间')+menu('move:'+i,'drag','移动和排序')+
    two(btn('adjust:'+i+':-15','减少 15 分','secondary'),btn('adjust:'+i+':15','增加 15 分','secondary'))+menu('dropStep:'+i,'trash','移除行程','实付金额将保留在账本中','warn')),
 adjust:(i,n)=>mutate(p=>{const a=p.days[dayIndex].items[i],v=a.options[a.selected]||a;v.duration=Math.max(0,Math.min(1440,v.duration+(+n)))}),
 lock:i=>{
   const a=day().items[i];
   form('锁定开始时间',clockField('lock','固定时刻',a.lock||time(T.schedule(day()).rows[i].start%1440))+hint('锁定后，前序行程若过长，会提示迟到风险。清空时间可跟随前一段。')+(a.lock?btn('unlock:'+i,'解除锁定','minibtn','lock'):''),
    f=>mutate(p=>p.days[dayIndex].items[i].lock=f.lock));
 },
 unlock:i=>mutate(p=>p.days[dayIndex].items[i].lock=''),
 dropStep:i=>confirmAction('移除行程？',message(day().items[i].title+' 将从日程移除，账本中的实付保留。'),()=>mutate(p=>{
  const id=p.days[dayIndex].items.splice(+i,1)[0].id;
  p.entries.forEach(e=>{if(e.item===id)e.item=''});
 }),'确认移除',true),
 move:i=>form('移动行程',two(btn('offset:'+i+':-1','上移一位','outline','',''+(+i===0?'disabled':'')),btn('offset:'+i+':1','下移一位','outline','',+i===day().items.length-1?'disabled':''))+
 select('dest','移至指定日期末尾',Object.fromEntries(plan().days.map((d,j)=>[j,'第 '+(j+1)+' 天 · '+dayName(current.start,j)])),dayIndex)+hint('已记账的消费日期不随行程移动。'),
 f=>{moveStep(+i,+f.dest,plan().days[f.dest].items.length);actions.day(f.dest)},'移至末尾'),
 offset:(i,n)=>moveStep(+i,dayIndex,+i+ +n)
});
function clearDrag(){
 if(!drag)return;
 cancelAnimationFrame(drag.raf);
 for(const node of drag.cards)node.classList.remove('moving','before','after');
 drag=null;
}
function updateDrag(){
 if(!drag)return;
 const {cards,y,from}=drag;
 if(y<68||y>innerHeight-90)window.scrollBy(0,y<68?-8:8);
 let dest=cards.findIndex(r=>{const b=r.getBoundingClientRect();return b.top+b.height/2>y});
 if(dest===-1)dest=cards.length;
 if(dest!==drag.dest){
  drag.dest=dest;cards.forEach(r=>r.classList.remove('before','after'));
  if(dest!==from&&dest!==from+1)(cards[dest]||cards.at(-1)).classList.add(dest<cards.length?'before':'after');
 }
 drag.raf=requestAnimationFrame(updateDrag);
}
ui.addEventListener('pointerdown',e=>{
 const handle=e.target.closest('.drag');if(!handle||!e.isPrimary||e.button!==0)return;
 const id=e.pointerId;
 handle.setPointerCapture(id);
 const card=handle.closest('.step');
 drag={from:+card.dataset.idx,cards:[...ui.querySelectorAll('.step')],y:e.clientY,origin:e.clientY,id,active:false};
});
ui.addEventListener('pointermove',e=>{
 if(!drag||drag.id!==e.pointerId)return;
 drag.y=e.clientY;
 if(!drag.active&&Math.abs(drag.y-drag.origin)>7){drag.active=true;drag.cards[drag.from].classList.add('moving');updateDrag()}
});
ui.addEventListener('pointerup',e=>{
 if(!drag||drag.id!==e.pointerId)return;
 const {active,from,dest}=drag;clearDrag();
 if(!active)return;
 const stop=e=>e.stopImmediatePropagation();
 document.addEventListener('click',stop,{capture:true,once:true});setTimeout(()=>document.removeEventListener('click',stop,true),250);
 try{if(dest!==from&&dest!==from+1)moveStep(from,dayIndex,dest>from?dest-1:dest)}catch(err){fail(err)}
});
ui.addEventListener('pointercancel',clearDrag);
window.addEventListener('blur',clearDrag);

