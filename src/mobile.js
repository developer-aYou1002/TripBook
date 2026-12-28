
;(()=>{
 // The standalone guide still runs as an HTML document. Only an installed
 // Android host consumes these snapshots. Never put photos or credentials in them.
 const host=window.Native;
 if(!host?.mobile||window.libraryError)return;
 const sea=typeof window.islandScreens==='function';
 const css=document.createElement('style');
 css.textContent=`
 html.tbActive,html.tbActive body{background:transparent!important}
 html.tbActive body{visibility:hidden!important}
 html.tbActive body dialog[open],html.tbActive body dialog[open]::backdrop{visibility:visible!important}
 html.tbActive #screen{display:none!important}
 html.tbMobile,html.tbMobile body{--ink:#132e42;--pine:#153650;--teal:#1764ef;--line:#e3e9f0;--paper:#f5f7f9;--faint:#e8f1ff;--serif:sans-serif;--muted:#63758a;--coral:#e76634;font-family:sans-serif}
 html.tbMobile:not(.tbActive),html.tbMobile:not(.tbActive) body{background:#f5f7f9!important}
 html.tbMobile .desktop-bar,html.tbMobile .dock,html.tbMobile .foot{display:none!important}
 html.tbMobile .journal .wrap{width:calc(100% - 30px)}
 html.tbMobile .journal .edit-hud{background:#f5f7f9}
 html.tbMobile .journal :is(h1,h2,h3,h4,.short-title){font-family:sans-serif;letter-spacing:0}
 html.tbMobile .journal .short-title{font-size:20px;font-weight:700}
 html.tbMobile dialog[open]{border-radius:24px 24px 0 0;border:none;box-shadow:none}
 html.tbMobile body.journal dialog[open]{border-radius:21px}
 html.tbMobile dialog::backdrop{background:#0d203983;backdrop-filter:none}
 html.tbMobile dialog :is(.dsModel.selected,.tip:not(.warn),.icon){background:#e8f1ff!important;color:#154787}
 html.tbMobile dialog :is(input,textarea,select):focus-visible{outline:2px solid #1764ef}
 html.tbMobile .sheethead{background:white;border-bottom:1px solid #e3e9f0}
 html.tbMobile .sheethead h2{font-size:18px}
 html.tbMobile dialog :is(input:not([type=checkbox],[type=radio],[type=range]),select,textarea){border-color:#d9e3ed;border-radius:12px;background-color:#f5f7f9}
 html.tbMobile dialog :is(input,textarea,select):focus{outline-color:#1764ef}
 html.tbMobile dialog button.primary{color:white;background:#1764ef;border-radius:14px}
 html.tbMobile dialog .secondary{background:#e8f1ff;color:#1764ef}
 html.tbMobile dialog .inside{padding-bottom:22px}
 html.tbMobile dialog button:focus{outline:none}
 html.tbMobile dialog button:focus-visible{outline:2px solid #1764ef;outline-offset:1px}
 html.tbMobile body.journal{padding-bottom:12px;--bottom:6px}
 html.tbMobile .journal button:is(.btn,.filled,.solid){border-radius:13px}
 html.tbMobile .journal .manage-bar{border-radius:16px}
 html.tbMobile .journal button:not(.icon):not(.active):not([aria-pressed=true]){font-family:sans-serif}
 `;
 document.head.appendChild(css);
 const html=document.documentElement;
 function libraryData(){
   const now=new Date(),today=T.iso(new Date(now.getTime()-now.getTimezoneOffset()*60000));
   let plans=0,total=0,records=0;
   const rows=portfolio().map(t=>{
     const s=stats(t),nanao=t.kind==='nanao',days=Math.round((Date.parse(t.start)-Date.parse(today))/86400000);
     const state=t.archived?'已归档':days>0?days+' 天后出发':days> -s.days?'旅行中':'已结束';
     plans+=s.plans;total+=s.actual;records+=s.count;
     return {id:t.id,title:t.title,cover:!!t.cover,modified:t.modified,origin:t.origin,destination:t.destination,archived:t.archived,nanao,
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
       if(detail&&!advanced&&!data.compact){
         data.detail=detail();data.web=false;
       }
       if(advanced)data.advanced=true;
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
     const modal=!!document.querySelector('dialog[open]');
     const state=JSON.stringify({name,key,modal,web:!!data.web,data});
     if(state===previous)return;
     html.classList.add('tbMobile');
     html.classList.toggle('tbActive',!data.web);
     host.mobile(state);previous=state;
   }catch(e){
     html.classList.remove('tbMobile','tbActive');previous='';
     host.mobile('{"name":"fallback"}');
   }
 }
 window.syncApp=()=>{if(!queued){queued=true;Promise.resolve().then(draw)}};
 window.mobilePhoto=key=>{
   const [type,id]=key.split(':');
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
     if(action==='sysBack')return window.tripBack();
     if(sea){
       if(action==='is:exit')return IslandHost.exit();
       if(action==='is:advanced'){
         advanced=window.islandScreens().page;window.scrollTo(0,0);return;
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
        put(t);archive=false;return goTrip(t.id);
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
   const original=showSnack;
   showSnack=function(message,...rest){if(html.classList.contains('tbActive')){if(rest[0]&&host.showUndo)host.showUndo(String(message));else host.notice(String(message));return}return original(message,...rest)};
 }
 window.syncApp();
})();
