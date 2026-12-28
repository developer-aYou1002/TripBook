// Native forms own the draft while open. Submit through the same validators,
// scheduling engine, ledger and SQLite transaction as the standalone editor.
;(()=>{
  const types={'编辑旅行':'tfTrip','添加行程':'tfStep','编辑行程':'tfStep','记一笔':'tfBill','修改账目':'tfBill'};
  const sessions=new WeakMap();
  // A numeric keypad may leave a trailing decimal separator. HTML number
  // inputs clear values such as “12.”, so normalise before the draft crosses.
  const numeric=value=>String(value).trim().replace(/^(\d+)\.$/,'$1').replace(/^\.(\d+)$/,'0.$1');
  let serial=0,photoRevision=0;
  function session(f){
    if(!sessions.has(f)){
      const record={id:++serial,previous:'',photoRevision:++photoRevision};
      sessions.set(f,record);
      const refresh=()=>{if(f===$('fields'))window.syncApp?.()};
      const preview=f.querySelector('#imagePreview');
      if(preview)new MutationObserver(refresh).observe(preview,{attributes:true,attributeFilter:['src','hidden']});
      const error=$('formError');
      if(error)new MutationObserver(refresh).observe(error,{childList:true,characterData:true,subtree:true});
    }
    return sessions.get(f);
  }

  window.travelForm=dialog=>{
    const f=dialog?.querySelector('#fields'),title=dialog?.querySelector('.sheethead h2')?.textContent.trim();
    if(!f||!Object.hasOwn(types,title))return null;
    const values={},options={},token=session(f);
    for(const input of f.querySelectorAll('[name]')){
      if(input.name==='image')continue;
      values[input.name]=input.type==='checkbox'?input.checked:input.value;
      if(input.tagName==='SELECT')options[input.name]=Array.from(input.options,o=>({id:o.value,label:o.textContent}));
    }
    const image=f.elements.namedItem('image')?.value||'';
    if(token.previous!==image){token.previous=image;token.photoRevision=++photoRevision}
    const modes=Array.from(f.querySelectorAll('#choices .transportLine'),row=>{
      const [mode,duration,cost]=Array.from(row.querySelectorAll('input'),el=>el.value);
      return {mode,duration,cost,selected:!!row.dataset.chosen};
    });
    return {
      kind:types[title],title,formToken:token.id,values,options,modes,
      photo:!!image,photoRevision:token.photoRevision,
      help:f.querySelector('.hint,.tip')?.textContent||'',
      locked:types[title]==='tfTrip'&&!f.elements.namedItem('start'),
      linked:!!values.item,linkText:f.querySelector('#billEstimate')?.textContent||'',
      canDelete:!!f.querySelector('[data-a^="billRemove:"]'),
      save:f.querySelector('button[type=submit]').textContent,error:$('formError')?.textContent||''
    };
  };

  const receive=window.onNative;
  window.onNative=(event,data)=>{
    if(event.startsWith('photo/')){
      const form=$('fields');
      if(form&&sheet.open&&sessions.get(form)?.id===+event.slice(6)&&data.startsWith('data:image/jpeg;base64,')){
        setPic(data);window.syncApp?.();
      }
    }else receive(event,data);
  };
  window.travelFormAction=(action,payload={})=>{
    const f=$('fields');
    if(!f||!sheet.open||payload.formToken!==sessions.get(f)?.id)return;
    const name=action.slice(3);
    try{
      if(name==='delete'){f.querySelector('[data-a^="billRemove:"]')?.click();return}
      const error=$('formError');if(error)error.textContent='';
      const values=payload.values||{};
      for(const input of f.querySelectorAll('[name]')){
        if(input.name==='image'||!Object.hasOwn(values,input.name))continue;
        if(input.type==='checkbox')input.checked=values[input.name]===true;
        else input.value=input.type==='number'?numeric(values[input.name]):String(values[input.name]);
      }
      const choices=f.querySelector('#choices');
      if(choices){
        const modes=payload.modes||[];
        check(Array.isArray(modes)&&modes.length<=12,'最多添加 12 种交通方式');
        choices.innerHTML=modes.map((o,i)=>modeFields({...o,cost:numeric(o.cost)},i===payload.selected)).join('');
      }
      switch(name){
        case 'photo':window.Native.choosePhoto(sessions.get(f).id);break;
        case 'removePhoto':actions.noPhoto();break;
        case 'link':f.elements.namedItem('item')?.dispatchEvent(new Event('change'));break;
        case 'save':{
          check(f.elements.namedItem('title').value.trim(),'请填写名称');
          check(f.checkValidity(),'请检查名称、金额、日期和用时');
          if(typeof f.requestSubmit==='function')f.requestSubmit();
          else f.querySelector('button[type=submit]').click();
          break;
        }
      }
    }catch(err){fail(err)}
    finally{window.syncApp?.()}
  };
})();
