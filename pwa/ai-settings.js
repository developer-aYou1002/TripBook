// Same buttons on the chat composer, trip planner and revision screens.
// Static labels only. No itinerary or model-provided text enters this markup.
const modeOptions=[
 {name:'thinking',label:'深度思考',en:'DeepThink',
  icon:'<path d="M12 5a3 3 0 0 0-6-.2 4.2 4.2 0 0 0-2.5 6.5A4 4 0 0 0 5 18a3.5 3.5 0 0 0 7 .2V5zm0 0a3 3 0 0 1 6-.2 4.2 4.2 0 0 1 2.5 6.5A4 4 0 0 1 19 18a3.5 3.5 0 0 1-7 .2M6 5q0 3 2.6 3.4M18 5q0 3-2.6 3.4M5 18q0-3 3.2-3.5M19 18q0-3-3.2-3.5"/>',
  hint:'适合比较路线、安排复杂行程。等待可能更久，用量也会增加。'},
 {name:'web',label:'联网搜索',en:'Web Search',
  icon:'<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.2" ry="9.5"/><path d="M2.5 12h19"/>',
  hint:'可单独查询天气和公告。Flash 按需查资料，额外请求一次，可能增加费用。'}
];
const mapOption={name:'maps',label:'高德联查',en:'AMap',
 icon:'<path d="M19 10c0 5-7 11-7 11s-7-6-7-11a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/>',
 hint:'按需查天气、地点和路线。关闭会保留密钥，不影响联网搜索。'};
