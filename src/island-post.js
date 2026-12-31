;(()=>{
 const home=document.querySelector('.book-home');
 home.innerHTML='<span style="font-size:23px;margin-right:5px">‹</span><span style="font-weight:750">旅行库</span>';
 home.onclick=IslandHost.exit;
 home.setAttribute('aria-label','返回旅行库');
 const block=byId('backupDialog'),msg=byId('offlineAccess');
 msg.textContent='此行程已内置，可离线使用。整库自动备份请在「我的」中设置。';
 const footer=document.querySelector('.foot p');if(footer)footer.textContent='两人参考费用。地图需联网，班次与交通管制请行前核对。';
 const original=statusLocal;
 statusLocal=function(problem=''){
   original(problem.replace('当前浏览器无法保存','当前手机无法保存'));
   if(!problem)byId('storeMessage').textContent=byId('storageNote').textContent='此旅行保存在本机。导出 HTML 可在支持脚本的浏览器离线使用。';
 };
 if(!lockedSave)statusLocal();
 // 从清单、随行或编排页按系统返回键时逐级返回。
 window.tripBack=()=>{
   const modal=Array.from(document.querySelectorAll('dialog[open]')).at(-1);
   if(modal){modal.close();return}
   if(document.body.classList.contains('compact')){changeView(false);journal.update();return}
   if(document.body.dataset.page!=='top')journal.go('top');else IslandHost.exit();
 };
 window.onNative=(type,payload)=>{
   if(type==='islandFile'&&block.open){
     byId('backupFile').onchange({target:{files:[new File([payload],'南澳备份.json',{type:'application/json'})]}});
   }
   if(type==='message'){byId('backupInfo').textContent=payload;if(!block.open)showSnack(payload)}};
 const originalClick=byId('openBackup').onclick;
 byId('openBackup').onclick=()=>{
   originalClick();byId('storeMessage').textContent=byId('storageNote').textContent;
 };
 const old=byId('backupAgain');if(old)old.onclick=()=>byId('openBackup').click();

 const info=make('button','','tips-note');
 info.type='button';info.innerHTML='<b>返程试算</b><span></span><strong>›</strong>';
 info.style.cssText='display:flex;align-items:center;gap:10px;width:100%;font-size:13px;padding:13px 0;text-align:left;color:#1764ef';
 info.querySelector('span').style.cssText='flex:1;color:#536881';
 byId('homeRide').after(info);
 function notice(){
  const f=returnForecast();
  info.querySelector('span').textContent=f.incomplete?'请先补齐返程交通':f.arrival>f.target?'晚于到站目标 '+(f.arrival-f.target)+' 分钟':'如果堵车，还剩多久进站？';
 }
 const refresh=refreshPlanner;
 refreshPlanner=function(){refresh();notice()};notice();
 const trial=make('dialog');trial.id='testReturn';trial.setAttribute('aria-label','返程延误试算');
 trial.innerHTML='<div style="display:flex;align-items:center;justify-content:space-between"><b style="font-size:19px">返程延误试算</b><button type="button" aria-label="关闭" style="font-size:24px;width:40px">×</button></div><p class="trialRoute" style="font-size:14px;line-height:1.7"></p><div style="background:#12366f;color:white;padding:16px;border-radius:16px;margin-block:15px"><small>预计到达汕头站</small><div class="trialTime" style="font-size:30px;font-weight:bold"></div><p class="trialResult" style="font-size:14px;margin:0;color:white"></p></div><label style="display:block;font-size:15px;color:#12366f">额外延误　<b id="lateValue"></b><input type="range" min="0" max="150" step="5" value="30" style="width:100%;padding:0;min-height:42px;accent-color:#1764ef"></label><p style="font-size:13px;line-height:1.7;color:#536881" id="lateHelp"></p><div style="display:flex;gap:8px"><button type="button" style="flex:1;background:#e8f1ff;border-radius:12px;padding:12px;color:#12366f">出行清单</button><button type="button" style="flex:1;background:#1764ef;color:white;border-radius:12px;padding:12px">调整返程</button></div>';
 document.body.append(trial);
 const buttons=trial.querySelectorAll('button'),slider=trial.querySelector('input');
 buttons[0].onclick=()=>trial.close();
 buttons[1].onclick=()=>{trial.close();journal.go('checklist')};
 buttons[2].onclick=()=>{trial.close();journal.go('return')};
 const simulate=()=>{
  const f=returnForecast(),extra=+slider.value,arr=f.arrival+extra,remain=f.departure-arr,late=arr-f.target;
  byId('lateValue').textContent=extra+' 分钟';
  trial.querySelector('.trialTime').textContent=showTime(arr);
  trial.querySelector('.trialResult').textContent=(remain>0?'距开车 '+remain+' 分钟':'已经到达或超过发车时间')+' · '+(late>0?'晚于目标 '+late+' 分钟':(late===0?'刚好达到目标':'早于目标 '+(-late)+' 分钟'));
  trial.querySelector('.trialRoute').textContent=rideName()+' · '+showTime(f.leave)+' 开始返程。目标 '+showTime(f.target)+' 到站，'+showTime(f.departure)+' 发车。';
  byId('lateHelp').textContent=(byCar()&&!confirmed()?'约车待确认，按公交准备，'+showTime(Math.max(0,busFallback(f.target)))+' 前到公交站。':'')+(model.active==='A'?'提前退房，确认行李取回时间。':'从市区退房时带齐行李。')+'按现有日程额外增加延误，未查询实时路况。试算不会改动原行程。';
 };
 slider.oninput=simulate;
 info.onclick=()=>{const f=returnForecast();if(f.incomplete||!f.rows.length)return journal.go('return');slider.value='30';simulate();trial.showModal()};

 // 入口参数只处理一次，导入后刷新时应尊重文件内的当前方案。
 const reload=performance.getEntriesByType('navigation')[0]?.type==='reload';
 const params=new URLSearchParams(reload?'':location.search),selected=params.get('plan'),tab=params.get('tab');
 if(['A','B'].includes(selected)&&model.active!==selected){
   if(model.lockedPlan)showSnack('已锁定方案 '+model.active+'，如需更换请在总览操作。');
   else chooseIslandPlan(selected);
 }
 if(tab==='budget')journal.go('budget');
 if(tab==='export')byId('openBackup').click();
 document.getElementById('islandLoading')?.remove();
})();
