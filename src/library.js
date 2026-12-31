
const seedNode=$('guidePayload'), standalone=!!seedNode.textContent.trim(), fileId=seedNode.dataset.copy;
const fileKey='travel_copy_'+fileId, prefix='tb_';
const keyFor=id=>standalone?fileKey:prefix+id;
const pristineDoc='<!doctype html>\n'+document.documentElement.outerHTML.replace(/<script id="guidePayload" type="application\/json"[^>]*>[^<]*<\/script>/,'@@GUIDE_DATA@@');
const cleanName=title=>title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().slice(0,50)||'旅行手记';
function put(t,track=false){
 if(track)TravelActivity.track(allTrips.get(t.id),t);
 const encoded=JSON.stringify(t);
 if(!standalone)StoragePort.write(keyFor(t.id),encoded);
 else if(!volatile){try{StoragePort.write(keyFor(t.id),encoded)}catch{volatile=true;toast('浏览器无法保存，请重新导出本次修改。')}}
 allTrips.set(t.id,t);
}
function applyPlanEdit(next){
 // Preserve an explicit day selection on edits, including renaming the plan.
 const switched=current.active!==next.active||current.plans.length!==next.plans.length;
 current=next;
 dayIndex=switched?T.todayIndex(next):Math.min(dayIndex,plan().days.length-1);
}
function mutate(fn,notice='',record=true){
 const before=current;
 const edit=normalize(before);
 fn(edit.plans[edit.active],edit);
 edit.modified=Date.now();
 const next=normalize(edit);
 put(next,true);
 if(record){undo.push(before);if(undo.length>18)undo.shift();redo=[]}
 applyPlanEdit(next);
 hide();render();if(notice)toast(notice);
}
function replayStep(src,dst){
 if(!src.length)return;
 // 撤销只处理内容编辑，不能顺带解锁，也不能让旧快照重新加锁。
 const next={...src.at(-1),modified:Date.now()};
 delete next.lockedPlan;delete next.planChosen;
 if(current.planChosen)next.planChosen=true;
 if(current.lockedPlan!==undefined){
   check(next.active===current.lockedPlan&&next.plans.length>1,'这一步会改变出行方案，请先解锁');
   next.lockedPlan=current.lockedPlan;
 }
 put(next,true);dst.push(current);src.pop();applyPlanEdit(next);hide();render();
}
function exportGuide(t,type){
 const name=cleanName(t.title)+'-'+T.iso(new Date());
 const data=JSON.stringify(T.envelope(t));
 if(type==='html'){
   const payload='<script id="guidePayload" type="application/json" data-copy="'+unique()+'">'+data.replaceAll('<','\\u003c')+'</scr'+'ipt>';
   StoragePort.save(name+'.html','text/html',pristineDoc.replace('@@GUIDE_DATA@@',()=>payload));
 }else if(type==='zip'&&N)N.exportZip(name+'.zip',data);
 else StoragePort.save(name+'.json','application/json',data);
 hide();
}
function exportOptions(id){
 const t=allTrips.get(id);
 modal('导出攻略',hint(t.title+' · 含当前各套方案和实付记录，请妥善保存。')+menu('saveJson:'+id,'export','旅行文件 · JSON','可在旅行手记中重新导入')+
 (N?menu('saveZip:'+id,'folder','压缩旅行包 · ZIP','包含 trip.json 与已嵌入的照片'):'')+
 (t.kind==='nanao'?menu('islandHTML:'+id,'trips','离线手记 · HTML','打开南澳手记的导出面板'):menu('saveHtml:'+id,'trips','独立手记 · HTML','无需安装 App，在支持脚本的浏览器里打开'))+
 hint('在独立 HTML 中继续修改后，需要再次导出才能把新内容写入文件。'));
}
function newBook(id){
 const t=id?allTrips.get(id):null;
 const locked=t?.kind==='nanao';
 const hasBills=t?.plans?.some(p=>p.entries.length);
 const now=new Date(),today=T.iso(new Date(now.getTime()-now.getTimezoneOffset()*60000));
 form(id?'编辑旅行':'从哪里出发？',
  txt('title','旅行名称',t?.title||'')+(locked?message('南澳两套攻略保留原元旦日期、路线与双人账本。'):
  two(txt('origin','出发地',t?.origin||'',false),txt('destination','目的地',t?.destination||'',false))+
  two(field('start','出发日期',t?.start||today,'date','required min="1900-01-01" max="9998-12-31"'),id?'<label>行程天数<div class="tip">分方案设置</div></label>':int('count','游玩天数',2,1,60))+
  two(int('people','同行人数（含本人）',t?.people||2,1,20),amount('budget','总预算（元）',t?.budget??2000))+
  hint('预算填 0 可暂不设限。'+(hasBills?'已有实付记录，修改人数会影响均摊。':'')))+
  imageField(t?.cover||'','选择封面照片'),
  f=>{
   const next=normalize({...(t||{plans:[T.emptyPlan(+f.count)]}),title:f.title,cover:f.image,modified:Date.now(),...(!locked?{people:+f.people,budget:+f.budget,start:f.start,origin:f.origin,destination:f.destination}:{})});
   put(next,true);hide();
   if(current&&current.id===id){undo.push(current);if(undo.length>18)undo.shift();redo=[];current=next;render()}
   else if(!id){archive=false;goTrip(next.id)}else render();
  },id?'保存修改':'创建旅行');
}
function manageBook(id){
 const t=allTrips.get(id);
 modal(t.title,menu('open:'+id,'trips','查看行程')+menu('editTrip:'+id,'edit','编辑旅行')+
 menu('export:'+id,'export','导出旅行攻略')+menu('cloneTrip:'+id,'copy','复制为新旅行','保留安排，清空实付和完成状态')+
 menu('archive:'+id,'archive',t.archived?'移回旅行库':'归档旅行')+menu('remove:'+id,'trash','删除这次旅行','','warn'));
}
function receive(textData){
 const incoming=T.parseImport(textData);
 if(incoming.format==='tripbook-library'){
   check([1,2].includes(incoming.version)&&incoming.values&&typeof incoming.values==='object','备份版本不兼容');
   const records=Object.entries(incoming.values);
   const full=incoming.version===2;
   let messages=0;
   if(full){
     check(Array.isArray(incoming.chats)&&typeof incoming.chatHash==='string'&&incoming.chatHash.length===44,'聊天备份不完整，未覆盖本机');
     for(const t of incoming.chats){
       check(Array.isArray(t)&&t.length===4&&typeof t[0]==='string'&&typeof t[1]==='string'&&Number.isSafeInteger(t[2])&&Array.isArray(t[3]),'对话格式错误');
       for(const row of t[3])check(Array.isArray(row)&&row.length===2&&['user','assistant','note'].includes(row[0])&&typeof row[1]==='string','消息格式错误');
       messages+=t[3].length;
     }
   }
   check(records.length||(full&&incoming.chats.length),'备份里没有记录，未覆盖本机');
   const items=records.map(([key,raw])=>{
     const trip=normalize(T.parse(raw));check(key===prefix+trip.id,'旅行编号不匹配');return trip;
   });
   const chatNotice=full?'将同时替换本机全部聊天。备份内有 '+incoming.chats.length+' 个会话，'+messages+' 条消息。':'这是旧版备份。本机聊天记录将保留。';
   const warning=`<p>备份中有 <b>${items.length} 次旅行</b>，本机现有 ${allTrips.size} 次。</p>${message('恢复会整体替换本机旅行库，包括已归档行程和账本。现有同行同步将停用，云端内容会保留。'+chatNotice+'请先备份当前内容。',true)}${items.slice(0,10).map(t=>moneyline(t.title,t.start)).join('')}`;
   confirmAction('核对整库备份',warning,()=>{
     const values=Object.fromEntries(items.map(t=>[prefix+t.id,JSON.stringify(t)]));
     check(N&&(full?N.restoreLibrary(JSON.stringify(values),JSON.stringify(incoming.chats),incoming.chatHash):N.replaceAll(JSON.stringify(values))),'校验或恢复失败，原有资料已保留');
     window.libraryError=false;allTrips.clear();items.forEach(t=>allTrips.set(t.id,t));archive=false;current=null;go('home');toast('已恢复 '+items.length+' 次旅行'+(full?'、'+incoming.chats.length+' 个会话':''));
   },'确认替换',true);return;
 }
 const t=incoming,s=stats(t);
 const intro=`<h3>${text(t.title)}</h3>${hint(showDate(t,s.days)+' · '+s.days+' 天 · '+t.people+' 人')}${statsRow([['备选方案',s.plans+' 套'],['当前方案实付',fmt(s.actual)],['消费记录',s.count+' 笔']])}`;
 confirmAction('作为新旅行导入',intro+(t.plans||[]).map(p=>{const r=analyze(p);return moneyline(p.title,r.rows.length+' 段 · '+r.issues.length+' 处提醒')}).join('')+message('同名旅行会单独保存，不覆盖原有记录。'),()=>{
    const item={...t,id:unique(),modified:Date.now(),archived:false};put(item);archive=false;current=null;go('home');toast('已导入 '+item.title);
 },'导入旅行');
}
function folderText(){
 return N?.folder()?(N.backupFailed?.()?message('上次备份未完成。请检查文件夹权限和剩余空间，重新点「立即备份」。',true):'')+`<h3 class="inline">${icon('folder')} ${text(N.folder())}</h3>${hint('最近成功备份　'+(N.lastBackup()||'正在准备第一份备份'))}`:'<h3>尚未设置备份文件夹</h3>'+hint('在手机「文档」下新建“我的旅行库”，选择该文件夹并允许访问。');
}
function filesPage(){
 return sectionTop('资料与备份')+
 `<article class="card summary"><span class="tag">本机存储</span><h2 style="margin:14px 0 6px">${allTrips.size} 次旅行 · ${portfolio().reduce((a,t)=>a+stats(t).plans,0)} 套方案</h2>${hint('行程与账本保存在本机。整库备份含 AI 聊天记录。卸载或清除数据前请把备份存到独立文件夹。')}</article>`+
 (AI.enabled()?'<article class="card menu">'+menu('aiSetup','spark','DeepSeek 设置',DS.hasKey()?(DS.shared()?'管理员提供 · ':'个人密钥 · ')+DS.choices[DS.model()]:'添加 API Key、选择模型和测试连接')+'</article>':'')+heading('文件夹备份')+`<article class="card"><div id="folderState">${folderText()}</div><div class="actions">${btn('folder',N?.folder()?'更换文件夹':'授权文件夹','secondary','folder')}${btn('backup','立即备份','primary','export')}</div>${hint('授权后，修改会自动写入文件夹，保留最近 3 份自动副本。手动备份单独保留。')}${N?.folder()?btn('unlink','解除文件夹授权','minibtn plain'):''}</article>`+
 `<article class="card menu">${menu('restore','archive','从备份恢复','先核对旅行清单，再替换本机记录')}${menu('import','import','导入单次攻略','支持旅行手记 JSON、ZIP、带数据的 HTML 和旧版南澳备份')}${menu('example','copy','体验示例攻略','两天一夜 · 晴天与雨天路线，地点为虚构')}${!allTrips.has('nanao')?menu('restoreIsland','trips','恢复内置南澳攻略'):''}</article>`+
 `<article class="card menu">${menu('about','info','旅行手记　3.14.0','使用说明与图片来源')}</article>`;
}
function getFile(restore=false){
 if(N)return restore?N.restore():N.importFile();
 $('pick').value='';$('pick').click();
}
$('pick').onchange=async e=>{try{if(e.target.files[0])receive(await e.target.files[0].text())}catch(err){fail(err)}};
function nativeEvent(type,payload){
 try{
 if(type==='import'||type==='restore')receive(payload);
 else if(type==='folder'&&page==='files'){if(!sheet.open)render();else if($('folderState'))$('folderState').innerHTML=folderText()}
 else if(type==='message'){if(sheet.open)$('formError').textContent=payload;else toast(payload)}
 }catch(e){fail(e)}
}
window.onNative=nativeEvent;
Object.assign(actions,{
 new:()=>newBook(),editTrip:newBook,more:manageBook,export:exportOptions,
 restoreIsland:()=>{const t=T.island();if(!allTrips.has(t.id))put(t);archive=false;go('home')},
 archive:id=>{const t=allTrips.get(id);put({...t,archived:!t.archived});archive=false;go('home')},
 remove:id=>confirmAction('删除旅行？',message('将移除「'+allTrips.get(id).title+'」的所有方案与账本。本机同步将停用，云端副本需在「我的 → 同行同步」管理。此操作不可撤销。',true),()=>{
  StoragePort.remove(prefix+id);allTrips.delete(id);archive=false;go('home');toast('已删除旅行');
 },'确认删除',true),
 cloneTrip:id=>{
  const t=T.parse(JSON.stringify(allTrips.get(id)));t.id=unique();t.title=t.title.slice(0,54)+' · 副本';t.modified=Date.now();t.archived=false;delete t.undo;delete t.journal;delete t.syncCopy;
  delete t.lockedPlan;delete t.planChosen;
  if(t.data){delete t.data.lockedPlan;delete t.data.planChosen}
  if(t.plans)t.plans.forEach(cleanPlan);
  if(t.data)for(const name of ['A','B'])Object.assign(t.data[name],{entries:[],steps:[],closed:[],checks:[]});
  put(t);archive=false;go('home');toast('已生成副本')
 },
 import:()=>getFile(),restore:()=>getFile(true),saveJson:id=>exportGuide(allTrips.get(id),'json'),saveZip:id=>exportGuide(allTrips.get(id),'zip'),saveHtml:id=>exportGuide(allTrips.get(id),'html'),
 islandHTML:id=>location.replace('nanao.html?id='+id+'&tab=export'),
 example:()=>receive(JSON.stringify(sample)),
 folder:()=>N?N.chooseFolder():toast('请在安卓应用中选择文件夹'),
 backup:()=>{if(N?.folder())N.backup();else actions.folder()},
 unlink:()=>confirmAction('解除备份授权',message('停止自动备份，手机里已有的文件会保留。'),()=>{hide();N.clearFolder();render()},'解除'),
 about:()=>modal('旅行手记 · 3.14.0',hint('默认本机保存。在「账号与云端」用用户名和密码登录，可同步、备份和恢复旅行。请单独保管恢复码，忘记密码时可用它重置。无需登录也能接受邀请。在旅行总览发起共享、邀请同行人，从旅行库「扫一扫」加入。DeepSeek 可选。新建、复制或导入攻略，支持多方案、锁时、分段交通与 AA。攻略中的时间和预算为出发前估算。离线时地图跳转和实时查询不可用。')+message('本机数据库和备份文件未另行加密，含行程、消费明细和聊天记录。请不要将私人文件交给不信任的人。独立备份保存在同一手机，换机前请另行复制。')+
 hint('文件限额：单旅行建议小于 18 MB，整库备份不超过 64 MB。照片如需长期保留，请另存原件。')+
 '<hr><p>封面摄影</p><p class="hint">三囱崖灯塔 · Dust Chan 塵寞賢<br>汕头小公园 · Sgnpkd<br>青澳湾 · 燕难飞</p><p class="hint">图片来自 Wikimedia Commons，按 CC BY-SA 4.0 或 3.0 许可裁切。完整来源与授权链接见南澳攻略首页。</p>'),
 undo:()=>replayStep(undo,redo),redo:()=>replayStep(redo,undo)
});
function handleAction(e){
 if(e.target.closest('[data-remove-mode]')){e.target.closest('.transportLine')?.remove();return}
 const el=e.target.closest('[data-a]');if(!el)return;
 const [a,...args]=el.dataset.a.split(':');
 try{if(Object.hasOwn(actions,a))actions[a](...args)}catch(error){fail(error)}
}
document.addEventListener('click',handleAction);
sheet.addEventListener('cancel',e=>{e.preventDefault();hide()});
window.tripBack=()=>{
 if(sheet.open)return hide();
 if(page==='ai')return AI.back();
 if(['day','ledger','checks'].includes(page))return go('overview');
 if(page!=='home')return actions.home();
 if(archive)return actions.active();
 if(N)N.exit();
};
let volatile=false;
function launch(){
 if(standalone){
   let t=T.fromPackage?T.fromPackage(T.parse(seedNode.textContent)):T.parseImport(seedNode.textContent);
   try{const read=StoragePort.read(fileKey);if(read)t=normalize(T.parse(read))}
   catch{volatile=true;toast('本机不可写。离开前请重新导出本次修改。')}
   allTrips.set(t.id,t);goTrip(t.id);return;
 }
 const keys=StoragePort.keys().filter(k=>k.startsWith(prefix));
 for(const k of keys){const t=normalize(T.parse(StoragePort.read(k)));check(k===prefix+t.id,'本机旅行编号不符');allTrips.set(t.id,t)}
 let seeded=false;try{seeded=localStorage.getItem('seeded')==='yes'}catch{}
 if(!keys.length&&!seeded)put(T.island());
 try{localStorage.setItem('seeded','yes')}catch{}
 go('home');
}
try{launch()}catch(err){window.libraryError=true;ui.innerHTML=empty('暂时无法打开旅行库','已暂停自动写入，避免损坏已有资料。'+err.message,btn('restore','从备份恢复','primary'))}

