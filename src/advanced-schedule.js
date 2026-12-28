// Android's dense ordering screen reads the same schedule snapshots as the daily
// cards. The two return routes keep independent orders and deletion histories.
;(() => {
  const groupIndex = group => [...plan().days,'return'].indexOf(group);
  function line(r) {
    const meta = itemMeta(r.key), card = cards.get(r.key);
    const fee = transit.fare(r.key) || nearCost[r.key];
    const item = fee && itemFor(fee);
    const place = card?.querySelector('[data-map]');
    const wait = r.wait ? (r.terminal?'机动 ':'等候 ')+r.wait+' 分' : '';
    const lock = r.lock !== undefined ? (r.fixed?'发车 ':'锁定 ')+showTime(r.lock)
      : r.override ? '最早 '+r.override : '';
    return {
      id:r.key,title:r.title,when:showPeriod(r.start,r.end),
      minutes:r.end-r.start, min:r.key==='ride-0'?1:0,auto:!!meta.leisure && editFor(r.key).duration===undefined,
      fixed:r.fixed,terminal:r.terminal,done:isDone(r.key),lock,wait,
      late:r.conflict||0, mode:transit.has(r.key)?({bus:'公交',bike:'电动车',taxi:'打车'})[transit.mode(r.key)]:'',
      price:item?money(expectedFor(item)):'', place:place&&!place.hidden?place.dataset.map:'',
      note:editFor(r.key).note ?? (meta.custom?meta.note:'')
    };
  }
  window.advancedSchedule = group => {
    const i=groupIndex(group);
    if(i<0) throw Error('当前行程已切换');
    const {groups,problems,forecast:f}=scenario(), rows=groups[i];
    const selected=routeKey(group),removed=scheduleState().removed;
    const restore=removed?.group===group && (removed.list||group)===selected ? removed.title : '';
    const valid=!f.incomplete && f.rows.some(r=>r.duration>0);
    const start=rows[0]?.start,end=rows.at(-1)?.end;
    const range=rows.length?showPeriod(start,end):'尚未安排';
    const slack=rows.reduce((n,r)=>n+(r.wait||0),0);
    const wait=slack?' · 空档 '+slack+' 分':'';
    const first=problems.find(p=>p.key&&groupOf(p.key)===group)||problems[0];
    const info=i===0?'去程 '+scheduleState().out+' 发车 · '+scheduleState().in+' 抵达'
      : valid?'返程 '+showTime(f.departure)+' 发车 · '+showTime(f.arrival)+' 到站'
      :'返程交通不完整，请先核对';
    const [paid,budget]=categories.map(groupTotals).reduce(([a,b],[x,y])=>[a+x,b+y],[0,0]);
    return {
      group,token:model.active+'-'+selected,part:i,range,info,
      route:i===2?rideName():partName[i],
      summary:rows.length+' 段 · 已完成 '+rows.filter(r=>isDone(r.key)).length+wait,
      total:money(budget),paid:money(paid),ai:i<2&&!!byId('na-edit'),
      rideWarning:i>0&&byCar()&&!confirmed()?'约车未确认，按公交 '+showTime(Math.max(0,busFallback(f.target)))+' 候车。':'',
      problem:first?first.title+(problems.length>1?' 等 '+problems.length+' 处提醒':''):'',
      danger:levelOf(problems)==='danger',restore,undo:!byId('undoChange').disabled,redo:!byId('redoChange').disabled,
      steps:rows.map(line)
    };
  };
  window.advancedAction = (action,payload={}) => {
    const [,token,verb,id,target,after]=action.split(':');
    const group=document.body.dataset.page, i=groupIndex(group);
    if(i<0 || token!==model.active+'-'+routeKey(group))return;
    const order=groupOrder(group);
    if(id&&!order.includes(id))return;
    const row=id&&findRow(id);
    if(id&&!row)return;
    const editable=row&&!row.fixed&&!row.terminal;
    switch(verb){
      case 'move':
        if(editable&&order.includes(target)&&id!==target){
          const slot=order.filter(k=>k!==id);
          slot.splice(slot.indexOf(target)+Number(after==='1'&&!itemMeta(target).terminal),0,id);
          if(slot.some((k,j)=>order[j]!==k)){
            resetConfirmation();
            moveItem(id,target,after==='1');
          }
        }
        break;
      case 'restore': {
        const r=scheduleState().removed;
        if(r?.group===group&&(r.list||group)===routeKey(group)&&!order.includes(r.key)){
          resetConfirmation();undoStep(group);
        }
        break;
      }
      case 'less':
      case 'more':
        if(editable){
          resetConfirmation();
          liveAdjust(row,verb==='less' ? -15 : 15);
        }
        break;
      case 'end': if(editable)openEndTime(row);break;
      case 'edit': if(row)openSchedule(id);break;
      case 'done': cards.get(id)?.querySelector('.step-done')?.click();break;
      case 'add': openNew(group);break;
      case 'transit': transit.open(i,id);break;
      case 'bill': if(row)quickExpense(id);break;
      case 'issues': window.returnAction('ret:issues');break;
    }
    window.syncApp?.();
  };
})();
