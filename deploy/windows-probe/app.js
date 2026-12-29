'use strict';
const $=id=>document.getElementById(id);
const host=location.hostname;
const params=new URLSearchParams(location.hash.slice(1));
const local=host==='127.0.0.1' && location.protocol==='http:' && params.has('control');
const key=params.get(local?'control':'check')||'';
const os=/iPhone|iPad|iPod/.test(navigator.userAgent)?'ios':/Android/i.test(navigator.userAgent)?'android':'other';
const device={ios:'iPhone',android:'安卓',other:'其他浏览器'}[os];
const networks={wifi:'Wi-Fi',cell:'移动数据'};
const buttons=Array.from(document.querySelectorAll('[data-network]'));
let tally='', network='', inProgress=false, report='', lastSite='', busy=false, selfCheck=false;
const checks=[
  ['服务入口',local?'本机网页与接口':'当前 HTTPS 地址','/probe/edge',null,v=>v.ok===true&&v.service==='tripbook-probe'&&v.version==='3.6.2'],
  ['临时数据库','读取本机测试表','/v1/health',null,v=>v.service==='tripbook'&&v.protocol===1],
  ['注册连接','只发固定探测内容，不注册','/v1/auth/register',{probe:'connection'},v=>v.service==='tripbook'&&v.registration==='invite'],
  ['模拟读写','写入行程、读回并撤销','/probe/roundtrip',{probe:'roundtrip'},v=>v.ok===true],
];
function show(title,help){$('summary').textContent=title;$('help').textContent=help}
function step(i,status='待检测',explanation=checks[i][1],kind=''){
  const row=$('steps').children[i];
  row.className='step '+kind;
  row.querySelector('.dot').textContent=kind==='success'?'✓':kind==='fail'?'!':'0'+(i+1);
  row.querySelector('.result').textContent=status;
  row.querySelector('.detail').textContent=explanation;
}
const problem=(status,hint)=>Object.assign(new Error(hint),{status});
async function api(path,body,run,verify=()=>true){
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),11000);
  try{
    const headers={Accept:'application/json',Authorization:'Bearer '+key};
    if(run) headers['X-TripBook-Run']=run;
    const options={headers,credentials:'omit',redirect:'error',signal:c.signal,cache:'no-store'};
    if(body){headers['Content-Type']='application/json';options.method='POST';options.body=JSON.stringify(body)}
    const res=await fetch(path,options);
    if(!res.ok){
      const hint={400:'请求内容或地址不正确',401:'检测链接失效，请重新扫码',403:'访问被拒绝，请核对隧道认证',409:'检测记录不完整，请重新检测',429:'检测频繁，请等一分钟',503:'临时服务忙，请重试'}[res.status];
      throw problem('HTTP '+res.status,hint||'请检查节点和电脑服务');
    }
    const obj=await res.json().catch(()=>null);
    if(!res.headers.get('Content-Type')?.startsWith('application/json')||!obj||!verify(obj))
      throw problem('响应异常','请检查是否出现了隧道认证页');
    return obj;
  }catch(e){
    if(e.status)throw e;
    throw problem(c.signal.aborted?'超时':'未连接','请核对网络、隧道和电脑状态');
  }finally{clearTimeout(timer)}
}
function pick(id){
  if(inProgress)return;
  network=id;
  buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.network===id)));
  $('copy').hidden=$('manual').hidden=true;
  $('feedback').textContent='';$('duration').textContent=device;
  $('run').disabled=false;$('run').textContent='开始检测';
  checks.forEach((_,i)=>step(i));
  show('准备检测 '+networks[id],'确认 VPN 已关闭，手机已使用所选网络。');
}
async function run(){
  if(inProgress||(!local&&!network))return;
  inProgress=true;buttons.forEach(b=>b.disabled=true);
  $('generate').disabled=$('run').disabled=true;
  $('copy').hidden=$('manual').hidden=true;
  $('feedback').textContent='';$('duration').textContent='计时中';
  const id=Array.from(crypto.getRandomValues(new Uint8Array(12)),n=>n.toString(16).padStart(2,'0')).join('');
  const now=new Date(),start=performance.now(),details=[];
  show('正在检测连接…','请保持页面打开。检测只使用模拟行程。');
  checks.forEach((_,i)=>step(i));
  let ok=true;
  for(const [i,[label,desc,path,body,verify]] of checks.entries()){
    step(i,'检测中',desc,'running');
    const before=performance.now();
    try{
      await api(path,body,id,verify);
      const ms=Math.round(performance.now()-before)+' ms';
      step(i,ms,desc,'success');
      details.push(label+' 通过 '+ms);
    }catch(e){
      ok=false;
      step(i,e.status,e.message,'fail');
      details.push(label+' '+e.status);
    }
  }
  if(!local){
    try{
      await api('/probe/report',{os,network,ok},id,v=>v.received===true);
      details.push('结果回传成功');
    }catch(e){
      ok=false;details.push('结果回传失败 '+e.status);
      $('feedback').textContent='回传未完成 · '+e.status+'。'+e.message;
    }
  }
  const elapsed=performance.now()-start;
  const duration=elapsed<1000?Math.round(elapsed)+' ms':(elapsed/1000).toFixed(1)+' 秒';
  $('duration').textContent=local?duration:device+' · '+duration;
  if(local){
    selfCheck=ok;
    $('generate').disabled=!ok;
    if(ok) show('本机检测通过',localHint());
    else show('本机检测未通过','请核对下方结果。暂时不要开启外网隧道。');
  }else{
    if(ok)show('本次检测通过',os==='other'?'请改用安卓浏览器或 iPhone Safari 完成四项验收。':'已回传电脑。请在手机设置中切换另一种网络，再重新选择标签检测。');
    else show('有项目未通过','请检查下方提示，核对网络和樱花授权后重试。');
  }
  report=['TripBook 3.6.2 · '+$('summary').textContent,now.toISOString(),
    local?'本机自检':device+' / '+networks[network],...details].join('\n');
  $('run').textContent='重新检测';$('run').disabled=false;
  $('copy').hidden=false;buttons.forEach(b=>b.disabled=false);
  inProgress=false;
}
function hint(msg,bad=false){$('linkHint').textContent=msg;$('linkHint').classList.toggle('warn',bad)}
async function generate(){
  if(!selfCheck)return;
  const address=$('address').value.trim();
  if(lastSite && address.replace(/\/$/,'')!==lastSite && !confirm('更换地址将清空四项记录并使原二维码失效。继续吗？'))return;
  $('generate').disabled=true;
  try{
    const data=await api('/local/link',{address},null,v=>typeof v.url==='string'&&v.svg?.startsWith('<svg'));
    lastSite=new URL(data.url).origin;
    $('mobileLink').value=data.url;
    $('qr').innerHTML=data.svg;
    $('shareReady').hidden=false;$('before').hidden=true;
    hint('仅限本次运行。手机扫码前请关闭 VPN。');
    await refresh();
  }catch(e){
    $('shareReady').hidden=true;$('before').hidden=false;
    hint(e.status==='HTTP 400'?'请输入 https:// 开头的 nyat.app 子域名和实际远程端口。':e.message,true);
  }finally{$('generate').disabled=!selfCheck}
}
function localHint(){
  if($('count').textContent==='4 / 4')return '四组浏览器测试已完成。请复制汇总结果，先停隧道，再停止检测。';
  return lastSite?'扫码后分别测试两种网络。手机结果会自动出现在下方。':'下一步，配置樱花隧道，生成两部手机共用的测试码。';
}
function drawRows(records){
  const lines=[];
  const list=$('tracks');list.replaceChildren();
  let count=0;
  for(const [platform,name] of [['android','安卓'],['ios','iPhone']]){
    for(const [net,label] of Object.entries(networks)){
      const record=records.find(r=>r.os===platform&&r.network===net);
      const item=document.createElement('div'), state=document.createElement('b');
      item.append(name+' '+label,state);
      if(record?.ok){item.className='pass';state.textContent='通过';count++}
      else if(record){item.className='failed';state.textContent='重试'}
      else state.textContent='待测';
      lines.push(name+' '+label+' '+state.textContent+(record?' · '+new Date(record.time).toISOString():''));
      list.append(item);
    }
  }
  $('count').textContent=count+' / 4';
  tally='\n手机浏览器 '+count+' / 4\n'+lines.join('\n');
  if(selfCheck&&!inProgress)$('help').textContent=localHint();
  $('refresh').textContent=count===4?'四组浏览器结果均已通过。请保存结果，先关测试隧道，再停止检测。':'每 4 秒刷新，显示每组最新结果。程序停止后清空。';
}
async function refresh(){
  if(busy)return;
  busy=true;
  try{
    const data=await api('/local/status',null,null,v=>v.service==='tripbook-probe'&&Array.isArray(v.results));
    drawRows(data.results);
    if(data.site&&!lastSite&&!$('address').value){lastSite=data.site;$('address').value=data.site}
  }catch{
    $('refresh').textContent='已失去连接，以下次成功刷新为准。';
    tally='\n电脑检测服务已断开'; $('count').textContent='离线';$('shareReady').hidden=true;
  }finally{busy=false}
}
function init(){
  if(!/^[A-Za-z0-9_-]{32}$/.test(key)){
    show('请使用专属检测链接','电脑请双击「打开检测页.cmd」，手机请扫描电脑上生成的二维码。');return;
  }
  if(!local && (!isSecureContext||location.protocol!=='https:'||!host.endsWith('.nyat.app'))){
    show('需要可信的 HTTPS 地址','请检查樱花的子域绑定和证书，不要忽略证书警告。');return;
  }
  $('panel').hidden=false;
  checks.forEach(([name],i)=>{
    const row=document.createElement('div');
    row.innerHTML='<span class="dot"></span><div class="description"><div class="step-top"><b></b><span class="result"></span></div><div class="detail"></div></div>';
    row.querySelector('b').textContent=name;
    $('steps').append(row);step(i);
  });
  $('run').onclick=run;
  $('copy').onclick=async()=>{
    try{await navigator.clipboard.writeText(report+tally);$('feedback').textContent='已复制结果，不含链接或密钥。'}
    catch{$('manual').value=report+tally;$('manual').hidden=false;$('manual').select();$('feedback').textContent='请手动复制下方结果。'}
  };
  if(local){
    document.body.classList.add('control');
    $('copy').textContent='复制汇总';
    $('mode').textContent='Windows　/　电脑控制页';
    $('progress').hidden=$('share').hidden=false;
    $('address').oninput=()=>{$('shareReady').hidden=true;$('before').hidden=false;hint('输入后点击生成，仅限本人使用。')};
    $('address').onkeydown=e=>{if(e.key==='Enter'&&!$('generate').disabled)generate()};
    $('generate').onclick=generate;
    $('linkCopy').onclick=async()=>{
      try{await navigator.clipboard.writeText($('mobileLink').value);hint('已复制临时链接，只发到自己的测试手机。')}
      catch{$('mobileLink').select();hint('请按 Ctrl+C 复制链接。')}
    };
    drawRows([]);refresh();setInterval(refresh,4000);run();
  }else{
    $('mode').textContent='樱花隧道　/　手机实测';
    $('network').hidden=false;
    $('duration').textContent=device;$('run').disabled=true;
    $('checksTitle').textContent='当前网络';
    buttons.forEach(b=>b.onclick=()=>pick(b.dataset.network));
    show('选择当前网络','请先关闭 VPN。Wi-Fi 和移动数据需要分别测试。');
  }
}
init();
