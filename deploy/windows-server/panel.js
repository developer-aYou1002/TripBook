'use strict';
const el=id=>document.getElementById(id);
const token=new URLSearchParams(location.hash.slice(1)).get('control');
history.replaceState(null,'','/');
let inProgress=false,aiRevision='';
function showAi(ai){
  if(aiRevision!==ai.revision)el('aiNote').textContent='';
  aiRevision=ai.revision;
  el('aiStatus').textContent=ai.configured?'已配置 · 已授权 '+ai.count+' 人':'未配置';
  el('aiClear').hidden=!ai.configured;
}
async function refreshAi(manual){
  if(inProgress||document.hidden||el('live').hidden||!token||(!manual&&el('aiDetails').open))return;
  const before=aiRevision;
  try{
    const res=await fetch('/status',{headers:{Authorization:'Bearer '+token},redirect:'error',credentials:'omit',cache:'no-store'});
    if(!res.ok)throw Error();
    const data=await res.json();
    if(!inProgress&&before===aiRevision&&(manual||!el('aiDetails').open))showAi(data.ai);
  }catch{if(manual)el('aiNote').textContent='刷新失败，请重新打开管理页。'}
}
el('aiRefresh').onclick=()=>refreshAi(true);
document.addEventListener('visibilitychange',()=>refreshAi(false));
setInterval(()=>refreshAi(false),30000);
function display(data){
  el('version').textContent=data.version;
  el('title').textContent=data.running?'本机服务已启动':'开始迁移到这台电脑';
  el('live').hidden=!data.running;el('install').hidden=data.running;
  el('exit').hidden=false;
  el('notice').textContent=data.warning||'';
  if(!data.running)return;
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
async function run(op,origin='',file,unlock=''){
  if(inProgress)return;
  inProgress=true;
  document.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{
    if(!token)throw Error('请双击「打开管理页.cmd」重新打开。');
    if(op==='install'&&(!origin||!file||!unlock))throw Error('请先选择备份，填写解锁码和公网地址。');
    if(origin&&!/^[\x21-\x7e]+$/.test(origin))throw Error('请复制真实的英文 HTTPS 地址与远程端口。');
    if(op==='install')el('notice').textContent='正在初始化数据库和校验数据，请保留此窗口…';
    const headers={Authorization:'Bearer '+token};
    if(origin)headers['X-TripBook-Origin']=origin;
    if(unlock)headers['X-TripBook-Unlock']=unlock;
    const res=await fetch('/'+op,{method:op==='status'?'GET':'POST',headers,body:file,redirect:'error',credentials:'omit'});
    if(res.status===403)throw Error('本次管理凭据已失效，请双击「打开管理页.cmd」。');
    const data=await res.json();
    if(!res.ok)throw Error(data.error||'操作未完成');
    if(op==='ai-key'){
      showAi(data.ai);
      el('aiDetails').open=false;
      el('aiNote').textContent=data.ai.configured?'已保存。请在安卓端测试连接，确认密钥有效。':'已移除，所有账号均使用自己的密钥。';
    }
    if(data.stopped){
      el('install').hidden=el('live').hidden=el('exit').hidden=true;
      el('title').textContent='已请求安全停止';
      el('hint').textContent='请关闭樱花隧道并等待服务窗口退出。';
      el('notice').textContent='';return;
    }
    display(data);
    el('file').value=el('unlock').value=el('next').value='';
  }catch(e){el(op==='ai-key'?'aiNote':'notice').textContent=e instanceof TypeError?'管理服务暂时不可用，请重新打开管理页。':e.message}
  finally{inProgress=false;document.querySelectorAll('button').forEach(b=>b.disabled=false)}
}
el('go').onclick=()=>run('install',el('origin').value.trim(),el('file').files[0],el('unlock').value.trim());
el('change').onclick=()=>{if(confirm('确认已备份手机本机资料，并将入口改为所填地址？'))run('address',el('next').value.trim())};
el('backup').onclick=()=>run('backup');
el('exit').onclick=()=>{if(confirm('请先暂停樱花隧道。停止后手机将暂停同步，确认继续？'))run('stop')};
el('copy').onclick=async()=>{try{await navigator.clipboard.writeText(el('url').textContent);el('note').textContent='已复制，请仅发给同行人。'}catch{el('note').textContent='请手动复制完整手机链接。'}};
function changeAi(clear){
  const key=clear?'':el('aiSecret').value.trim();
  if(!clear&&!/^[A-Za-z0-9_~.+/=-]{12,512}$/.test(key)){
    el('aiNote').textContent='请粘贴完整的 DeepSeek 密钥。';return;
  }
  if(!confirm(clear?'移除共享密钥并撤销全部 AI 授权？':'允许获授权的账号使用此密钥并由你付费？'))return;
  el('aiSecret').value='';el('aiNote').textContent='';
  run('ai-key','',JSON.stringify({key,revision:aiRevision}));
}
el('aiSave').onclick=()=>changeAi(false);
el('aiClear').onclick=()=>changeAi(true);
el('aiDetails').ontoggle=()=>{if(!el('aiDetails').open)el('aiSecret').value=''};
window.addEventListener('pagehide',()=>{el('aiSecret').value=''});
run('status');