function modeIcon(option){
 return '<svg viewBox="0 0 24 24" aria-hidden="true">'+option.icon+'</svg>';
}
function modeButtons(){
 return '<div class="tb-ai-modes" role="group" aria-label="AI 模式">'+modeOptions.map(o=>
   '<button type="button" data-ai-mode="'+o.name+'" aria-pressed="'+modeOn(o.name)+'"><span>'+
   modeIcon(o)+o.label+'</span></button>').join('')+'</div>';
}
function paintModes(root,busy=false){
 for(const b of root.querySelectorAll('.tb-ai-modes [data-ai-mode]')){
   b.setAttribute('aria-pressed',String(modeOn(b.dataset.aiMode)));
   b.disabled=busy||!!modeWrite;
 }
}
// Rendered in the top layer, including above an open planner or conversation.
// Previously saved secrets never become markup, form values or placeholders.
function settings(done){
 if(panelAI)return;
 const dialog=panelAI=document.createElement('dialog');
 dialog.id='tb-ai-settings';dialog.setAttribute('aria-labelledby','tas-title');
 dialog.innerHTML='<header><strong id="tas-title">DeepSeek 设置</strong><button type="button" data-opt="close">完成</button></header>'+
   '<section><div class="tas-row"><strong data-opt="status">正在核对使用方式…</strong><button data-opt="refresh">刷新</button></div><p data-opt="hint"></p><p class="tas-quota" aria-live="polite" data-opt="quota" hidden></p></section>'+
   '<fieldset><legend>默认模型</legend><div class="tas-tabs">'+
   Object.entries(choices).map(([id,name])=>'<button type="button" data-model="'+id+'">'+name+'</button>').join('')+
   '</div></fieldset>'+
   '<section class="tas-network">'+[...modeOptions,mapOption].map(o=>
     '<div><button type="button" role="switch" aria-checked="false" data-opt="'+o.name+'" aria-describedby="tas-'+o.name+'-info">'+
       modeIcon(o)+'<span>'+o.label+' <small>'+o.en+'</small></span><i aria-hidden="true"></i></button>'+
       '<p id="tas-'+o.name+'-info">'+o.hint+'</p></div>').join('')+'</section>'+
   ['deepseek','amap'].map((id,i)=>'<section data-opt="'+id+'"><div class="tas-row"><strong>'+(i?'高德密钥 · 可选':'个人 API Key')+'</strong>'+
     '<button data-reset="'+id+'">移除</button></div><p></p>'+
     '<div class="tas-row"><input type="password" spellcheck="false" autocorrect="off" autocapitalize="none" autocomplete="off" maxlength="512" aria-label="'+(i?'高德 Web 服务 Key':'个人 DeepSeek API Key')+'">'+
     '<button data-save="'+id+'">保存</button></div></section>').join('')+
   '<div role="status" data-opt="msg"></div><button type="button" data-opt="probe">测试 DeepSeek 连接</button>'+
   '<footer>个人密钥仅加密保存在此设备的当前账号下。换机或清除网站数据后需要重新填写。</footer>';
 const get=name=>dialog.querySelector('[data-opt="'+name+'"]');
 const msg=(value,error=false)=>{get('msg').textContent=value;get('msg').classList.toggle('tas-error',error)};
 let checking=false,saving=false;
 const db={deepseek:get('deepseek'),amap:get('amap')};
 function paint(){
   get('status').textContent=unverified?'个人密钥 · 待核对':({unknown:'待核对使用方式',shared:'管理员提供',personal:'自行配置',waiting:'等待管理员配置'})[state];
   get('hint').textContent=unverified?'账号服务器未连接。每次直连前会请你确认。':({unknown:'请联网核对授权后再使用 AI。',shared:'经旅行手记服务器调用，费用由管理员承担。',waiting:'已获授权，服务器密钥尚未就绪。',personal:'直连 DeepSeek，使用你自己的额度。'})[state];
   for(const b of dialog.querySelectorAll('[data-model]'))b.setAttribute('aria-pressed',String(b.dataset.model===model()));
   const maps=get('maps'),ready=tools();
   maps.querySelector('small').textContent=mapStatus();
   maps.parentElement.classList.toggle('tas-live',ready);
   get('quota').hidden=!quotaNotice;
   get('quota').textContent=quotaNotice;
   dialog.querySelector('#tas-maps-info').textContent=!mapEnabled?'已暂停。保留授权和密钥，不影响联网搜索。':
     ready?(mapShared()?'管理员提供 · 通过账号服务器':'个人密钥 · 直连高德')+'，按需查天气、地点和路线。':
     mapState==='waiting'?'管理员尚未配置高德密钥。':mapState==='blocked'?'请联网核对高德授权。':
     '默认开启，配置高德密钥或获授权后生效。未配置也能用联网搜索。';
   for(const {name} of [...modeOptions,mapOption]){
     get(name).setAttribute('aria-checked',String(name==='maps'?mapEnabled:modeOn(name)));
     get(name).disabled=checking||saving||!!job||!!modeWrite||(name==='maps'&&readError);
   }
   for(const [id,row] of Object.entries(db)){
     const isMap=id==='amap',set=isMap?!!mapKey:personal();
     const usingAdmin=isMap?mapShared():shared();
     row.hidden=usingAdmin&&!set;
     row.querySelector('[data-reset]').hidden=!set;
     row.querySelector('p').textContent=set?(usingAdmin?'个人密钥已保留，当前不会使用。':'已加密保存，可粘贴新密钥替换。'):
       isMap?'请使用高德开放平台的 Web 服务 Key。':'请粘贴在 DeepSeek 开放平台创建的密钥。';
     const field=row.querySelector('input');
     field.placeholder=set?'粘贴新密钥替换':isMap?'Web 服务 Key':'DeepSeek API Key';
     field.parentNode.hidden=usingAdmin;
     if(usingAdmin)field.value='';
   }
   get('probe').disabled=checking||saving||!hasKey();
   get('probe').textContent=checking?'连接中…':'测试 DeepSeek 连接';
 }
 async function syncSource(){
   get('refresh').disabled=true;
   await refresh();paint();get('refresh').disabled=false;
   if(readError)msg('无法读取本机密钥。请刷新重试或重新填写。',true);
 }
 dialog.onclick=async e=>{
   const b=e.target.closest('button');if(!b||saving)return;
   const {opt,save,reset,model:pick}=b.dataset;
   if(opt==='close')return dialog.close();
   if(checking)return;
   msg('');
   try{
     if(opt==='refresh')return await syncSource();
     if(opt==='probe'){
       checking=true;paint();
       const result=await run('test');
       msg(result.available?'已连接 · '+choices[model()]:'连接成功，列表中未找到所选模型。',!result.available);
     }else if(opt==='web'||opt==='thinking'){
       saving=true;paint();await toggleMode(opt);
     }else if(opt==='maps'){
       saving=true;paint();await storePrivate(direct,mapKey,!mapEnabled);
     }else if(pick){
       setModel(pick);await book.flush();announce();
     }else if(save||reset){
       const id=save||reset,field=db[id].querySelector('input');
       if(save&&(id==='amap'?mapShared():shared()))return msg('当前使用管理员授权。',true);
       const value=reset?'':field.value.trim();
       if(reset&&!window.confirm('移除此账号在本机保存的'+(id==='amap'?'高德':'个人 DeepSeek')+'密钥？'))return;
       if(save&&id==='amap'&&/^sk-/i.test(value))return msg('请使用高德 Web 服务 Key。',true);
       if(save&&!/^[A-Za-z0-9_~.+/=-]{12,512}$/.test(value))return msg('请粘贴完整的 API Key。',true);
       if(readError&&!window.confirm('当前账号的本机密钥无法读取。保存会替换本机 DeepSeek 和高德两项密钥记录，继续吗？'))return;
       saving=true;paint();
       await storePrivate(id==='deepseek'?value:direct,id==='amap'?value:mapKey);
       field.value='';msg(reset?'已从本机移除':'已加密保存在本机');
     }
   }catch(e){msg(opt==='probe'?e.message:'设置未保存，请刷新核对本机密钥后重试。',true)}
   finally{checking=false;saving=false;paint()}
 };
 dialog.addEventListener('cancel',e=>{if(saving)e.preventDefault()});
 dialog.onclose=()=>{
   if(checking)cancel();
   for(const field of dialog.querySelectorAll('input'))field.value='';
   window.removeEventListener('tripbook-ai-source',paint);
   panelAI=null;dialog.remove();announce();if(typeof done==='function')done();
 };
 window.addEventListener('tripbook-ai-source',paint);
 document.body.append(dialog);paint();dialog.showModal();void syncSource();
}
