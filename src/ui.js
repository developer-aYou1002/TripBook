
const $=id=>document.getElementById(id), ui=$('screen'),sheet=$('sheet'),N=StoragePort.bridge;
const {dollar,fmt,unique,plus,time,dayName,stats,analyze,check,normalize,category}=T;
const text=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const diagram={
  spark:'M10 3c1 6 2 8 8 9-6 1-7 3-8 9-1-6-2-8-8-9 6-1 7-3 8-9ZM19 2v6m-3-3h6m-2 11v4m-2-2h4',
  setup:'M3 6h7m4 0h7M3 12h12m4 0h2M3 18h3m4 0h11M14 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0m5 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0m-9 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  compare:'M4 21v-7h4v7zM10 21V4h4v17zM16 21V9h4v12z',
  trips:'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v15m6-12v15',
  add:'M12 5v14M5 12h14', arrow:'M4 12h16m-7-7 7 7-7 7',back:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',
  import:'M12 2v14m-5-5 5 5 5-5M3 15v4q0 2 2 2h14q2 0 2-2v-4',
  export:'M12 16V2M7 7l5-5 5 5M3 15v4q0 2 2 2h14q2 0 2-2v-4',
  wallet:'M20 7H5a2 2 0 0 1-.5-4L18 2v5M3 5v14a2 2 0 0 0 2 2h15V7M21 11h-5a2 2 0 0 0 0 5h5z',
  folder:'M3 6q0-2 2-2h5l2 3h8q1 0 1 2v9q0 2-2 2H5q-2 0-2-2zM4 10h16',
  calendar:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 14h2m4 0h2m-8 3h2',
  pin:'M19 10q0 5-7 12Q5 15 5 10a7 7 0 1 1 14 0ZM14.4 10a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 1 1 4.8 0',
  more:'M5 12h.05M12 12h.05M19 12h.05',close:'M5 5l14 14M19 5 5 19',
  edit:'M5 15L17 3l4 4L9 19l-5 1zM14 6l4 4M3 22h18',check:'m4 12 5 5L20 6',list:'M10 6h11M10 12h11m-11 6h11M3 5l1 1 2-2M3 11l1 1 2-2M3 17l1 1 2-2',
  copy:'M8 9h12v12H8zM16 5V3H4v14h1',lock:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3M12 14v3',
  archive:'M3 4h18v4H3zM5 8v12h14V8M10 12h4',trash:'M4 6h16M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7m4-7v7',
  undo:'M3 11l6-6M3 11l6 6M3 11h11a6 6 0 0 1 6 6v2',drag:'M7 6h.01M7 12h.01M7 18h.01M15 6h.01M15 12h.01M15 18h.01',
  time:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  home:'M3 11l9-8 9 8M5 10v11h5v-7h4v7h5V10',info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v6m0-10h.1',
  camera:'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0'
};
const icon=n=>n?`<svg height="20" width="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${['drag','more'].includes(n)?3.5:1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${diagram[n]||''}"/></svg>`:'';
const mark=`<span class="mark"><svg viewBox="0 0 32 30" fill="none"><path d="M8 13a8 8 0 0 1 16 0" stroke="#e27b44" stroke-width="3"/><path d="M2 17q5-4 10 0t9 0 9 0M2 24q5-4 10 0t9 0 9 0" stroke="#1764ef" stroke-width="2.8" stroke-linecap="round"/></svg>旅行手记</span>`;
const btn=(a,s,c='',i='',attr='')=>`<button type="button" class="${c}" data-a="${a}" ${attr}>${icon(i)}${text(s)}</button>`;
const ib=(a,i,label,c='icon')=>btn(a,'',c,i,`aria-label="${text(label)}"`);
const menu=(a,i,s,tip='',cls='')=>`<button type="button" class="linkrow ${cls}" data-a="${a}">${icon(i)}<span>${text(s)}${tip?'<small>'+text(tip)+'</small>':''}</span>${icon('next')}</button>`;
const statsRow=rows=>'<div class="stats">'+rows.map(([l,v])=>`<div><small>${text(l)}</small><strong class="num">${text(v)}</strong></div>`).join('')+'</div>';
const heading=(title,actions='')=>`<div class="heading"><h2>${text(title)}</h2>${actions}</div>`;
const dock=links=>'<nav class="bottom">'+links.map(([a,i,l])=>`<button type="button" class="${page===a?'on':''}" data-a="${a}"><span>${icon(i)}</span>${l}</button>`).join('')+'</nav>';
const field=(name,label,v='',type='text',attrs='')=>`<label>${text(label)}<input name="${name}" type="${type}" value="${text(v)}" ${attrs}></label>`;
const select=(k,title,opts,v)=>`<label>${text(title)}<select name="${k}">${Object.entries(opts).map(([id,n])=>`<option value="${text(id)}" ${String(v)===id?'selected':''}>${text(n)}</option>`).join('')}</select></label>`;
const area=(k,l,v)=>`<label>${l}<textarea maxlength="500" name="${k}" rows="3">${text(v)}</textarea></label>`;
const amount=(k,l,v,positive=false)=>field(k,l,v,'number','inputmode="decimal" min="'+(positive?'.01':'0')+'" max="9999999" step=".01" required');
const int=(k,l,v,lo,hi)=>field(k,l,v,'number',`min="${lo}" max="${hi}" step="1" inputmode="numeric" required`);
const txt=(k,l,v='',must=true)=>field(k,l,v,'text','maxlength="60" '+(must?'required':''));
const clockField=(k,l,v,must=false)=>field(k,l,v,'time',must?'required':'');
const two=(a,b)=>`<div class="two">${a}${b}</div>`;
const hint=s=>`<p class="hint">${text(s)}</p>`;
const message=(s,warning=false)=>`<div class="tip ${warning?'warn':''}">${text(s)}</div>`;
const badge=(s,i)=>`<span class="tag">${icon(i)}${text(s)}</span>`;
const moneyline=(a,b)=>`<div class="moneyline"><span>${text(a)}</span><strong>${text(b)}</strong></div>`;
const empty=(a,b,c='')=>`<div class="empty"><h3>${text(a)}</h3><p class="hint">${text(b)}</p>${c}</div>`;
const showDate=(t,n)=>t.start.replaceAll('-','.')+(n>1?' — '+(plus(t.start,n-1).slice(0,4)===t.start.slice(0,4)?dayName(t.start,n-1):plus(t.start,n-1).replaceAll('-','.')):'');
const plan=()=>current.plans[current.active];
const day=()=>plan().days[dayIndex];
const photoImg=(src,cls='',alt='')=>`<img class="${cls}" src="${text(src)}" alt="${text(alt)}">`;
let page='home',current=null,dayIndex=0,archive=false,chooser=null,notifier,undo=[],redo=[],targetId='',pending=null,drag=null;
const actions={};
const allTrips=new Map();
const portfolio=()=>[...allTrips.values()].sort((a,b)=>b.modified-a.modified);
const split=()=>portfolio().filter(t=>t.archived===archive);
function toast(label){
 if(N?.notice&&!sheet.open){N.notice(String(label));return}
 const pop=$('toast');pop.textContent=label;pop.hidden=false;clearTimeout(notifier);notifier=setTimeout(()=>pop.hidden=true,3100);
}
function fail(error){
 const msg=(error instanceof SyntaxError?'文件无法解析，请确认内容完整。':error.message||'操作未完成，请重试').slice(0,160);
 if(sheet.open&&$('formError'))$('formError').textContent=msg;else toast(msg);
}
function hide(){if(sheet.open)sheet.close();sheet.innerHTML='';chooser=null}
function modal(title,body){
 sheet.innerHTML=`<div class="sheethead"><h2>${text(title)}</h2>${ib('close','close','关闭','')}</div><div class="inside">${body}<p role="alert" id="formError"></p></div>`;
 if(!sheet.open)sheet.showModal();sheet.scrollTop=0;
}
function form(title,body,save,label='保存'){
 modal(title,`<form id="fields">${body}<button type="submit" class="primary full">${text(label)}</button></form>`);
 $('fields').onsubmit=e=>{e.preventDefault();try{save(Object.fromEntries(new FormData(e.currentTarget)),e.currentTarget)}catch(error){fail(error)}};
}
function confirmAction(title,body,yes,label='确认',danger=false){
 modal(title,body+two(btn('close','取消','outline'),btn('confirm',label,danger?'danger':'primary')));chooser=yes;
}
function imageField(image,label='封面照片'){
 return `<div class="row">${btn('photo',label,'minibtn','camera')}${btn('noPhoto','移除','minibtn plain','',image?'':'hidden')}</div><input name="image" type="hidden" value="${text(image)}"><img id="imagePreview" class="editorImg" alt="照片预览" ${image?'src="'+text(image)+'"':'hidden'}>`;
}
function loadPicture(file){
 if(!file||!$('fields'))return;
 const dest=$('fields'),url=URL.createObjectURL(file),img=new Image();
 img.onload=()=>{try{
  const canvas=document.createElement('canvas'),ratio=Math.min(1,1350/Math.max(img.width,img.height));
  canvas.width=Math.max(1,Math.round(img.width*ratio));canvas.height=Math.max(1,Math.round(img.height*ratio));
  canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
  if(dest===$('fields'))setPic(canvas.toDataURL('image/jpeg',.78));
 }catch(e){fail(e)}finally{URL.revokeObjectURL(url)}};
 img.onerror=()=>{URL.revokeObjectURL(url);fail(Error('暂时无法读取这张照片，请选择 JPG 或 PNG'))};
 img.src=url;
}
function setPic(src){
 $('fields').elements.image.value=src;$('imagePreview').hidden=!src;
 sheet.querySelector('[data-a="noPhoto"]').hidden=!src;
 if(src)$('imagePreview').src=src;else $('imagePreview').removeAttribute('src');
}
$('picture').onchange=e=>loadPicture(e.target.files[0]);
Object.assign(actions,{close:hide,confirm:()=>chooser?.(),photo:()=>{$('picture').value='';$('picture').click()},noPhoto:()=>setPic('')});
function go(where,reset=true){
 clearTimeout(notifier);$('toast').hidden=true;
 hide();page=where;render();if(reset)window.scrollTo(0,0);
}
function render(){
 window.syncApp?.();
 if(page==='ai'){ui.innerHTML=AI.screen();AI.mount();return}
 const screen={home:homePage,overview:overviewPage,day:dayPage,ledger:ledgerPage,totals:totalsPage,files:filesPage,checks:checkPage};
 const base=['home','totals','files'].includes(page);
 const links=base?[['home','trips','旅行库'],['totals','wallet','总账'],['files','folder','资料与备份']]:[['overview','home','总览'],['day','calendar','日程'],['ledger','wallet','账本'],['checks','list','清单']];
 if(base&&AI.enabled())links.splice(1,0,['ai','spark','AI 规划']);
 ui.innerHTML=screen[page]()+dock(links);
 if(page==='ledger')travelLedger.mount();
 for(const selected of ui.querySelectorAll('.tabs .on,.step .selector .on')){const parent=selected.parentElement;parent.scrollLeft=Math.max(0,selected.getBoundingClientRect().left-parent.getBoundingClientRect().left-8)}
}
function planAccess(id){
 if(standalone)return 'local';
 if(N?.planAccess)return N.planAccess(id);
 return window.TripSync?.planAccess?.(id)||'local';
}
function planControl(t){
 const {locked,planChoices,other}=T.planView(t);
 if(planChoices.length<2)return '';
 const selected=planChoices.find(p=>p.selected);
 const access=planAccess(t.id),shared=(t.kind==='nanao'?t.data:t)?.planChosen;
 const state=locked?(access==='local'?'已锁定':shared?'同行锁定':'本机锁定'):'当前';
 const label=access==='viewer'&&(!locked||shared)?'只读':!locked?'锁定方案':
   access==='shared'&&!shared?'同步当前锁定':'更换或解锁';
 return '<div data-plan-id="'+t.id+'" data-access="'+access+'" class="plan-scope'+(locked?' pinned':'')+'"><button type="button" data-a="planPicker:'+t.id+'">'+
   icon(locked?'lock':'trips')+'<span>'+text(state+' · '+selected.title)+'</span><b>'+label+'</b>'+icon('next')+
   '</button>'+(other?'<small>'+text(other)+'</small>':'')+'</div>';
}
function saveSelection(t,key,lock){
 check(t===allTrips.get(t.id),'旅行已更新，请重新选择');
 const access=planAccess(t.id),previous=T.planView(t);
 check(access!=='viewer'||(!lock&&previous.locked&&!previous.sharedChoice),'只读成员不能更改共享方案');
 const next=T.selectPlan(t,key,lock);
 const publish=lock||previous.sharedChoice;
 if(publish)next.modified=Date.now();
 put(next,publish);
 if(current?.id===t.id){
   if(next.active!==current.active){undo=[];redo=[];BillLookup.scope('')}
   else if(lock){
     // A deleted plan may leave another plan at the same index. Keep only
     // consecutive edits made on this selection before the lock boundary.
     for(const stack of [undo,redo]){
       let first=stack.length;
       while(first&&stack[first-1].active===next.active&&stack[first-1].plans.length===next.plans.length)first--;
       if(first)stack.splice(0,first);
     }
   }
   applyPlanEdit(next);
 }
 const done=()=>{
   hide();render();
   const sharing=access==='shared'&&publish;
   if(!volatile)toast((lock?'已锁定 · '+T.planView(next).planChoices.find(p=>p.selected).title:'已解锁')+(sharing?'，同步后同行人会跟随':lock?'':'，仍使用当前方案'));
   if(sharing)window.TripSync?.planChanged?.(t.id);
 };
 if(!window.PWAStore)return done();
 // Don't signal success while IndexedDB is still writing. A reload at that
 // point would reopen the previous selection.
 const confirm=sheet.querySelector('[data-a="confirm"]');
 if(confirm){
   for(const b of sheet.querySelectorAll('button'))b.disabled=true;
   confirm.textContent='保存中…';
 }
 window.PWAStore.flush().then(()=>{
   if(!confirm||confirm.isConnected)done();else render();
 },()=>{hide();render();toast('本机未能保存方案选择，请先导出备份')});
}
function planPicker(id,preferred){
 const t=allTrips.get(id),{locked,planChoices,sharedChoice}=T.planView(t);
 const access=planAccess(id),privateLock=locked&&!sharedChoice;
 if(access==='viewer'&&!privateLock)return toast('只读成员跟随同行人锁定的方案');
 const active=planChoices.find(p=>p.selected);
 const chosen=access==='viewer'?active:planChoices.find(p=>p.key===preferred)||active;
 const promote=privateLock&&access==='shared'&&chosen.selected;
 const unlock=locked&&chosen.selected&&!promote;
 const label=promote?'同步当前锁定':unlock?'解锁当前方案':chosen.selected?'锁定当前方案':locked?'确认更换并锁定':'切换并锁定';
 const explanation=chosen.selected?(unlock?'解锁后仍用当前方案，之后可自由切换。':'锁定后，行程和账本都默认打开这套方案。'):
  '本次旅行计入总账的金额将从 '+active.actual+' 变为 '+chosen.actual+'。';
 const sharing=access==='shared'&&(!unlock||sharedChoice);
 const desc=sharing?'同步后，同行人的行程和总账会跟随锁定或解锁。已有消费仍在原方案。':
    privateLock&&unlock?'仅解除这台设备的旧锁定，同行人的选择不变。':'这趟旅行未共享。总账和新支出按所选方案计算，已有账目各自保留。';
 const body=hint(desc)+
   '<div class="plan-picks">'+planChoices.map(p=>'<button type="button" aria-pressed="'+(p===chosen)+'" data-a="planPicker:'+id+':'+p.key+'">'+
    icon(p===chosen?'check':'trips')+'<span>'+text(p.title)+(p.selected?'<small>'+(locked?'已锁定':'当前')+'</small>':'')+
    '</span><b>'+text(p.count+' 笔 · '+p.actual)+'</b></button>').join('')+'</div>'+message(explanation)+
   (promote?btn('privateUnlock:'+id,'仅解除旧的本机锁定','minibtn plain full'):'');
 confirmAction(locked?'更换或解锁方案':'锁定出行方案',body,()=>saveSelection(t,chosen.key,!unlock),label);
}
function requestPlanSwitch(t,idx,callback){
 const {locked,planChoices}=T.planView(t);
 const from=planChoices.find(p=>p.selected),to=planChoices.find(p=>p.key===String(idx));
 check(to,'方案已变动，请重新选择');
 if(to.selected)return callback();
 if(locked)return planPicker(t.id,to.key);
 if(!from.count)return callback();
 confirmAction('切换出行方案？',moneyline(from.title,from.count+' 笔 · '+from.actual)+moneyline(to.title,to.count+' 笔 · '+to.actual)+
   message('总账将只统计「'+to.title+'」。原有账目仍在「'+from.title+'」，切回即可查看。'),()=>{
     check(t===allTrips.get(t.id),'旅行已更新，请重新选择');
     hide();callback();
   },'确认切换');
}
Object.assign(actions,{
 planPicker,
 privateUnlock:id=>{
   const t=allTrips.get(id),state=T.planView(t);
   check(state.locked&&!state.sharedChoice,'方案已变化，请重新选择');
   confirmAction('解除本机锁定？',hint('不改变同行人的选择。'),()=>saveSelection(t,state.planChoices.find(p=>p.selected).key,false),'解锁');
 },
 planLock:(id,key)=>saveSelection(allTrips.get(id),key,true),
 planUnlock:id=>{
   const t=allTrips.get(id),{locked,planChoices}=T.planView(t);
   if(locked)saveSelection(t,planChoices.find(p=>p.selected).key,false);
 }
});
function goTrip(id,idx){
 const t=allTrips.get(id);check(t,'未找到这次旅行');
 const open=()=>{
   const selected=idx===undefined||T.planView(t).planChoices.some(p=>p.selected&&p.key===String(idx))?t:T.selectPlan(t,idx);
   if(t!==selected)put(selected);
   if(t.kind==='nanao'){
     location.replace('nanao.html?id='+t.id+(idx===undefined?'':'&plan='+idx));return;
   }
   current=selected;undo=[];redo=[];BillLookup.scope('');
   dayIndex=T.todayIndex(current);go('overview');
 };
 if(idx===undefined)return open();
 requestPlanSwitch(t,idx,open);
}
function libraryHeader(){
 return `<header class="top">${mark}${btn('files',N?.backupFailed?.()?'备份失败':'本机备份',N?.backupFailed?.()?'pill warn':'pill','folder')}</header>`;
}
function hero(t){
 const s=stats(t),dest=t.destination||t.title;
 return `<div class="hero">${t.kind==='nanao'||t.cover?photoImg(t.cover||pics[2],'',dest):''}<div class="row"><div class="pre">${icon('pin')}${text(t.kind==='nanao'?'广东 · 汕头':dest.slice(0,16))}</div>${ib('more:'+t.id,'more','管理旅行','icon glass')}</div>
 <button class="open-hero" data-a="open:${t.id}"><div><div class="date">${showDate(t,s.days)}</div><h1>${text(t.title)}</h1><small>${s.days} 天 · ${t.people} 人　/　${s.plans} 套方案</small></div><span class="circle">${icon('arrow')}</span></button></div>`;
}
function lineCard(t){
 const s=stats(t);
 return `<div class="linecard">${t.cover||t.kind==='nanao'?photoImg(t.cover||pics[2],'thumb'):'<div class="thumb design">'+icon('trips')+'</div>'}<button class="grow" data-a="open:${t.id}">${text(t.title)}<small>${showDate(t,s.days)}</small><small>${s.days} 天 · ${s.plans} 套方案 · ${t.people} 人</small></button>${ib('more:'+t.id,'more','管理旅行')}</div>`;
}
function quickCards(t){
 if(t.kind==='nanao')return planControl(t)+heading('两种走法','<small>点开方案查看详情</small>')+`<div class="two"><button class="tile" data-a="open:${t.id}:A">${photoImg(pics[0])}<i class="alphabet">A</i><b>南澳两天一夜</b><small>住青澳湾 · 清晨等日出</small></button><button class="tile" data-a="open:${t.id}:B">${photoImg(pics[3])}<i class="alphabet">B</i><b>老城与海岛</b><small>住小公园 · 次日进岛</small></button></div>`;
 const p=t.plans[t.active],summary=analyze(p);
 return planControl(t)+heading('行程速览',badge(p.title))+`<div class="card">${statsRow([['完成行程',summary.done+'/'+summary.rows.length],['全程预计',fmt(summary.forecast)],['实际花费',fmt(summary.actual)]])}${btn('open:'+t.id,summary.issues.length?'检查 '+summary.issues.length+' 处提醒':'查看行程','secondary full','arrow')}</div>`;
}
function homePage(){
 const list=split(),t=list[0],retired=portfolio().filter(x=>x.archived);
 const actions=AI.enabled()?'<div class="homeQuick">'+btn('ai','AI 规划','primary','spark')+btn('new','新建','secondary','add')+btn('import','导入','secondary','import')+'</div>':two(btn('new','新建旅行','primary','add'),btn('import','导入攻略','secondary','import'));
 return libraryHeader()+(retired.length?`<div class="selector" style="margin-bottom:8px">${btn('active','我的旅行',archive?'':'on')}${btn('archived','已归档 · '+retired.length,archive?'on':'')}</div>`:'')+
 (t?hero(t):empty(archive?'暂无归档':'写下你的第一段旅程','从空白行程开始，或导入已有攻略。',!allTrips.has('nanao')?btn('restoreIsland','添加内置南澳攻略','secondary'):''))+
 '<div class="homeActs" style="margin:15px 0 5px">'+actions+'</div>'+
 (list.length>1?heading('其他旅行',badge(list.length+' 次旅行'))+list.slice(1).map(lineCard).join(''):t?quickCards(t):'')+
 (t?`<div class="row" style="margin-top:14px">${btn('more:'+t.id,'管理当前旅行','minibtn','edit')}${btn('export:'+t.id,'导出攻略','minibtn','export')}</div>`:'');
}
function sectionTop(title,act='home',side=''){
 return `<header class="top">${ib(act,'back','返回')}<h2>${text(title)}</h2>${side}</header>`;
}
function totalsPage(){
 const rows=portfolio().filter(t=>!(t.archived&&t.syncCopy)),entries=rows.map(t=>stats(t));
 return sectionTop('旅行总账')+`<section class="card summary"><small>全部旅行 · 累计实付</small><div class="amount">${fmt(entries.reduce((n,s)=>n+s.actual,0))}</div><div class="divider"></div>每趟只计锁定或当前方案，不含已归档的同步副本。</section>`+heading('按旅行查看')+
 rows.map((t,i)=>`<div class="card"><div class="row"><h3>${text(t.title)}</h3>${badge(entries[i].count+' 笔')}</div><div class="moneyline"><span>${text(t.kind==='nanao'?'方案 '+(t.data?.active||'B'):t.plans[t.active].title)}</span><strong>${fmt(entries[i].actual)}</strong></div>${planControl(t)}${btn('bills:'+t.id,'查看账本','secondary full','wallet')}</div>`).join('');
}
Object.assign(actions,{open:goTrip,home:()=>{if(standalone)return go('overview');current=null;go('home')},active:()=>{archive=false;go('home')},archived:()=>{archive=true;go('home')},totals:()=>go('totals'),files:()=>go('files'),bills:id=>{if(allTrips.get(id).kind==='nanao')return location.replace('nanao.html?id='+id+'&tab=budget');goTrip(id);go('ledger')}});

