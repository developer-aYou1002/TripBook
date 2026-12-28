// Project live island controls into Android. Writes travel through the same
// validators, event handlers, expense totals and undo history as offline copies.
;(()=>{
  const text=e=>e?.textContent.trim()||'';
  const val=id=>byId(id).value;
  const get=id=>text(byId(id));
  const pressed=e=>e.getAttribute('aria-pressed')==='true';
  const time=s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  const submit=form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
  const fail=msg=>{throw Error(msg)};
  let session=0,focus='';
  const dialogFor={schedule:'scheduleDialog',ticket:'ticketDialog',transit:'transitSheet'};
  const snapshots=new WeakMap();
  function token(d){
    if(!snapshots.has(d)){
      snapshots.set(d,++session);
      d.addEventListener('close',()=>{
        snapshots.delete(d);
        if(d.id==='transitSheet')focus='';
      },{once:true});
    }
    return snapshots.get(d);
  }
  const open=transit.open;
  transit.open=(part,key)=>{focus=key||'';return open(part,key)};
  function schedule(){
    const row=openedStep&&findRow(openedStep),items=groupOrder(openedGroup),idx=items.indexOf(openedStep);
    const impact=byId('impact'),insert=!byId('whereWrap').hidden;
    const suggested=text(impact.querySelector('b')).match(/\d{2}:\d{2}/)?.[0];
    return {
      title:row?'编辑行程':'新增行程',current:get('editCurrent'),
      name:val('activityTitle'),memo:val('activityNote'),mode:val('editMode'),clock:val('editEarliest'),
      at:val('whereInsert'),places:insert?Array.from(byId('whereInsert').options,o=>o.text):[],
      minutes:val('editDuration'),min:+byId('editDuration').min,
      suggestion:suggested||(row?showTime(row.start%1440):'09:00'),
      reset:!byId('resetStep').hidden,remove:!byId('deleteStep').hidden,
      canUp:idx>0,canDown:idx>=0&&idx<items.length-1&&!itemMeta(items[idx+1]).terminal,
      impact:text(impact.querySelector('b'))||text(impact),explain:text(impact.querySelector('div')),
      level:impact.dataset.level
    };
  }
  function tickets(){
    return {title:'车票时间',out:val('outboundStart'),end:val('outboundEnd'),back:val('returnTicket')};
  }
  function transport(dialog){
    const nodes=Array.from(dialog.querySelector('.transit-content').children);
    const parts=Array.from(dialog.querySelectorAll('[data-part]'));
    const rows=nodes.map(node=>{
      if(node.classList.contains('detour-choice')){
        return {type:'route',options:Array.from(node.children,b=>({label:text(b),selected:pressed(b)}))};
      }
      if(node.dataset.block){
        const [minutes,price]=node.querySelectorAll('.leg-editor input');
        return {type:'leg',key:node.dataset.block,name:text(node.querySelector('h3')),period:text(node.querySelector('time')),
          detail:text(node.querySelector('.travel-detail')),alert:text(node.querySelector('.travel-warning')),
          minutes:minutes.value,price:price.value,
          options:Array.from(node.querySelectorAll('[data-mode]'),b=>({
            name:text(b.querySelector('b')),detail:text(b.querySelector('small')),value:b.dataset.mode,
            selected:pressed(b),disabled:b.disabled
          }))};
      }
      if(node.matches('.transport-block')){
        return {type:'direct',name:text(node.querySelector('h3')),detail:text(node.querySelector('.travel-detail'))};
      }
      if(node.matches('.leg-reset'))return {type:'reset',label:text(node)};
      return {type:node.matches('.via-stop')?'via':'note',label:text(node)};
    });
    const read=selector=>text(dialog.querySelector(selector));
    return {
      title:'分段交通',part:parts.findIndex(pressed),tabs:parts.map(text),rows,focus,
      total:read('.transport-sum b'),change:read('.transport-sum span'),
      impact:read('.transport-impact'),warning:read('.transit-total .travel-warning')
    };
  }
  window.islandForm=d=>{
    if(!d||!d.open)return null;
    const kind=Object.keys(dialogFor).find(k=>d.id===dialogFor[k]);
    if(!kind)return null;
    return {kind,session:token(d),...({schedule,ticket:tickets,transit:transport}[kind])(d)};
  };
  function edit(op,v){
    if(op==='reset'||op==='delete'){
      const b=byId(op==='delete'?'deleteStep':'resetStep');
      if(!b.hidden&&openedStep)b.click();
      return;
    }
    const title=String(v.name||'').slice(0,44),memo=String(v.memo||'').slice(0,100);
    byId('activityTitle').value=title;
    byId('activityNote').value=memo;
    byId('activityTitle').setCustomValidity('');
    if(!openedStep&&Number.isInteger(+v.at)&&+v.at>=0&&+v.at<byId('whereInsert').options.length)byId('whereInsert').value=String(v.at);
    if(!['auto','earliest','lock'].includes(v.mode))return fail('请重新选择开始时间规则');
    byId('editMode').value=v.mode;
    byId('editEarliest').value=time(v.clock)?v.clock:'';
    byId('editDuration').value=String(v.minutes);
    modeField();
    if(op==='up'||op==='down'){
      if(openedStep&&!byId('moveActions').hidden)byId('moveActions').querySelector('[data-move="'+(op==='up'?'-1':'1')+'"]').click();
      return;
    }
    previewSchedule();
    if(op!=='save')return;
    if(!title.trim())return fail('请填写行程名称');
    if(v.mode!=='auto'&&!time(v.clock))return fail('请选择开始时间');
    if(!byId('editDuration').validity.valid)return fail('请填写有效的分钟数');
    submit(byId('scheduleForm'));
  }
  function saveTicket(v){
    if(!time(v.out)||!time(v.end)||!time(v.back))return fail('请核对车票时间');
    if(v.end<=v.out)return fail('到达时间须晚于发车时间');
    if(v.back<'16:00')return fail('返程发车时间须在 16:00 至 23:59 之间');
    byId('outboundStart').value=v.out;
    byId('outboundEnd').value=v.end;
    byId('outboundEnd').setCustomValidity('');
    byId('returnTicket').value=v.back;
    submit(byId('ticketForm'));
  }
  function travel(d,op,key,value,v){
    const block=Array.from(d.querySelectorAll('[data-block]')).find(b=>b.dataset.block===key);
    if(op==='close')return d.close();
    if(op==='part'){focus='';return d.querySelectorAll('[data-part]')[+key]?.click()}
    if(op==='route'){focus='';return d.querySelectorAll('.detour-choice button')[+key]?.click()}
    if(op==='direct')return d.querySelector('.transport-block > .leg-save')?.click();
    if(op==='bus'){focus='';return d.querySelector('.transit-content > .leg-reset')?.click()}
    if(!block)return;
    focus=key;
    if(op==='mode')return Array.from(block.querySelectorAll('[data-mode]')).find(b=>b.dataset.mode===value&&!b.disabled)?.click();
    if(op==='default')return block.querySelector('.leg-reset').click();
    if(op==='quote'){
      if(!/^\d{1,3}$/.test(v.minutes)||+v.minutes<1||+v.minutes>600)return fail('用时须为 1–600 分钟');
      if(!/^\d{1,7}(\.\d{1,2})?$/.test(v.price)||+v.price>9999999)return fail('请填写正确的全员报价，最多两位小数');
      const [duration,price]=block.querySelectorAll('.leg-editor input');
      duration.value=v.minutes;price.value=v.price;
      submit(block.querySelector('form'));
      showSnack('已更新用时和报价');
    }
  }
  window.islandFormAction=(action,v={})=>{
    const [,kind,op,key,value]=String(action).split(':');
    const d=byId(dialogFor[kind]);
    if(!d?.open||(v.session!=null&&v.session!==token(d)))return;
    try{
      if(kind==='schedule')edit(op,v);
      else if(kind==='ticket'&&op==='save')saveTicket(v);
      else if(kind==='transit')travel(d,op,key,value,v);
    }finally{window.syncApp?.()}
  };
})();
