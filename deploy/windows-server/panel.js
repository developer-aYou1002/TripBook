'use strict';
const el=id=>document.getElementById(id);
const token=new URLSearchParams(location.hash.slice(1)).get('control');
history.replaceState(null,'','/');
let inProgress=false,aiRevision='',requestId=0,limits;
const editors=['ai','map','limits'];
// Pin each draft to the policy it was opened on, even if an unrelated
// operation (for example, a backup) refreshes the page status in between.
const drafts=new Map();
const limitNames=['deepseek','amap','monthlyDeepseek','weather','places','lbs','threshold'];
const editing=()=>editors.some(id=>el(id+'Details').open);
function message(note,error=false){
  const target=el('aiNote');
  target.classList.toggle('error',error);target.textContent=note;
  if(note)target.focus();
}
function fillLimits(){
  for(const name of limitNames)el('limit-'+name).value=limits[name];
}
function reset(id){
  if(id==='limits'){if(limits)fillLimits();return}
  el(id+'Secret').value='';
  if(id==='map')el('mapAllowed').checked=false;
}
function closeEditors(){
  for(const id of editors){el(id+'Details').open=false;reset(id)}
}
function meter(label,value,max){
  const div=document.createElement('div'),row=document.createElement('div');
  const n=document.createElement('b'),name=document.createElement('span');
  const format=v=>v.toLocaleString('zh-CN');
  row.className='row';div.className='meter';name.textContent=label;
  n.textContent=format(value)+(max==null?'':max?' / '+format(max):' · 不限');
  row.append(name,n);div.append(row);
  if(max){
    const progress=document.createElement('progress');
    progress.setAttribute('aria-label',label);progress.max=max;progress.value=value;div.append(progress);
    if(value>=max)div.classList.add('full');
    else if(value*100>=max*limits.threshold)div.classList.add('warn');
  }
  return div;
}
function showAi(ai){
  if(aiRevision!==ai.revision)message('');
  aiRevision=ai.revision;
  for(const [id,ready,count] of [['ai',ai.configured,ai.count],['map',ai.mapConfigured,ai.mapCount]]){
    const badge=el(id+'Status');
    badge.textContent=ready?'已配置 · 已授权 '+count+' 人':'未配置';
    badge.classList.toggle('idle',!ready);el(id+'Clear').hidden=!ready;
  }
  limits=ai.limits;
  if(!el('limitsDetails').open)fillLimits();
  const u=ai.usage;
  el('usageDay').textContent=u.day+' · 北京时间';
  el('usageMonth').textContent=u.month+' · 次 / 月上限';
  el('deepMeters').replaceChildren(
    meter('今日调用',u.todayDeepseek,limits.deepseek),meter('本月调用',u.deepseek,limits.monthlyDeepseek),
    meter('本月 Token',u.tokens));
  el('mapMeters').replaceChildren(meter('今日调用',u.todayAmap,limits.amap),meter('本月调用',u.amap));
  el('categories').replaceChildren(
    meter('天气',u.weather,limits.weather),meter('地点搜索',u.places,limits.places),
    meter('基础 LBS · 地理编码、路线、静态图',u.lbs,limits.lbs));
  el('limitTitle').textContent='设置共享上限与预警 · 当前 '+limits.threshold+'%';
  el('apiWarnings').textContent=ai.warnings.length?'额度预警　'+ai.warnings.join('　·　'):'';
}
// Updates run on the server. Poll only for status, never resubmit an installation
// after a timeout, and keep the control token in memory across the restart.
let update={},updateTimer,posting=false,firstVersion='',lostSince=0;
const installing=(state=update)=>['downloading','backup','restarting','offline'].includes(state?.phase);
const watching=()=>installing()||update.phase==='checking';
function buttons(){
  const busy=inProgress||posting||installing();
  document.querySelectorAll('button').forEach(b=>b.disabled=busy||update.phase==='unknown');
  el('updateCheck').disabled=busy||watching();
  el('aiRefresh').disabled=busy||update.phase==='checking'||update.phase==='unknown';
}
function scheduleUpdate(){
  clearTimeout(updateTimer);
  if((watching()||update.phase==='idle')&&!el('live').hidden)
    updateTimer=setTimeout(pollUpdate,update.phase==='idle'?4000:update.phase==='offline'?2200:1200);
}
function showUpdate(next){
  clearTimeout(updateTimer);
  update=next||{};
  const {phase,version,progress,checkedAt}=update;
  const labels={
    idle:'待检查',checking:'正在检查…',current:'已是最新版',available:'可更新至 '+version,
    downloading:'下载并校验 · '+progress+'%',backup:'备份并校验数据',restarting:'正在重启…',
    success:'更新成功',failed:'未完成',rollback:'已回退',offline:'正在重连…',unknown:'连接中断'
  };
  el('updates').hidden=!Object.hasOwn(labels,phase);
  if(el('updates').hidden){buttons();return}
  const runningVersion=el('version').textContent;
  const offer=phase==='available'&&!!version&&version!==runningVersion;
  const problem=['failed','rollback','unknown'].includes(phase);
  const changed=runningVersion!==firstVersion;
  el('title').textContent=phase==='restarting'?'正在重启本机服务':
    phase==='offline'?'正在连接本机服务…':phase==='unknown'?'无法确认服务状态':'本机服务已启动';
  el('updateInfo').classList.toggle('problem',problem);
  el('updateState').textContent=labels[phase];
  el('checked').textContent=checkedAt&&!watching()?'检查于 '+new Date(checkedAt).toLocaleString('zh-CN',
    {month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
  const tips={
    idle:'服务启动后会自动检查新版本。',checking:'正在查询 GitHub 正式版，服务照常运行。',
    current:'每 24 小时自动检查一次，由你决定何时更新。',
    available:'自动备份后重启，手机同步会短暂中断。新版启动失败会尝试回退。',
    downloading:'正在准备新版程序，请保留服务窗口。',
    backup:'正在检查加密备份，请保留服务窗口。',
    restarting:'手机同步短暂中断，本页会自动连接新服务。',
    success:'服务已恢复，手机可以继续同步。',rollback:'已恢复原版本，请检查更新提示后再试。'
  };
  el('updateNote').textContent=offer?tips.available:update.message||tips[phase]||'请稍后重试。';
  el('updateInstall').hidden=!offer;
  el('updateOpen').hidden=!changed||watching()||phase==='unknown';
  el('updateCheck').hidden=(changed&&phase!=='unknown')||installing();
  el('updateCheck').textContent=phase==='checking'?'检查中…':phase==='unknown'?'重新连接':problem?'重新检查':'检查更新';
  el('updateMeter').hidden=phase!=='downloading';
  if(!el('updateMeter').hidden)el('updateMeter').value=progress;
  buttons();
  scheduleUpdate();
}
async function pollUpdate(){
  if(inProgress||posting)return;
  const id=++requestId;
  try{
    const res=await fetch('/status',{headers:{Authorization:'Bearer '+token},redirect:'error',credentials:'omit',
      cache:'no-store',signal:AbortSignal.timeout(6000)});
    if(id!==requestId)return;
    if(res.status===403){
      showUpdate({phase:'unknown',message:'管理凭据已失效，请双击「打开管理页.cmd」。'});return;
    }
    if(!res.ok)throw Error();
    const data=await res.json();
    if(id!==requestId)return;
    lostSince=0;
    if(installing()||el('version').textContent!==data.version){
      // A full refresh on the final poll also picks up the new backup and runtime.
      if(!installing(data.update))return display(data);
    }
    showUpdate(data.update);
  }catch{
    if(id!==requestId)return;
    lostSince||=Date.now();
    if(Date.now()-lostSince>=180000){
      showUpdate({phase:'unknown',message:'暂时无法确认更新结果。请检查服务窗口，再重新连接。'});return;
    }
    showUpdate({phase:'offline',message:'本机服务暂时无法连接，正在重试。请保留服务窗口。'});
  }
}
async function updateAction(install){
  if(inProgress||posting||watching()||!token)return;
  if(update.phase==='unknown'){lostSince=0;showUpdate({phase:'offline',message:'正在重新连接本机服务。'});return}
  if(install&&(update.phase!=='available'||!update.version))return;
  clearTimeout(updateTimer);requestId++;
  posting=true;buttons();
  const headers={Authorization:'Bearer '+token};
  if(install)headers['X-TripBook-Version']=update.version;
  try{
    const res=await fetch(install?'/update/install':'/update/check',{method:'POST',headers,
      redirect:'error',credentials:'omit',signal:AbortSignal.timeout(10000)});
    if(res.status===403)return showUpdate({phase:'unknown',message:'管理凭据已失效，请双击「打开管理页.cmd」。'});
    const data=await res.json();
    if(!res.ok)return showUpdate({phase:'failed',message:data.error});
    showUpdate(data.update);
  }catch{
    showUpdate({phase:'offline',message:'请求结果待确认，正在重新连接。'});
  }finally{posting=false;buttons()}
}
el('updateCheck').onclick=()=>updateAction(false);
el('updateInstall').onclick=()=>updateAction(true);
el('updateOpen').onclick=()=>{
  if((editing()||el('next').value)&&!confirm('重新打开管理页将放弃未保存的修改，继续？'))return;
  history.replaceState(null,'','/#control='+encodeURIComponent(token));
  location.reload();
};
async function refreshAi(manual){
  if(inProgress||posting||watching()||document.hidden||el('live').hidden||!token)return;
  if(manual&&editing()){
    if(!confirm('刷新将放弃正在编辑的密钥或限额，继续？'))return;
    closeEditors();
  }
  const id=++requestId;
  try{
    const res=await fetch('/status',{headers:{Authorization:'Bearer '+token},redirect:'error',credentials:'omit',cache:'no-store'});
    if(!res.ok)throw Error();
    const data=await res.json();
    if(id===requestId&&!inProgress){
      // A daily release check can finish while a policy form has unsaved edits.
      if(!editing()&&data.version!==el('version').textContent)display(data);
      else{
        el('version').textContent=data.version;
        showUpdate(data.update);
        if(!editing())showAi(data.ai);
      }
      if(manual)message('已刷新用量和授权状态。');
    }
  }catch{if(manual&&id===requestId)message('刷新失败，请重新打开管理页。',true)}
}
el('aiRefresh').onclick=()=>refreshAi(true);
document.addEventListener('visibilitychange',()=>refreshAi(false));
setInterval(()=>refreshAi(false),30000);
function display(data){
  firstVersion||=data.version;
  el('version').textContent=data.version;
  el('title').textContent=data.running?'本机服务已启动':'开始迁移到这台电脑';
  el('live').hidden=!data.running;el('install').hidden=data.running;
  el('exit').hidden=false;
  el('notice').textContent=data.warning||'';
  if(!data.running)return;
  showUpdate(data.update);
  showAi(data.ai);
  const url=data.origin+'/#tripbook-setup';
  el('url').textContent=url;
  el('qr').replaceChildren(window.tripInviteQr(url));
  const {counts,created,file,journal}=data.backup;
  el('summary').textContent='上次备份　账号 '+counts.accounts+'　共享行程 '+counts.rooms+'　云端备份 '+counts.backups+'　注册码记录 '+counts.registration_codes;
  el('history').textContent='其中 '+journal.rooms+' 趟旅行使用新版历史，共 '+journal.events+' 条记录。以上为备份时的数据，尚未上传的手机修改不会计入。';
  el('time').textContent='已回读校验 · '+new Date(created).toLocaleString();
  el('path').textContent=file;
}
async function run(op,origin='',file,unlock='',edit=''){
  if(inProgress||posting||installing())return;
  inProgress=true;requestId++;
  document.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{
    if(!token)throw Error('请双击「打开管理页.cmd」重新打开。');
    if(op==='install'&&(!origin||!file||!unlock))throw Error('请先选择备份，填写解锁码和公网地址。');
    if(origin&&!/^[\x21-\x7e]+$/.test(origin))throw Error('请复制真实的英文 HTTPS 地址与远程端口。');
    if(op==='install')el('notice').textContent='正在初始化数据库和校验数据，请保留此窗口…';
    const headers={Authorization:'Bearer '+token};
    if(edit)headers['Content-Type']='application/json';
    if(origin)headers['X-TripBook-Origin']=origin;
    if(unlock)headers['X-TripBook-Unlock']=unlock;
    const res=await fetch('/'+op,{method:op==='status'?'GET':'POST',headers,body:file,redirect:'error',credentials:'omit'});
    if(res.status===403)throw Error('本次管理凭据已失效，请双击「打开管理页.cmd」。');
    const data=await res.json();
    if(!res.ok)throw Error(data.error||'操作未完成');
    if(data.stopped){
      closeEditors();clearTimeout(updateTimer);
      el('install').hidden=el('live').hidden=el('exit').hidden=true;
      el('title').textContent='已请求安全停止';
      el('hint').textContent='请关闭樱花隧道并等待服务窗口退出。';
      el('notice').textContent='';return;
    }
    display(data);
    if(edit){
      el(edit+'Details').open=false;reset(edit);
      const service=edit==='map'?'高德':'DeepSeek';
      const saved=edit==='map'?data.ai.mapConfigured:data.ai.configured;
      message(edit==='limits'?'已更新共享上限和预警线。':saved?service+' 密钥已保存。请在手机上按账号授权并测试。':
        '已移除 '+service+' 密钥并撤销该服务的所有共享授权。');
    }
    el('file').value=el('unlock').value=el('next').value='';
  }catch(e){
    const note=e instanceof TypeError?'管理服务暂时不可用，请重新打开管理页。':e.message;
    if(edit)message(note,true);else el('notice').textContent=note;
  }
  finally{inProgress=false;buttons();scheduleUpdate()}
}
el('go').onclick=()=>run('install',el('origin').value.trim(),el('file').files[0],el('unlock').value.trim());
el('change').onclick=()=>{if(confirm('确认已备份手机本机资料，并将入口改为所填地址？'))run('address',el('next').value.trim())};
el('backup').onclick=()=>run('backup');
el('exit').onclick=()=>{if(confirm('请先暂停樱花隧道。停止后手机将暂停同步，确认继续？'))run('stop')};
el('copy').onclick=async()=>{try{await navigator.clipboard.writeText(el('url').textContent);el('note').textContent='已复制，请仅发给同行人。'}catch{el('note').textContent='请手动复制完整手机链接。'}};
function changeKey(id,clear){
  const map=id==='map',service=map?'高德':'DeepSeek';
  const secret=el(id+'Secret'),key=clear?'':secret.value.trim();
  if(!clear){
    if(!(map?/^[A-Za-z0-9]{32}$/:/^[A-Za-z0-9_~.+/=-]{12,512}$/).test(key)){
      message(map?'请粘贴 32 位高德 Web 服务 Key。':'请粘贴完整的 DeepSeek 密钥。',true);secret.focus();return;
    }
    if(map&&!el('mapAllowed').checked){
      message('共享前请确认高德已允许此用途。',true);el('mapAllowed').focus();return;
    }
  }
  if(!confirm(clear?'移除 '+service+' 密钥并撤销该服务的全部共享授权？':
     '确认保存 '+service+' 密钥？已授权账号将使用你的额度，费用由你承担。'))return;
  secret.value='';message('');
  run('ai-key','',JSON.stringify({[map?'mapKey':'key']:key,revision:drafts.get(id)||aiRevision}),'',id);
}
for(const id of ['ai','map']){
  el(id+'Save').onclick=()=>changeKey(id,false);
  el(id+'Clear').onclick=()=>changeKey(id,true);
}
el('limitsSave').onclick=()=>{
  const next={};
  for(const name of limitNames){
    const input=el('limit-'+name);
    if(!input.reportValidity())return;
    next[name]=input.valueAsNumber;
  }
  if(!confirm('为所有共享账号更新上限与预警线？已达到新上限的服务将暂停共享调用。'))return;
  run('ai-key','',JSON.stringify({limits:next,revision:drafts.get('limits')||aiRevision}),'','limits');
};
el('limitsCancel').onclick=()=>{el('limitsDetails').open=false;fillLimits()};
for(const id of editors){
  const details=el(id+'Details');
  details.ontoggle=()=>{
    if(details.open)drafts.set(id,aiRevision);
    else{drafts.delete(id);reset(id)}
  };
}
window.addEventListener('pagehide',closeEditors);
run('status');
