
;(()=>{
 if(!window.Native?.mobile)return;
 const island=typeof window.islandScreens==='function';
 // Actions are bound only to controls from the current, trusted local document.
 const ids=new WeakMap(), stack=[],photos=new Map();
 let next=0,controls=new Map(),controlsFor,problem='';
 function id(el){if(!ids.has(el))ids.set(el,String(++next));return ids.get(el)}
 const normalizeText=v=>String(v||'').replace(/\s+/g,' ').trim();
 const caption=el=>normalizeText(el?.textContent);
 const nodes=(root,sel)=>Array.from(root.querySelectorAll(sel));
 function push(el){
   const i=stack.indexOf(el);if(i!==-1)stack.splice(i,1);stack.push(el);
 }
 for(const el of nodes(document,'dialog[open]'))push(el);
 const proto=HTMLDialogElement.prototype,original=proto.showModal;
 proto.showModal=function(){
    const result=original.call(this);push(this);problem='';window.syncApp?.();return result;
 };
 function top(){
   for(let i=stack.length-1;i>=0;i--)if(!stack[i].isConnected||!stack[i].open)stack.splice(i,1);
   return stack.at(-1)||nodes(document,'dialog[open]').at(-1);
 }
 function register(el){const ref=id(el);controls.set(ref,el);return ref}
 function image(el){
   if(!el?.src?.startsWith('data:image/'))return;
   const key=el.id==='galleryPhoto'?'gallery'+caption(document.getElementById('galleryIndex'))+'_'+el.alt+'_'+el.src.length:id(el);
   photos.set(key,el.src);return {type:'photo',key:'modal:'+key,alt:el.alt||''};
 }
 window.panelPhoto=key=>key==='preview'?document.getElementById('imagePreview')?.getAttribute('src')||'':photos.get(key)||'';
 const titleOf=el=>el.querySelector('.sheethead h2,.dialog-head h2,.na-header #na-title')||el.querySelector('h2');
 const iconFor=el=>{
   const act=(el.dataset.a||el.id||'').split(':')[0];
   return ({copyPlan:'copy',renamePlan:'edit',export:'export',dropPlan:'trash',dropStep:'trash',dropDay:'trash',lock:'lock',unlock:'lock',
     move:'swap',saveHtml:'book',islandHTML:'book',saveJson:'export',saveZip:'folder',comparePlans:'compare',
     newPlan:'add',aiRevise:'spark',pickBackup:'import',undoBackup:'undo',saveBackup:'export'})[act]||'next';
 };
 const desc=el=>nodes(el,'small').map(caption).join(' · ');
 function button(el){
   const aria=el.getAttribute('aria-label')||'';
   const pic=el.querySelector('img');
   if(pic)return {...image(pic),action:register(el)};
   const detail=desc(el),txt=caption(el);
   const note=el.classList.contains('notice')&&el.querySelector('b');
   const label=note?caption(note):detail?txt.replace(detail,'').trim():txt||aria;
   const active=el.matches('[aria-pressed=true],.selected,.on');
   const danger=el.matches('.warn,.danger,.na-danger,#applyBackup,#deleteStep')||el.dataset.level==='danger';
   const strong=el.matches('.primary,.na-main,.live-finish,.finish-stop,#saveHtml,#submitExpense,#applyEnd');
   const line=el.matches('.linkrow,.dsModel,.notice,#liveList button')||detail.length>0;
   return {type:'button',label:label||aria||txt,hint:note?caption(el.querySelector('span')):detail,
     ref:register(el),active,toggle:el.matches('button[role=switch]'),danger,strong,line,pin:el.type==="submit"&&!!el.form,icon:iconFor(el),disabled:!!el.disabled,
     liveTime:caption(el.querySelector('time')),done:el.querySelector('use')?.getAttribute('href')?.includes('check')||false};
 }
 function field(el){
   const kind=el.tagName==='SELECT'?'select':el.type;
   const label=el.labels?.[0];
   let labelText=label?Array.from(label.childNodes).filter(n=>n!==el&&n.nodeName!=='SELECT'&&n.nodeName!=='INPUT'&&n.nodeName!=='TEXTAREA').map(caption).filter(Boolean).join('  '):'';
   if(!labelText)labelText=el.getAttribute('aria-label')||el.placeholder||'';
   if(kind==='range')labelText='额外延误';
   if(el.id==='amount'&&island)labelText='两人实付合计（元）';
   return {type:'field',ref:register(el),kind,label:labelText,value:el.value,readOnly:el.readOnly||el.disabled,
      min:el.min||'',max:el.max||'',step:el.step||'',required:!!el.required,limit:el.maxLength,checked:el.checked,
      hint:el.placeholder||'',options:kind==='select'?Array.from(el.options,o=>({value:o.value,title:o.text})):undefined};
 }
 const currencyRow=el=>({type:'value',label:caption(el.firstElementChild),value:caption(el.lastElementChild)});
 const textRow=(v,style='body')=>({type:'text',label:v,style});
 function blocks(parent,heading){
   let list=[];
   for(const el of parent.childNodes){
     if(el.nodeType===3){if(caption(el))list.push(textRow(caption(el)));continue}
     if(el.nodeType!==1||el===heading||el.hidden||el.style.display==='none'||el.matches('script,svg,style,.dialog-head,.sheethead,.na-header,[data-close-modal],#splitCancel,button[aria-label^="关闭"],button[aria-label^="收起"],input[type=file],input[type=hidden],label[for]'))continue;
     const text=caption(el);
     if((el.tagName==='BUTTON'&&text==='×')||el.id==='formTitle')continue;
     if(island&&el.matches('.na-ai-modes')){list.push({type:'aiQuickModes'});continue}
     if(el.matches('button,a')){
       if(el.id==='copyText'){list.push({type:'copy',label:'复制行程',value:document.getElementById('shareText').value});continue}
       if(el.tagName==='A'&&!el.download&&el.href.startsWith('https://')){
         list.push({type:'link',label:text||el.getAttribute('aria-label')||'查看详情',url:el.href});continue;
       }
       list.push(button(el));continue;
     }
     if(el.matches('input,textarea,select,label')){
       const e=el.matches('label')?el.querySelector('input,select,textarea'):el;
       if(e&&!e.hidden&&e.type!=='hidden'&&e.type!=='file')list.push(field(e));
       continue;
     }
     if(el.matches('img')){const pic=image(el);if(pic)list.push(pic);continue}
     if(el.matches('.heading')&&el.querySelector('.tag')){
       list.push(textRow(caption(el.querySelector('h2'))+'  ·  '+caption(el.querySelector('.tag')),'title'));continue;
     }
     if(el.matches('hr')){list.push({type:'rule'});continue;}
     if(el.matches('.moneyline,.na-line,.live-heading')&&el.children.length>1){list.push(currencyRow(el));continue;}
     if(el.matches('.stats')){for(const child of el.children)list.push(currencyRow(child));continue}
     if(el.matches('details')&&!el.closest('#islandReferences')){
       const summary=el.querySelector('summary');
       if(summary)list.push({type:'button',label:(el.open?'收起':'展开')+' · '+caption(summary),ref:register(summary)});
       if(el.open)list.push(...blocks(el,summary));continue;
     }
     if(el.matches('.na-block,section.card,.backup-summary')){
       list.push({type:'group',children:blocks(el,heading)});continue;
     }
     if(el.matches('.two,.segmented,.na-days,.na-actions,.na-chips,.live-controls,.live-adjust,.dialog-actions,.backup-tools,.stop-actions,.photo-controls,.keyBtns,.dialog-action,.form-actions')||
        (parent.id==='testReturn'&&el.querySelector('button')&&el.children.length===2&&el.firstElementChild.tagName==='BUTTON')){
       const entries=blocks(el,heading);
       if(entries.length>=2&&entries.length<=4&&entries.every(n=>['button','link','copy','text'].includes(n.type))){
          list.push({type:'row',children:entries});continue;
       }
       list.push(...entries);continue;
     }
     if(el.matches('form,fieldset,article,section,ul,li')||el.querySelector('button,a,select,input,textarea,details,img')||el.matches('.na-content,.inside,#liveBody,#liveList,#issuesList,#backupPreview,.stats')){
       list.push(...blocks(el,heading));continue;
     }
     if(!text)continue;
     if(el.matches('.tip,.notice,.na-hint,.row-conflict,#liveRisk,#formError,#backupInfo,.trialResult,#endImpact')){
       const warn=(el.matches('.trialResult')&&/超过|晚于/.test(text))||el.matches('.warn,.na-danger,.row-conflict,#formError,[data-level=warn],[data-level=danger]');
       list.push(textRow(text,warn?'warn':'note'));
     }else if(el.matches('h1,h2,h3,h4,summary,.na-heading,.na-title,.stop-time,.trialTime,strong'))list.push(textRow(text,'title'));
     else if(el.matches('.small,.hint,small,.muted,.na-small,.na-caption'))list.push(textRow(text,'muted'));
     else if(el.childElementCount>0&&el.matches('div')&&el.querySelector('p,div,h3,small,.trialTime')) list.push(...blocks(el,heading));
     else list.push(textRow(text));
   }
   return list;
 }
 window.readPanel=()=>{
   const el=top();
   controls.clear();photos.clear();
   if(controlsFor!==el)problem='';
   controlsFor=el;if(!el)return null;
   const typed=island?window.islandForm?.(el):window.travelForm?.(el);
   if(typed)return {...typed,uid:id(el)+':'+typed.kind,source:island?'island':'trip'};
   const heading=titleOf(el)|| (el.id==='testReturn'?el.querySelector('b'):null);
   const title=caption(heading)||el.getAttribute('aria-label')||'旅行手记';
   const uid=id(el)+':'+(el.id==='galleryDialog'?'gallery':title);
   const children=blocks(el,heading);
   if(problem)children.unshift(textRow(problem,'warn'));
   return {uid,kind:el.id||'panel',title,source:'panel',children};
 };
 window.panelAction=(action,payload={})=>{
   const dialog=top();
   if(!dialog||controlsFor!==dialog)return;
   const [,op,index]=action.split(':');
   if(op==='close'){
      if(island)dialog.close();else hide();
      return;
   }
   const chosen=controls.get(index);
   if(!chosen||!dialog.contains(chosen))return;
   problem='';
   for(const [key,value] of Object.entries(payload.values||{})){
      const e=controls.get(key);if(!e||!dialog.contains(e)||!e.matches('input,textarea,select')||e.readOnly||e.disabled||e.type==='file')continue;
      const check=e.type==='checkbox';
      const update=check?e.checked!==!!value:e.value!==String(value);
      if(!update)continue;
      if(check)e.checked=!!value;else e.value=String(value);
      e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));
   }
   if(op==='input')return;
   if(chosen.tagName==='SUMMARY'){chosen.parentElement.open=!chosen.parentElement.open;return;}
   const form=chosen.form;
   if(form&&chosen.type==='submit'){
      const invalid=Array.from(form.elements).find(e=>e.willValidate&&!e.validity.valid);
      if(invalid){
        const label=field(invalid).label;
        problem=invalid.validity.customError?invalid.validationMessage:(label?'请检查「'+label+'」':'请检查必填项和数字范围');
        window.Native.notice(problem);return;
      }
   }
   if(island&&chosen.id==='pickBackup'){window.Native.islandFile();return;}
   chosen.click();
   const invalid=form&&dialog.open&&Array.from(form.elements).find(e=>e.willValidate&&!e.validity.valid);
   if(invalid){problem=invalid.validationMessage;window.Native.notice(problem)}
 };
 // Asynchronous file reads, model replies and form errors can complete after the
 // initial action. Observe the active dialog only. No credential controls live here.
 const observer=new MutationObserver(records=>{
    if(records.some(r=>r.target.nodeType===1&&r.target.closest('dialog[open]')))window.syncApp?.();
 });
 observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['disabled','hidden','aria-pressed','src']});
})();
