export function page(nonce) {
  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#f4f6f2"><link rel="icon" href="data:,">
<title>TripBook · 手机直连测试</title>
<style nonce="${nonce}">
*{box-sizing:border-box}
body{margin:0;color:#152e32;background:#f4f6f2;font:15px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
main{width:min(100%,492px);margin:auto;padding:clamp(18px,6vw,32px) 20px calc(18px + env(safe-area-inset-bottom))}
header,.name,.line,.actions,footer,.timing{display:flex;align-items:center;justify-content:space-between}
.name{gap:9px;font:bold 21px Georgia,serif;letter-spacing:-.7px}
.version,footer,.timing{font-size:12px;color:#50676a;font-variant-numeric:tabular-nums}
.version{font-weight:600;letter-spacing:.8px}
.hero{position:relative;overflow:hidden;background:#103f43;color:white;border-radius:23px;padding:22px 21px;margin:24px 0 17px}
.hero>svg{position:absolute;right:0;top:0;width:112px;height:88px}
.over{font-size:13px;color:#b4e4d9;letter-spacing:1.8px}
h1{font-size:clamp(24px,6.8vw,30px);letter-spacing:.3px;line-height:1.25;margin:23px 0 14px;position:relative}
#hint{font-size:14px;color:#e2f3f0;min-height:3.2em;margin:0}
.group{border-radius:22px;border:1px solid #dfe6df;background:white;padding:2px 17px}
.row{padding:16px 0;display:grid;align-items:center;gap:12px;grid-template-columns:30px 1fr}
.row+.row{border-top:1px solid #e8ece7}
.mark{border-radius:50%;display:grid;place-items:center;width:30px;height:30px;background:#f1f4f3;color:#567276;font:600 13px system-ui}
.good .mark{background:#dcf5ea;color:#097457;font-size:18px}
.bad .mark{background:#ffebdf;color:#af481c;font-size:18px}
b{font-size:15px}
small{display:block;margin-top:2px;color:#617477;font-size:12px;line-height:1.65}
.state{font-size:13px;color:#5a7173;font-weight:600;font-variant-numeric:tabular-nums}
.good .state{color:#077259}.bad .state{color:#ad4319}
.timing{padding:13px 3px 20px}
button{appearance:none;cursor:pointer;min-height:50px;border:1px solid #c9d7d3;border-radius:16px;background:transparent;color:#13484a;font:600 15px system-ui;padding:10px 5px;flex:1}
button:focus-visible{outline:3px solid #e59545}button:disabled{opacity:.55}
.actions{gap:10px}#copy{background:#115857;color:white;border-color:transparent;flex:1.3}
footer{margin:15px 0;justify-content:center;gap:5px}
#message{text-align:center;font-size:13px;margin-top:8px;white-space:pre-line}
#message:empty{display:none}
@media(max-width:350px){main{padding-left:14px;padding-right:14px}.hero{margin:15px 0;padding:17px}.group{padding:1px 12px}.row{gap:9px;padding:13px 0}}
</style></head>
<body><main>
<header><div class="name"><svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="10" fill="#105653"/><path d="m6 23 7-12 4 7 3-4 6 9" fill="none" stroke="#e1f2dd" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="21" cy="9" r="3.2" fill="#ffc681"/></svg>TripBook</div><span class="version">V3.6.2 · 连通性测试</span></header>
<section class="hero" aria-live="polite">
<svg viewBox="0 0 112 88" aria-hidden="true"><circle cx="88" cy="3" r="35" fill="#fec588"/><path d="M7 21Q48 2 49 35T119 49" fill="none" stroke="#94d3c1" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="4 5"/><path d="m13 19 23-10-9 23-3-10z" fill="#d1efe5"/></svg>
<div class="over">手机直连测试</div><h1 id="title">正在检测连接…</h1><p id="hint">请保持页面打开，首次唤醒数据库可能需要几秒。</p></section>
<noscript>请启用 JavaScript 后刷新，再开始检测。</noscript>
<div class="group">
${['Cloudflare 入口','Neon 数据库','注册连接'].map((name,i) =>
  '<div class="row"><span class="mark" aria-hidden="true">0'+(i+1)+'</span><div><div class="line"><b>'+name+'</b><span class="state">等待中</span></div><small></small></div></div>'
).join('')}
</div>
<div class="timing"><span id="stamp">本次检测</span><span id="time">计时中</span></div>
<div class="actions"><button id="retry" disabled>重新检测</button><button id="copy" disabled>复制结果</button></div>
<div id="message" role="status"></div>
<footer><svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true"><path d="M7 1 1 3v5q1 5 6 7 5-2 6-7V3ZM4 8l2 2 4-4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>无需登录，不创建账号，不消耗邀请码</footer>
</main>
<script nonce="${nonce}">
'use strict';
const byId=id=>document.getElementById(id);
const paths=['/edge','/v1/health','/v1/auth/register'];
const desc=['手机到 Cloudflare','只读检查数据库连接','模拟 App 检查，不发送注册信息'];
const rows=Array.from(document.querySelectorAll('.row'));
const retry=byId('retry'),copy=byId('copy');
let report='';
function draw(i,ok,state,detail){
  const row=rows[i];
  row.className='row '+(ok===null?'':ok?'good':'bad');
  row.querySelector('.mark').textContent=ok===null?'0'+(i+1):ok?'✓':'!';
  row.querySelector('.state').textContent=state;
  row.querySelector('small').textContent=detail;
}
async function test(path,i){
  const start=performance.now();
  const c=new AbortController();
  const timer=setTimeout(()=>c.abort(),16000);
  try{
    const options={credentials:'omit',cache:'no-store',redirect:'error',signal:c.signal};
    if(i===2)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:'{"probe":"connection"}'});
    const response=await fetch(path,options);
    const data=await response.json().catch(()=>null);
    const valid=i===0 ? data?.service==='tripbook-check' && data.version==='3.6.2'
      : data?.service==='tripbook' && (i===1?data.protocol===1:data.registration==='invite');
    const ms=Math.round(performance.now()-start);
    if(response.status===200 && valid){
      draw(i,true,'通过',desc[i]+' · '+ms+' ms');
      return true;
    }
    let label=response.status===200?'响应异常':'HTTP '+response.status;
    let reason='入口未返回预期结果';
    if(response.status===502 && data?.error==='upstream' && Number.isInteger(data.status)){
      label='上游 '+data.status;reason='Cloudflare 已连接，Neon 返回错误';
    }else if(data?.error==='unreachable'||data?.error==='timeout'){
      reason='Cloudflare 连接 Neon 失败';
    }else if(response.status===429){reason='检测频繁，请等一分钟再试'}
    draw(i,false,label,reason);
  }catch(e){draw(i,false,c.signal.aborted?'超时':'未连通','请检查网络后重新检测')}
  finally{clearTimeout(timer)}
  return false;
}
async function run(){
  retry.disabled=copy.disabled=true;byId('message').textContent='';report='';
  byId('title').textContent='正在检测连接…';
  byId('hint').textContent='请保持页面打开，首次唤醒数据库可能需要几秒。';
  byId('time').textContent='计时中';
  const now=new Date();
  byId('stamp').textContent=now.toLocaleTimeString('zh-CN',{hour12:false})+' · 本地时间';
  rows.forEach((row,i)=>draw(i,null,'检测中',desc[i]));
  const start=performance.now();
  const results=await Promise.all(paths.map(test));
  const done=results.every(Boolean);
  byId('title').textContent=done?'三项全部通过':'有连接未通过';
  byId('hint').textContent=done?'请复制结果并注明当前网络。切换 Wi-Fi 或移动数据后，再检测一次。':'请复制结果并注明当前网络。切换网络后重试，暂时不用填写任何账号信息。';
  byId('time').textContent='耗时 '+((performance.now()-start)/1000).toFixed(1)+' 秒';
  report=['TripBook 3.6.2 · '+byId('title').textContent,now.toISOString(),...rows.map(row=>['b','.state','small'].map(sel=>row.querySelector(sel).textContent).join(' · '))].join('\\n');
  retry.disabled=copy.disabled=false;
}
copy.onclick=async()=>{
  try{await navigator.clipboard.writeText(report);byId('message').textContent='已复制，请在发送时注明使用的网络。'}
  catch(e){byId('message').textContent='请长按复制或截图。\\n'+report}
};
retry.onclick=run;
run();
</script></body></html>`;
}
