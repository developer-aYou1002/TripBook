
;(()=>{
 // The standalone guide still runs as an HTML document. Only an installed
 // Android host consumes these snapshots. Never put photos or credentials in them.
 const host=window.Native;
 if(!host?.mobile)return;
 const sea=typeof window.islandScreens==='function';
 function libraryData(){
   const now=new Date(),today=T.iso(new Date(now.getTime()-now.getTimezoneOffset()*60000));
   let plans=0,total=0,records=0;
   const rows=portfolio().filter(t=>page!=='totals'||!(t.archived&&t.syncCopy)).map(t=>{
     const s=stats(t),nanao=t.kind==='nanao',days=Math.round((Date.parse(t.start)-Date.parse(today))/86400000);
     const state=t.archived?'已归档':days>0?days+' 天后出发':days> -s.days?'旅行中':'已结束';
     if(!(t.archived&&t.syncCopy)){plans+=s.plans;total+=s.actual;records+=s.count;}
     return {...T.planView(t),id:t.id,title:t.title,cover:!!t.cover,modified:t.modified,origin:t.origin,destination:t.destination,archived:t.archived,nanao,
       state,people:t.people,days:s.days,plans:s.plans,date:showDate(t,s.days),actual:fmt(s.actual),cents:s.actual,count:s.count,
       plan:nanao?'方案 '+(t.data?.active||'B'):t.plans[t.active].title};
   });
   const extra=page==='files'?{folder:N.folder()||'',failed:N.backupFailed(),backup:N.lastBackup()||'',
     hasKey:DS.hasKey(),model:DS.choices[DS.model()]}:{};
   return {rows,plans,records,total:fmt(total),cents:total,archive,hasIsland:allTrips.has('nanao'),...extra};
 }
 let queued=false,previous='',advanced='';
 function draw(){
   queued=false;
   try{
     let name,data,key;
     if(sea){
       data=window.islandScreens();name=data.page;
       if(!name)return;
       if(advanced!==name)advanced='';
       const detail={islandReturn:window.nativeReturn,islandBudget:window.nativeLedger,islandChecklist:window.nativeChecklist}[name];
       if((name==='islandDay'&&data.compact)||(name==='islandReturn'&&advanced)){
         data.advanced=true;data.detail=window.advancedSchedule(data.current);
       }else if(detail)data.detail=detail();
       delete data.web;
       key=[name,data.active,data.day,data.compact,advanced,data.detail?.tab||''].join('/');
     }else{
       name=page;
       if(['home','totals','files'].includes(name)){
         data=libraryData();key=name+(name==='home'&&archive?'/archive':'');
       }else if(name==='ai'){
         data=window.plannerScreens();key=name+'/'+data.key;
       }else{
         data=window.tripScreens(name);data.modified=current.modified;
         key=[name,current.id,current.active,name==='day'?dayIndex:'',data.tab||''].join('/');
       }
     }
     const panel=window.readPanel();
     if(window.libraryError&&!panel){name='recovery';key='recovery';data={}}
     const state=JSON.stringify({name,key,panel,data});
     if(state===previous)return;
     host.mobile(state);previous=state;
   }catch(e){
     previous='';
     host.mobile('{"name":"recovery","key":"recovery","data":{}}');
   }
 }
 window.refreshApp=()=>{previous="";window.syncApp()};
 window.syncApp=()=>{if(!queued){queued=true;Promise.resolve().then(draw)}};
 window.mobilePhoto=key=>{
   const [type,id]=key.split(':');
   if(type==='modal')return window.panelPhoto(key.slice(6));
   if(sea)return window.islandPhoto(id);
   if(type==='pic')return pics[+id]||'';
   if(type==='cover')return allTrips.get(id)?.cover||'';
   if(type==='item'&&current){
     for(const d of plan().days){const item=d.items.find(a=>a.id===id);if(item)return item.photo||''}
   }
   return '';
 };
 window.mobileAction=(action,v={})=>{
   try{
     if(action==='findBills')return window.findBills(v);
     if(action.startsWith('nx:'))return window.panelAction(action,v);
     if(action==='sysBack')return document.querySelector('dialog[open]')?window.panelAction('nx:close'):window.tripBack();
     if(action.startsWith('tf:')&&!sea)return window.travelFormAction(action,v);
     if(action.startsWith('if:')&&sea)return window.islandFormAction(action,v);
     if(action.startsWith('adv:')&&sea)return window.advancedAction(action,v);
     if(sea){
       if(action==='is:exit')return IslandHost.exit();
       if(action==='is:advanced'){
         advanced='islandReturn';return;
       }
       if(action.startsWith('ret:'))return window.returnAction(action,v);
       if(action.startsWith('il:'))return window.islandLedgerAction(action,v);
       if(action.startsWith('ic:'))return window.islandChecklistAction(action,v);
       if(/^is:(top|day1|day2|budget|return|check|checklist)$/.test(action))advanced='';
       return window.islandAction(action)
     }
     if(action.startsWith('ps:'))return window.plannerAction(action,v);
     if(action==='createNative'){
        const t=normalize({title:v.title,origin:v.origin,destination:v.destination,start:v.start,people:+v.people,budget:+v.budget,plans:[T.emptyPlan(+v.count)]});
        put(t);if(v.cloud===true&&host.newCloudTrip)host.newCloudTrip(t.id);archive=false;return goTrip(t.id);
     }
     const [verb,...args]=action.split(':');
     if(Object.hasOwn(actions,verb))actions[verb](...args);
   }catch(error){if(sea)host.notice(error.message||'请重试');else fail(error)}
   finally{if(action!=='ps:sync')window.syncApp()}
 };
 new MutationObserver(window.syncApp).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
 if(sea){
   new MutationObserver(window.syncApp).observe(document.body,{attributes:true,attributeFilter:['class','data-page']});
   document.addEventListener('click',()=>setTimeout(window.syncApp,15),true);
   document.addEventListener('change',()=>setTimeout(window.syncApp,15),true);
   const back=window.tripBack;
   window.tripBack=()=>{
      if(advanced&&!document.querySelector('dialog[open]')&&!document.body.classList.contains('compact')){
        advanced='';window.syncApp();return;
      }
      back();window.syncApp();
   };
   showSnack=function(message,undo=false){if(undo&&host.showUndo)host.showUndo(String(message));else host.notice(String(message))};
 }
 window.syncApp();
})();
