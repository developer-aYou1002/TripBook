// 用户输入与模型草稿只留在当前页面内存。全新旅行确认后才写入数据库。
const AI=(()=>{
 const enabled=()=>!standalone&&DS.enabled;
 const clockToday=()=>{const d=new Date();return T.iso(new Date(+d-d.getTimezoneOffset()*60000))};
 const blank=()=>({origin:'',destination:'',start:plus(clockToday(),1),dayCount:2,people:2,budget:'',planCount:2,
    fixed:[],departure:'',station:'',buffer:90,likes:[],free:'',pace:'适中',transport:'公共交通优先'});
 const ways=['公共交通优先','公交与打车结合','高铁为主','全程自驾','步行优先','不限交通'];
 const interests=['自然风景','特色美食','人文古迹','亲子友好','海边日落','摄影打卡','少走路','避开人潮'];
 let draft=blank(),preview=null,stage='form',revision=null,alertText='',from='home',planView=0,loading=0,seconds=0,timer=null,request=null,modelCheck='';
 let checkVersion=0;
 let nativePlanner=false,step=0,saveMode='cloud';
 const web=()=>!standalone&&window.TripAI;
 const refreshSource=()=>{if(web())web().refresh().catch(()=>{})};
 const resume=()=>{if(!document.hidden&&page==='ai'&&['form','edit','confirm'].includes(stage))refreshSource()};
 window.addEventListener('online',resume);
 document.addEventListener('visibilitychange',resume);
 const viewer=()=>web()&&revision&&window.TripSync?.status(revision.base.id).viewers;
 const localNotice=()=>viewer()?message('这趟共享旅行只读。调整只保存在本机，不会同步给同行人。'):'';
 const pick=(items,value,action)=>items.map((s,i)=>btn(action+':'+i,s,value===s?'selected':'','', 'aria-pressed="'+(s===value)+'"')).join('');
 const cover=`<svg viewBox="0 0 136 110" aria-hidden="true" class="flight"><circle cx="109" cy="36" r="30" fill="#e8b775"/><path d="M-4 115Q18 93 23 77T60 70Q73 80 60 90T42 75Q42 59 84 31" stroke="#feffed" stroke-width="1.6" stroke-dasharray="4 5" fill="none"/><path fill="#fcf8e9" d="M72 27l43-14-20 40-6-16z"/><path fill="#87caff" d="M89 37l26-24-30 20-3 11z"/><circle cx="24" cy="77" r="5" stroke="#dfedff" stroke-width="2" fill="#1764ef"/></svg>`;
 function keyButton(){
   if(web())return btn('aiSetup',DS.hasKey()?(DS.shared()?'管理员提供':'个人密钥'):'AI 设置','pill','setup');
   return btn('aiSetup',DS.hasKey()?'已配置 · '+DS.choices[DS.model()]:'设置密钥','pill','setup');
 }
 const title=label=>sectionTop(label,'aiBack',stage==='busy'?'':keyButton());
 const header=(name,lead)=>`<div class="aiCover">${cover}<div><small>${icon('spark')} DeepSeek · ${DS.choices[DS.model()]}</small><h1>${text(name)}</h1><p>${text(lead)}</p></div></div>`;
 const part=(name,html,side='')=>`<section class="card aiBox"><div class="row"><h3>${text(name)}</h3>${side}</div>${html}</section>`;
 const cap=(l,items)=>`<div class="labelText">${text(l)}</div><div class="dsOpts">${items}</div>`;
 const quick=()=>web()?web().modeButtons():'';
 const fine=()=>{
   if(!web())return hint(WebReferences.notice()+(DS.shared()?'经账号服务器转发给 DeepSeek，管理员付费。':'用本机个人密钥直连 DeepSeek，个人付费。')+'车次、票价和路况请另行核实。');
   const billing=DS.hasKey()?(DS.shared()?'经旅行手记服务器转发，管理员付费。':'使用个人密钥直连 DeepSeek，费用由你承担。'):
     !navigator.onLine?'当前离线，联网后可继续规划。':DS.shared()?'等待管理员配置密钥。':'请在 AI 设置中确认可用的密钥。';
   const modes=DS.webSearch()?(PlannerModes.deep()?'先联网搜索，再深度思考，用量可能增加。':'联网搜索会额外请求 Flash，用量可能增加。'):PlannerModes.deep()?'深度思考可能增加等待时间和用量。':'';
   return '<p class="hint dsBilling">'+modes+billing+'</p>';
 };
 function setup(tip=''){
   if(web())return web().settings();
   const has=DS.hasKey(),shared=DS.shared(),personal=DS.personal(),online=WebReferences.enabled();
   const notice=shared?(has?'管理员提供 · 请求经账号服务器转发，管理员付费。':'共享已暂停，请联系管理员。'):
     (personal?'个人密钥 · 已加密保存在本机。':'请在这台手机上设置自己的 DeepSeek API Key。');
   modal('DeepSeek 设置',`<div id="aiSettings"></div>${message(tip||notice,!!tip&&!has)}
   <div class="keyBtns">${!shared?btn('aiEditKey',personal?'更换密钥':'添加 API Key','primary full','lock'):''}${has?btn('aiTest','测试连接',shared?'primary full':'outline full','spark'):''}</div>
   ${!shared?'<a class="deepLink" href="https://platform.deepseek.com/api_keys">前往 DeepSeek 开放平台获取密钥 ↗</a>':''}
   <button type="button" data-a="aiThink" role="switch" class="dsModel ${PlannerModes.deep()?'selected':''}" aria-checked="${PlannerModes.deep()}"><div><b>深度思考 · DeepThink</b><small>适合比较路线和安排复杂行程，可能增加等待时间和用量。</small></div>${PlannerModes.deep()?icon('check'):''}</button>
   <button type="button" data-a="aiSearch" role="switch" class="dsModel ${online?'selected':''}" aria-checked="${online}"><div><b>联网搜索 · Web Search</b><small>对话和规划前用 Flash 按需查资料，可能增加一次请求和费用。</small></div>${online?icon('check'):''}</button>
   <h3>选择模型</h3>${Object.entries(DS.choices).map(([id,name])=>`<button data-a="aiModel:${id}" class="dsModel ${DS.model()===id?'selected':''}" aria-pressed="${DS.model()===id}"><div><b>${name}</b><small>${id==='deepseek-flash'?'日常规划，默认使用':'复杂行程，通常费用较高'}</small></div>${DS.model()===id?icon('check'):''}</button>`).join('')}
   <p class="hint" style="margin:12px 0">${shared?'管理员密钥仅保存在服务器。原有个人密钥留在本机，共享期间不会使用。':'个人密钥由安卓系统保护，换机后需重新设置。'}测试连接只请求模型列表，备份和导出文件均不含密钥。</p>
   <p class="hint">规划时会联网。请不要在偏好、行程名称中填写订单号、证件号或密码。</p>
   ${personal?btn('aiErase','删除本机个人密钥','minibtn warn','trash'):''}${btn('close','完成','secondary full')}`);
 }
 window.addEventListener('tripbook-ai-source',()=>{
   if(web()){
     if(page!=='ai'||stage==='busy')return;
     // A policy refresh must not replace a focused field, undo a selection
     // or close a fixed-booking dialog while the traveller is typing.
     web().paintModes(ui);
     if(stage==='confirm'){
       const team=ui.querySelector('.dsTeam');
       if(team)team.innerHTML=modelLine();
       const primary=ui.querySelector('.dsRoot > .primary');
       if(primary)primary.outerHTML=sendButton();
     }
     const key=ui.querySelector('.dsRoot .top [data-a="aiSetup"]');
     if(key)key.outerHTML=keyButton();
     const billing=ui.querySelector('.dsBilling');
     if(billing)billing.outerHTML=fine();
     const model=ui.querySelector('.aiCover small');
     if(model)model.innerHTML=icon('spark')+' DeepSeek · '+text(DS.choices[DS.model()]);
     return;
   }
   if(sheet.open&&$('aiSettings'))setup();
   else if(page==='ai'&&stage==='confirm'&&!sheet.open)render();
 });
 document.addEventListener('dskey',e=>{
   checkVersion++;modelCheck='';
   if(page==='ai'&&stage==='form')capture();
   if(page==='ai'||page==='files')render();
   const msg=e.detail?.message||(DS.hasKey()?'密钥已保存':'密钥已移除');
   if(sheet.open)setup(msg);else toast(msg);
 });
 async function test(){
  const el=$('aiSettings'),b=sheet.querySelector('[data-a="aiTest"]');if(!b)return;
  const v=++checkVersion;b.disabled=true;b.textContent='连接中…';el.className='tip';el.setAttribute('role','status');el.textContent='正在连接 DeepSeek…';el.nextElementSibling.hidden=true;sheet.scrollTop=0;
  try{
   const result=await DS.test();if(v!==checkVersion)return;
   modelCheck=result.message||'已连接 DeepSeek，密钥有效。';
   if(el.isConnected){el.style.color='var(--teal)';el.textContent=modelCheck}else toast(modelCheck);
  }catch(error){if(v===checkVersion&&el.isConnected){el.style.color='var(--red)';el.textContent=error.message}}
  finally{b.disabled=false;b.textContent='测试连接'}
 }
 const named=(k,l,v,placeholder='',must=false,max=60)=>field(k,l,v,'text','maxlength="'+max+'" placeholder="'+text(placeholder)+'" '+(must?'required':''));
 function genPage(){
   const d=draft,n=+d.dayCount,remaining=18/Math.max(1,n);
   const fixed=d.fixed.map((item,i)=>`<div class="fixRow">${icon('lock')}<button data-a="aiFixed:${i}" type="button"><b>第 ${item.day+1} 天 · ${item.time}　${text(item.title)}</b><small>${item.duration} 分钟${item.estimate!=null?' · '+fmt(dollar(item.estimate)):''}</small></button>${ib('aiDelFixed:'+i,'close','移除固定安排','')}</div>`).join('');
   return title('AI 旅行规划')+header('这次，去哪里？','按你的时间和预算排路线')+
    `<form id="aiForm" class="aiForm">${part('行程信息',
    two(named('origin','从哪里出发',d.origin,'深圳北',true),named('destination','目的地',d.destination,'汕头、南澳岛',true))+
    '<div class="two aiDate">'+field('start','出发日期',d.start,'date','required min="1900-01-01" max="9998-11-30"')+int('dayCount','天数',d.dayCount,1,12)+'</div>'+
    two(int('people','同行人数（含自己）',d.people,1,20),field('budget','全员预算（元）',d.budget,'number','inputmode="decimal" step=".01" min="0" max="9999999" placeholder="不限"'))+
    cap('生成几套方案',[1,2,3].map(k=>btn('aiCount:'+k,k+' 套',+d.planCount===k?'selected':'','',k>remaining?'disabled':'')).join(''))+
    '<p id="genCount" class="hint">每次最多 12 天，天数 × 方案数不超过 18。</p>',btn('aiExample','填入南澳示例','minibtn','edit'))}
    ${part('你的偏好',cap('旅行节奏',pick(['轻松','适中','紧凑'],d.pace,'aiPace'))+
    select('transport','主要交通方式',Object.fromEntries(ways.map(x=>[x,x])),d.transport)+
    '<div class="multiDs">'+cap('特别喜欢 · 可多选',interests.map((x,i)=>btn('aiLike:'+i,x,d.likes.includes(x)?'selected':'','', 'aria-pressed="'+d.likes.includes(x)+'"')).join(''))+'</div>'+
    '<label>其他要求（选填）<textarea name="free" maxlength="500" rows="3" placeholder="例如，第 1 天住老城，第 2 天上岛。两套方案分别侧重美食和海景。">'+text(d.free)+'</textarea></label>')}
    ${part('固定安排',fixed+hint('可添加已订的去程高铁、门票和预约，所有方案共用。'),btn('aiFixed','添加','minibtn','add'))}
    ${part('返程倒推',named('station','返程地点（选填）',d.station,'车站或机场名称')+two(clockField('departure','发车或起飞',d.departure),int('buffer','到达预留（分）',d.buffer,0,360))+hint('指定时间后，将按最后一天的返程目标安排各段。'))}
    ${quick()}${fine()}<p class="formWarn" id="formWarn" role="alert">${text(alertText)}</p>
    <button type="submit" class="primary full">${icon('spark')}核对条件</button>
    <div class="row">${btn('aiReset','重填条件','minibtn plain')}${btn('aiDemo','查看本地对比示例','minibtn','compare')}</div></form>`;
 }
 function capture(){
   if(nativePlanner)return;
   const f=$('aiForm');if(!f)return;
   const data=Object.fromEntries(new FormData(f));Object.assign(draft,data);
 }
 function fixedForm(index){
   capture();const i=index===undefined?-1:+index,old=draft.fixed[i]||{day:0,time:'09:00',duration:60,category:'other'};
   check(+draft.dayCount>=1&&+draft.dayCount<=12,'请先填写 1–12 天');
   check(i>=0||draft.fixed.length<12,'请控制在 12 项固定安排以内');
   const days=Object.fromEntries(Array.from({length:+draft.dayCount},(_,j)=>[j,'第 '+(j+1)+' 天']));
   form('固定安排',txt('what','名称',old.title||'')+two(select('which','日期',days,old.day),clockField('when','开始时间',old.time,true))+
    two(int('duration','时长（分）',old.duration,0,1440),select('category','费用类型',category,old.category))+
    field('estimate','全员费用（元）',old.estimate??'','number','inputmode="decimal" min="0" max="9999999" step=".01" placeholder="留空交由 AI 估算"')+
    hint('高铁时长按实际车程。若已填往返总票价，请在名称中注明，避免重复计费。'),
    f=>{
     const item={title:f.what.trim(),day:+f.which,time:f.when,duration:+f.duration,category:f.category};
     check(item.title,'请填写固定安排名称');if(f.estimate!=='')item.estimate=+f.estimate;
     if(i<0)draft.fixed.push(item);else draft.fixed[i]=item;
     draft.fixed.sort((a,b)=>a.day-b.day||a.time.localeCompare(b.time));hide();render();
    });
 }
 function requestGeneration(){
   capture();const d=draft;
   check(d.origin.trim()&&d.destination.trim(),'请填写出发地和目的地');
   check(d.dayCount*d.planCount<=18,'天数 × 方案数不能超过 18。请减少方案数。');
   check(d.fixed.every(f=>f.day<+d.dayCount),'行程天数已调整，请修改超出天数的固定安排。');
   const params={version:1,origin:d.origin.trim(),destination:d.destination.trim(),start:d.start,dayCount:+d.dayCount,people:+d.people,planCount:+d.planCount,
     currency:'CNY',budget:+d.budget||0,preferences:['节奏'+d.pace,d.transport,...d.likes,d.free.trim()].filter(Boolean),fixed:d.fixed.map(x=>({...x})),station:d.station.trim(),departure:d.departure,buffer:+d.buffer};
   request=T.planner.generate(params);present('confirm');
 }
 function editStart(selected){
   check(enabled()&&current?.kind==='custom','请先打开一个行程');
   from=page;const index=dayIndex,ids=PlannerEngine.editable(current,index);
   let chosen=[...ids];
   if(selected!==undefined){
    const id=day().items[+selected].id;
    check(ids.includes(id),'这段行程受保护，不能由 AI 改动');chosen=[id];
   }
   revision={base:current,index,ids:chosen,words:''};
   stage='edit';request=null;preview=null;alertText='';go('ai');refreshSource();
 }
 function protectedReason(a,p){
   if(a.done)return '已完成';if(a.lock)return '已锁时';if(a.closed||p.entries.some(e=>e.item===a.id))return '已有账目';if(a.photo)return '含照片';
   return '受保护';
 }
 const suggestions=['少走路，保留用餐时间','增加 30 分钟休息','缩短换乘，优先打车','降低当天的交通费用'];
 function revisionPage(){
   const r=revision,t=r.base,p=t.plans[t.active],allowed=PlannerEngine.editable(t,r.index);
   const opts=p.days.map((_,j)=>'第 '+(j+1)+' 天 · '+dayName(t.start,j));
   const list=T.schedule(p.days[r.index]).rows.map(({a,start,end})=>{
    const ok=allowed.includes(a.id),why=ok?'':protectedReason(a,p);
    return `<label class="dsItem ${!ok?'dsLocked':''}"><input type="checkbox" name="chosen" value="${a.id}" ${ok?r.ids.includes(a.id)?'checked':'':'disabled'}><span>${text(a.title)}<small>${time(start)} – ${time(end)} · ${fmt(T.cost(a))}</small></span>${ok?'':badge(why,'lock')}</label>`;
   }).join('');
   return title('局部修改')+localNotice()+`<div class="aiForm">${part(p.title,select('revDay','选择日期',opts,r.index)+hint('只修改勾选的行程。其他时段可能随之顺延，锁定时间会保留。')+
   (list||message('当天还没有行程。可直接描述想去哪里，生成这一天的安排。')),btn('aiChoose',r.ids.length&&r.ids.length===allowed.length?'取消全选':'全选可改项','minibtn'))}
   ${part('想怎么改？','<textarea id="aiWords" placeholder="例如午饭后想多逛半小时，帮我把后面的公交改成打车。" rows="3" maxlength="500">'+text(r.words)+'</textarea><div class="dsOpts dsFree">'+suggestions.map((s,i)=>btn('aiSay:'+i,s)).join('')+'</div>')}
   ${quick()}${fine()}<p class="formWarn" id="formWarn" role="alert">${text(alertText)}</p>${btn('aiReviewEdit','核对修改范围','primary full','spark',allowed.length||!list?'':'disabled')}</div>`;
 }
 function requestRevision(){
   const r=revision;
   check(r.ids.length>0||!r.base.plans[r.base.active].days[r.index].items.length,'至少选择一个可以修改的行程');
   check(r.words.trim(),'请说明想怎么调整');
   request=T.planner.revise(r.base,r.index,r.words.trim(),r.ids);present('confirm');
 }


 function modelLine(){
   return '<b>'+text(DS.choices[DS.model()])+'</b><small>上限 '+PlannerModes.limit(request.maxTokens).toLocaleString()+' tokens</small>';
 }
 function sendButton(){
   const has=DS.hasKey();
   return btn(has?'aiSend':'aiSetup',has?(revision?'生成修改建议':'生成旅行方案'):'设置 DeepSeek','primary full',has?'spark':'lock');
 }
 function reviewPage(){
   const r=revision,d=draft,has=DS.hasKey(),json=T.parse(request.user);
   const recap=r?part('第 '+(r.index+1)+' 天 · '+(r.ids.length?r.ids.length+' 项可改':'新增当天安排'),hint(r.words)+
     json.items.filter(x=>x.editable).map(x=>moneyline(x.title,x.start+' · '+x.duration+' 分')).join('')+
     message('仅发送本次指令、当天基本信息和勾选项。其他项目只提供时段约束。不会发送照片、笔记、账本或同行人姓名。')):
     part(d.origin+' → '+d.destination,statsRow([['人数',d.people+' 人'],['天数',d.dayCount+' 天'],['方案',d.planCount+' 套']])+moneyline('行程日期',showDate(d,+d.dayCount))+
       moneyline('全员预算',+d.budget?fmt(dollar(+d.budget)):'不限')+d.fixed.map(x=>moneyline('第 '+(x.day+1)+' 天 · '+x.title,x.time+' 起')).join('')+
       (d.departure?moneyline(d.station||'返程',d.departure+' · 提前 '+d.buffer+' 分钟'):'')+hint(json.preferences.join(' · ')));
   return title('发送前核对')+(alertText?message(alertText,true):'')+recap+
    part('发给 DeepSeek',`<div class="row dsTeam">${modelLine()}</div>${fine()}
      <details class="dsDetail"><summary>查看本次发送的旅行数据</summary><pre>${text(JSON.stringify(json,null,2))}</pre></details>${hint('另附固定的规划与格式说明。请勿发送证件、订单号或联系方式。')}`)+
    (has||web()?'':message('请先添加个人 API Key，确认后再发起生成。'))+
    quick()+sendButton()+btn('aiBack','返回修改','minibtn full');
 }
 function busyPage(){
   return title('正在规划')+`<section class="card dsWait"><div class="dsOrbit">${icon('spark')}</div><h2>${revision?'正在调整所选行程':'正在生成 '+draft.planCount+' 套方案'}</h2>
    <p>DeepSeek · ${text(DS.choices[DS.model()])}　<span id="waitClock">0 秒</span></p>${hint('长行程需要更多时间，请保留当前页面。中途停止也可能产生已用额度。')}${btn('aiCancel','停止等待','outline full')}</section>`;
 }
 function notices(items){
   return items?.length?`<details class="dsDetail" open><summary>出行前核对 · ${items.length} 项</summary><ul>${items.map(x=>'<li>'+text(x)+'</li>').join('')}</ul></details>`:'';
 }
 function infoLine(row){
  if(!row)return '';
  const a=row.a,o=a.options[a.selected];
  return time(row.start)+'–'+time(row.end)+'　'+a.title+' · '+fmt(T.cost(a))+(o?' · '+o.mode:'');
 }
 function displayDay(d,i,date,open=false){
   const s=T.schedule(d),last=s.rows.at(-1);
   return `<details class="dsDay" ${open?'open':''}><summary>第 ${i+1} 天　${dayName(date,i)}<small>${d.start}–${time(s.end)} · ${s.rows.length} 段</small></summary>
   ${last?s.rows.map(r=>{
      const {a}=r,o=a.options[a.selected];
      return `<div class="dsStop"><time>${time(r.start)}<small>${time(r.end)}</small></time><div><div class="row"><b>${a.lock?icon('lock'):''}${text(a.title)}</b><strong>${fmt(T.cost(a))}</strong></div>${o?'<small>'+text(o.mode)+' · '+o.duration+' 分钟</small>':''}${a.place&&a.place!==a.title?hint(a.place):''}${a.note?hint(a.note):''}${r.conflict?message('比锁定时间晚 '+r.conflict+' 分钟',true):''}</div></div>`;
   }).join(''):hint('当天无活动')}</details>`;
 }
 function tokens(){return preview.demo?'示例使用虚构地点，本次没有联网。':(preview.tokens?'此次用量约 '+Number(preview.tokens).toLocaleString()+' tokens。':'')+'时间和价格为估算，请核实车次、开放时间和路况。'}
 function comparePage(){
   const {trip:t,summaries,verify,demo}=preview,m=t.plans.length,results=t.plans.map(analyze),s=results[planView],p=t.plans[planView];
   const cheapest=Math.min(...results.map(x=>x.forecast));
   const comparisons=t.plans.map((v,i)=>{
     const r=results[i],traffic=r.rows.filter(x=>['bus','rail'].includes(x.a.category)).reduce((sum,x)=>sum+T.duration(x.a),0);
     const expense=r.forecast-cheapest;
     const delta=t.budget?dollar(t.budget)-r.forecast:null;
     const room=r.spare;
     return `<button data-a="aiView:${i}" aria-pressed="${planView===i}" class="dsPlan ${planView===i?'chosen':''}"><div class="row"><span class="dsLetter">${String.fromCharCode(65+i)}</span><h3>${text(v.title)}</h3>${planView===i?icon('check'):''}</div>
     ${summaries[i]?hint(summaries[i]):''}
     <div class="dsNumbers"><div><small>全员预计</small><b>${fmt(r.forecast)}</b></div><div><small>交通用时</small><b>${traffic} 分</b></div><div><small>${room==null?'行程安排':'到站余量'}</small><b class="${room<0?'warn':''}">${room==null?r.rows.length+' 段':(room>=0?'+':'')+room+' 分'}</b></div></div>
     <div class="dsTags">${m>1?badge(expense?'多 '+fmt(expense):'费用最低'):''}${delta!==null?badge(delta<0?'超预算 '+fmt(-delta):'余 '+fmt(delta)):''}${badge(r.issues.length?r.issues.length+' 处冲突':'无排程冲突')}</div></button>`;
   }).join('');
   return title(demo?'本地对比示例':m>1?'比较旅行方案':'行程预览')+`<div class="dsLead"><h2>${text(t.title)}</h2>${hint(showDate(t,p.days.length)+' · '+t.people+' 人'+(t.budget?' · 预算 '+fmt(dollar(t.budget)):''))}</div>`+comparisons+
    WebReferences.html(preview.search)+hint('点选方案查看每日安排。到站余量已扣除预留时间。')+
    part(p.title,(s.issues.length?message(s.issues.map(x=>'第 '+(x.day+1)+' 天 '+x.message).join('。'),true):'')+
     (p.departure?moneyline(p.station||'末日返程',time(s.target)+' 前到达 · '+p.departure+' 发车'):'')+
     p.days.map((d,i)=>displayDay(d,i,t.start,i===0)).join('')+notices(verify)+hint(tokens()))+
    (s.issues.length?message('这套安排有时间冲突，保存后请先手动调整。',true):'')+
    (!demo&&web()&&window.TripSync?'<div class="aiForm dsDestination">'+select('syncMode','保存方式',{cloud:'本机和云端 · 联网后自动同步',local:'仅保存在本机'},saveMode)+'</div>':'')+
    (demo?btn('aiBack','回到规划','primary full'):`<div class="dsSave">${btn('aiSave:one',m===1?'保存这趟旅行':'只保存方案 '+String.fromCharCode(65+planView),'primary full','check')}${m>1?btn('aiSave:all','保留全部 '+m+' 套','secondary full','copy'):''}${btn('aiAgain','修改条件','minibtn full')}</div>`);
 }
 function changeRows(before,after){
   const prev=new Map(before.rows.map((r,i)=>[r.a.id,{r,i}]));
   const changes=[];
   for(const [j,r] of after.rows.entries()){
     const old=prev.get(r.a.id);prev.delete(r.a.id);
     if(!old){changes.push(['新增',null,r]);continue}
     if(JSON.stringify(old.r.a)!==JSON.stringify(r.a))changes.push(['调整',old.r,r]);
     else if(old.i!==j||old.r.start!==r.start)changes.push(['顺序或时间变化',old.r,r]);
   }
   for(const {r} of prev.values())changes.push(['移除',r,null]);
   return changes;
 }
 function diff(before,after){
   return changeRows(before,after).map(([type,a,b])=>{
     const extra=x=>x?(x.a.note&&x.a.note!==(a===x?b:a)?.a.note?hint(x.a.note):'')+(x.a.place&&x.a.place!==(a===x?b:a)?.a.place?hint(x.a.place):''):'';
     const options=x=>x&&x.a.options.length&&JSON.stringify(a?.a.options)!==JSON.stringify(b?.a.options)?hint(x.a.options.map(o=>o.mode+' '+o.duration+'分 '+fmt(dollar(o.cost))).join(' · ')):'';
     return '<div class="dsDiff">'+badge(type)+(a?'<div class="was">'+text(infoLine(a))+extra(a)+options(a)+'</div>':'')+(b?'<div class="now">'+text(infoLine(b))+extra(b)+options(b)+'</div>':'')+'</div>';
   }).join('');
 }
 function diffInfo(){
   const r=revision,t=r.base,q=preview.trip,A=analyze(t.plans[t.active]),B=analyze(q.plans[t.active]),i=r.index;
   const D=A.days[i],E=B.days[i];
   const bad=E.rows.some(row=>row.conflict>(D.rows.find(prev=>prev.a.id===row.a.id)?.conflict||0))||
     (B.spare!==null&&B.spare<Math.min(0,A.spare))||
     B.issues.filter(x=>x.day===i).length>A.issues.filter(x=>x.day===i).length||
     (i===B.days.length-1&&B.target!=null&&!E.rows.length);
   return {A,B,D,E,i,bad,p:q.plans[q.active]};
 }
 function changePage(){
   const {A,B,D,E,i,bad,p}=diffInfo();
   const delta=B.forecast-A.forecast;
   return title('核对修改')+part('第 '+(i+1)+' 天 · '+p.title,hint(preview.reason)+
      moneyline('全程预计',fmt(A.forecast)+' → '+fmt(B.forecast))+
      (delta?moneyline('预计花费变化',(delta>0?'增加 ':'减少 ')+fmt(Math.abs(delta))):'')+
      moneyline('结束时间',time(D.end)+' → '+time(E.end))+
      (B.spare!=null?moneyline('返程余量',A.spare+' 分 → '+B.spare+' 分'):'')+
      (bad?message('建议会增加时间冲突或挤占返程预留，不能应用。请修改要求后重试。',true):''))+
     WebReferences.html(preview.search)+part('变动明细',diff(D,E)+displayDay(p.days[i],i,preview.trip.start)+notices(preview.verify)+hint(tokens()))+
     localNotice()+btn('aiApply','确认应用到当天','primary full','check',bad?'disabled':'')+
     two(btn('aiAgain','调整要求','minibtn'),btn('aiLeave','保留原安排','minibtn'));
 }
 function screen(){
   return '<div class="dsRoot">'+({form:genPage,edit:revisionPage,confirm:reviewPage,busy:busyPage,result:comparePage,change:changePage})[stage]()+'</div>';
 }
 function mount(){
   if(web()){
     ui.dataset.view='ai';
     PlannerModes.bind(ui,toast);
     const mode=ui.querySelector('.dsDestination select');
     if(mode)mode.onchange=()=>{saveMode=mode.value};
   }
   if($('aiForm')){
     const form=$('aiForm');
     form.onsubmit=e=>{e.preventDefault();guard(requestGeneration)};
     form.oninput=()=>{
      capture();const count=+draft.dayCount;
      if(count>0&&count<=12){
       draft.planCount=Math.min(+draft.planCount,Math.floor(18/count));
       for(const b of form.querySelectorAll('[data-a^="aiCount:"]')){
        const i=+b.dataset.a.split(':')[1];b.disabled=i*count>18;b.classList.toggle('selected',i===draft.planCount);
       }
      }
     };
   }
   if($('aiWords')){
    $('aiWords').oninput=e=>{revision.words=e.target.value};
    ui.querySelector('[name=revDay]').onchange=e=>{revision.index=+e.target.value;revision.ids=PlannerEngine.editable(revision.base,revision.index);render()};
    for(const c of ui.querySelectorAll('[name=chosen]'))c.onchange=()=>{
     revision.ids=[...ui.querySelectorAll('[name=chosen]:checked')].map(el=>el.value);
     const b=ui.querySelector('[data-a=aiChoose]');b.textContent=revision.ids.length===PlannerEngine.editable(revision.base,revision.index).length?'取消全选':'全选可改项';
    };
   }
 }
 function guard(fn){
   try{fn()}catch(err){const box=$('formWarn');if(!box)return fail(err);box.textContent=err.message;box.scrollIntoView({block:'center'});}
 }
 function present(name){
   stage=name;go('ai');
 }
 function stopWait(){
   loading++;clearInterval(timer);timer=null;DS.cancel();
 }
 function leave(){
   const target=from;
   if(stage==='busy')stopWait();
   revision=null;preview=null;request=null;alertText='';stage='form';
   go(target);
 }
 function back(){
   if(nativePlanner&&stage==='form'&&step>0){step--;alertText='';return render()}
   if(stage==='busy')return actions.aiCancel();
   if(stage==='confirm'){alertText='';return present(revision?'edit':'form')}
   if(stage==='result'||stage==='change'){
    if(preview.demo)return present('form');
    return confirmAction('舍弃这份建议？',hint('原行程未改动，已填写的条件会保留。'),()=>{preview=null;present(revision?'edit':'form')},'舍弃',true);
   }
   if(stage==='form')capture();
   leave();
 }
 async function run(){
   if(stage!=='confirm'||!request)return;
   if(!DS.hasKey())return setup();
   const id=++loading;
   alertText='';seconds=Date.now();present('busy');
   timer=setInterval(()=>{if($('waitClock'))$('waitClock').textContent=Math.floor((Date.now()-seconds)/1000)+' 秒'},1000);
   try{
     const res=await PlannerModes.send(request);
     if(id!==loading)return;
     preview=request.parse(res.content);
     preview.search=WebReferences.clean(res.search);
     preview.tokens=Number(res.totalTokens)||0;
     planView=0;
     present(revision?'change':'result');
   }catch(err){
     if(id!==loading)return;
     alertText=(err.message||'未能生成，请调整后重试。').slice(0,240);present('confirm');
   }finally{if(id===loading){clearInterval(timer);timer=null}}
 }
 function save(type){
   check(stage==='result'&&!preview.demo);
   const cloud=web()&&ui.querySelector('.dsDestination select')?.value==='cloud';
   const t=T.normalize({...preview.trip,id:unique(),modified:Date.now(),archived:false,active:type==='one'?0:planView,plans:type==='one'?[preview.trip.plans[planView]]:preview.trip.plans});
   put(t);archive=false;preview=null;request=null;draft=blank();saveMode='cloud';step=0;stage='form';goTrip(t.id);
   if(cloud)window.TripSync.schedule(t.id);
   toast(cloud?'已在本机保存，等待同步':'已保存到旅行库');
 }
 function apply(){
   check(stage==='change'&&revision&&preview);
   const {base,index}=revision;
   check(current===base&&allTrips.get(base.id)===base,'原行程已变化，请重新生成建议');
   const {p,bad}=diffInfo();check(!bad,'请先解决时间冲突');
   dayIndex=index;page='day';
   try{mutate(dest=>dest.days[index]=p.days[index],'已更新当天日程，可点「撤销」恢复')}catch(e){page='ai';throw e}
   revision=null;preview=null;request=null;stage='form';window.scrollTo(0,0);
 }
 function setForm(changes){
   capture();Object.assign(draft,changes);alertText='';render();
 }
 Object.assign(actions,{
  ai:()=>{if(!enabled())return;from='home';revision=null;step=0;present('form');refreshSource()},
  aiBack:back,aiLeave:leave,aiSetup:()=>{if(page==='ai'&&stage==='form')capture();setup()},
  aiEditKey:()=>DS.editKey(),aiModel:id=>{DS.setModel(id);if(page==='ai')render();setup()},
  aiErase:()=>confirmAction('移除密钥？',hint('仅从本机删除。不会删除你在 DeepSeek 平台上的密钥。'),()=>DS.erase(),'确定删除',true),
  aiThink:()=>{
    if(web())return setup();
    if(!DS.setThinking(!PlannerModes.deep()))return setup('未能保存深度思考设置，请重试。');
    if(page==='ai')render();
    setup();
  },
  aiSearch:()=>{
    if(web())return setup();
    const next=!WebReferences.enabled();
    if(!DS.setWebSearch(next))return setup('未能保存联网搜索设置，请重试。');
    if(page==='ai')render();
    setup();
  },
  aiTest:test,aiRevise:editStart,aiReviewEdit:()=>guard(requestRevision),
  aiCancel:()=>{stopWait();alertText='已停止等待。不会自动重试或修改原行程。';present('confirm')},
  aiCount:k=>setForm({planCount:+k}),aiPace:i=>setForm({pace:['轻松','适中','紧凑'][i]}),
  aiLike:i=>{const val=interests[i],s=new Set(draft.likes);if(!s.delete(val))s.add(val);setForm({likes:[...s]})},
  aiFixed:fixedForm,aiDelFixed:i=>{capture();draft.fixed.splice(+i,1);render()},
  aiChoose:()=>{const ids=PlannerEngine.editable(revision.base,revision.index);revision.ids=revision.ids.length===ids.length?[]:ids;render()},
  aiSay:i=>{const el=$('aiWords');el.value=[el.value,suggestions[i]].filter(Boolean).join('，').slice(0,500);revision.words=el.value},
  aiExample:()=>{const populate=()=>{
    draft={...blank(),origin:'深圳北',destination:'汕头与南澳岛',start:clockToday()<'2027-01-01'?'2027-01-01':plus(clockToday(),14),budget:1800,
    likes:['特色美食','海边日落'],station:'汕头站',departure:'19:00',pace:'轻松',
    free:'一套住青澳湾，一套住汕头老城。返程要留出过桥堵车时间，回深圳的高铁票价也算进预算。',
    fixed:[{day:0,title:'深圳北至汕头站高铁',time:'07:54',duration:129,category:'rail',estimate:296}]};
    alertText='';hide();render();toast('已填入示例，时间与票价请自行核实');
   };capture();if(draft.origin||draft.destination||draft.free||draft.fixed.length)return confirmAction('用示例替换当前输入？',hint('只替换本页尚未发送的条件。'),populate,'填入示例');populate()},
  aiReset:()=>confirmAction('清空本页条件？',hint('已保存的旅行不会改变。'),()=>{draft=blank();step=0;alertText='';present('form')},'清空',true),
  aiDemo:()=>{capture();preview={trip:T.parseImport(JSON.stringify(sample)),summaries:['适合晴天散步，前往海边。','以室内活动为主，留足返程时间。'],verify:[],demo:true};planView=0;present('result')},
  aiView:i=>{planView=+i;render();ui.querySelector('.aiBox')?.scrollIntoView({block:'start'})},aiSave:save,aiApply:apply,aiSend:run,aiAgain:back
 });

 // Android 只渲染当前步骤。表单、校验、预览与保存使用同一份内存状态。
 // 原始旅行、API Key 及模型原文都不通过页面快照传递。
 function dayDetails(t,d,i){
   const s=T.schedule(d);
   return {title:'第 '+(i+1)+' 天   '+dayName(t.start,i),span:d.start+'–'+time(s.end),rows:s.rows.map(({a,start,end,conflict})=>{
     const o=a.options[a.selected];
     return {title:a.title,start:time(start),end:time(end),locked:!!a.lock,cost:fmt(T.cost(a)),conflict,
       detail:[o&&o.mode+' · '+o.duration+' 分钟',a.place!==a.title?a.place:'',a.note].filter(Boolean).join('\n')};
   })};
 }
 function comparisons(){
   const t=preview.trip,p=t.plans[planView],all=t.plans.map(analyze),s=all[planView];
   const min=Math.min(...all.map(x=>x.forecast));
   return {name:t.title,subtitle:showDate(t,p.days.length)+' · '+t.people+' 人'+(t.budget?' · 预算 '+fmt(dollar(t.budget)):''),
    demo:!!preview.demo,chosen:planView,plans:t.plans.map((plan,i)=>{
     const r=all[i],amount=r.forecast-min,delta=t.budget?dollar(t.budget)-r.forecast:null;
     const traffic=r.rows.filter(x=>['rail','bus'].includes(x.a.category)).reduce((sum,x)=>sum+T.duration(x.a),0);
     const tags=[all.length>1?(amount?'多 '+fmt(amount):'费用最低'):'',
       delta==null?'':(delta<0?'超预算 '+fmt(-delta):'剩余 '+fmt(delta)),r.issues.length?r.issues.length+' 处冲突':'无排程冲突'];
     return {title:plan.title,summary:preview.summaries[i]||'',price:fmt(r.forecast),traffic:traffic+' 分',
       room:r.spare==null?'':(r.spare<0?'':'+')+r.spare+' 分',count:r.rows.length+' 段',
       tags:tags.filter(Boolean).join('  ·  '),warning:!!r.issues.length||delta<0};
    }),days:p.days.map((d,i)=>dayDetails(t,d,i)),issues:s.issues.map(x=>'第 '+(x.day+1)+' 天 · '+x.message),
    target:p.departure?(p.station||'返程')+'  ·  '+time(s.target)+' 前到达  ·  '+p.departure+' 出发':''};
 }
 function changed(){
   const {A,B,D,E,i,bad,p}=diffInfo(),delta=B.forecast-A.forecast;
   const details=(x,y)=>!x?'':[infoLine(x),x.a.place!==y?.a.place?x.a.place:'',x.a.note!==y?.a.note?x.a.note:'',
     x.a.category!==y?.a.category?category[x.a.category]:'',
     JSON.stringify(x.a.options)!==JSON.stringify(y?.a.options)?x.a.options.map(o=>o.mode+' '+o.duration+' 分 '+fmt(dollar(o.cost))).join(' / '):'']
     .filter(Boolean).join('\n');
   return {name:'第 '+(i+1)+' 天 · '+p.title,reason:preview.reason,bad,price:fmt(A.forecast)+' → '+fmt(B.forecast),
     delta:delta?(delta>0?'增加 ':'减少 ')+fmt(Math.abs(delta)):'不变',finish:time(D.end)+' → '+time(E.end),
     room:B.spare==null?'':A.spare+' 分 → '+B.spare+' 分',days:[dayDetails(preview.trip,p.days[i],i)],
     changes:changeRows(D,E).map(([kind,before,after])=>({kind,before:details(before,after),after:details(after,before)}))};
 }
 function editDetails(){
   const r=revision,t=r.base,p=t.plans[t.active],allowed=PlannerEngine.editable(t,r.index);
   const rows=T.schedule(p.days[r.index]).rows.map(({a,start,end})=>({
     title:a.title,span:time(start)+'–'+time(end),checked:r.ids.includes(a.id),
     reason:allowed.includes(a.id)?'':protectedReason(a,p)
   }));
   return {name:p.title,day:r.index,dates:p.days.map((_,i)=>'第 '+(i+1)+' 天 · '+dayName(t.start,i)),rows,
     words:r.words,allowed:allowed.length,chosen:r.ids.length,suggestions};
 }
 function reviewDetails(){
   const json=T.parse(request.user),r=revision,d=draft;
   const common={raw:JSON.stringify(json,null,2),max:request.maxTokens.toLocaleString()};
   if(r)return {...common,name:'第 '+(r.index+1)+' 天 · '+(r.ids.length?r.ids.length+' 项可改':'新增当天安排'),
     subtitle:r.words,lines:json.items.filter(x=>x.editable).map(x=>[x.title,x.start+' · '+x.duration+' 分'])};
   return {...common,name:d.origin.trim()+'  →  '+d.destination.trim(),subtitle:showDate(d,+d.dayCount)+'  ·  '+d.people+' 人  ·  '+d.dayCount+' 天',
    lines:[['旅行方案',d.planCount+' 套'],['全员预算',+d.budget?fmt(dollar(+d.budget)):'不限'],
      ...d.fixed.map(x=>['第 '+(x.day+1)+' 天 · '+x.title,x.time+' 起 · '+x.duration+' 分'+(x.estimate!=null?' · '+fmt(dollar(x.estimate)):'' )]),
      ...(d.station||d.departure?[[d.station||'返程',d.departure?d.departure+' · 提前 '+d.buffer+' 分':'时间待定']]:[])],
    notes:json.preferences.join(' · ')};
 }
 window.plannerScreens=()=>{
   nativePlanner=true;
   const titles={form:'AI 旅行规划',edit:'局部修改',confirm:'发送前核对',busy:'正在规划',result:preview?.demo?'本地对比示例':'方案预览',change:'核对修改'};
   const data={stage,title:titles[stage],step:stage==='confirm'?3:step,model:DS.choices[DS.model()],hasKey:DS.hasKey(),webSearchEnabled:WebReferences.enabled(),thinkingEnabled:PlannerModes.deep(),alert:alertText,
    revision:!!revision,key:stage+':'+(stage==='form'?step:stage==='edit'?revision.index:'')};
   switch(stage){
    case 'form':return {...data,draft,ways,interests,categories:category,
      target:draft.departure?time(T.minutes(draft.departure)-draft.buffer):''};
    case 'edit':return {...data,...editDetails()};
    case 'confirm':return {...data,...reviewDetails()};
    case 'busy':return {...data,elapsed:Math.max(0,Date.now()-seconds),count:draft.planCount};
    case 'result':case 'change':return {...data,search:preview.search,verify:preview.verify||[],tokens:tokens(),...(stage==='result'?comparisons():changed())};
   }
 };
 function setFixed(v){
   const item={day:+v.day,title:String(v.name||'').trim(),time:v.time,duration:+v.duration,category:v.category};
   check(item.title&&item.title.length<=60,'请填写安排名称');
   check(Number.isInteger(item.day)&&item.day>=0&&item.day<draft.dayCount,'请选择旅行日期');
   check(typeof item.time==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(item.time),'开始时间无效');
   check(Number.isInteger(item.duration)&&item.duration>=0&&T.minutes(item.time)+item.duration<=1440,'请将跨日安排拆开');
   check(Object.hasOwn(category,item.category),'费用分类无效');
   if(v.estimate!==''&&v.estimate!=null){
     check(/^\d+(\.\d{1,2})?$/.test(v.estimate)&&+v.estimate<=9999999,'请检查金额');
     item.estimate=+v.estimate;
   }
   const i=+v.index;
   check(i===-1?draft.fixed.length<12:Number.isInteger(i)&&i>=0&&i<draft.fixed.length,'最多添加 12 项固定安排');
   if(i===-1)draft.fixed.push(item);else draft.fixed[i]=item;
   draft.fixed.sort((a,b)=>a.day-b.day||a.time.localeCompare(b.time));
 }
 function nextStep(){
   if(step===0){
     check(draft.origin.trim()&&draft.destination.trim(),'请填写出发地和目的地');
     check(!draft.budget||(/^\d+(\.\d{1,2})?$/.test(draft.budget)&&+draft.budget<=9999999),'预算请填 0–9999999 元，最多两位小数');
   }
   if(step===2)return requestGeneration();
   step++;alertText='';render();
 }
 window.plannerAction=(action,payload={})=>{
   const [name,arg]=action.replace(/^ps:/,'').split(':'),i=+arg,r=revision,d=draft;
   if(page!=='ai')return;
   if(name==='sync'){
     const key=payload.field,value=String(payload.value??'');
     if(stage==='edit'&&key==='words')r.words=value.slice(0,500);
     else if(stage==='form'&&['origin','destination','budget','station','free'].includes(key))
       d[key]=value.slice(0,key==='free'?500:60);
     return;
   }
   try{
     if(stage==='form'){
       if(name==='next')return nextStep();
       if(name==='previous'&&i>=0&&i<step)step=i;
       if(name==='swap')[d.origin,d.destination]=[d.destination,d.origin];
       if(name==='mode'&&ways[i])d.transport=ways[i];
       if(name==='fixed')setFixed(payload);
       if(name==='set'){
         const {field,value}=payload;
         if(field==='dayCount'&&Number.isInteger(+value)&&+value>=1&&+value<=12){
           d.dayCount=+value;d.planCount=Math.min(+d.planCount,Math.floor(18/d.dayCount));
         }
         if(field==='people'&&Number.isInteger(+value)&&+value>=1&&+value<=20)d.people=+value;
         if(field==='buffer'&&Number.isInteger(+value)&&+value>=0&&+value<=360)d.buffer=+value;
         if(field==='start'&&/^\d{4}-\d\d-\d\d$/.test(value)&&plus(value,0)===value)d.start=value;
         if(field==='departure'&&(!value||/^([01]\d|2[0-3]):[0-5]\d$/.test(value)))d.departure=value;
       }
     }else if(stage==='edit'){
       const days=r.base.plans[r.base.active].days;
       if(name==='day'&&days[i]){r.index=i;r.ids=PlannerEngine.editable(r.base,i)}
       if(name==='pick'){
         const id=days[r.index].items[i]?.id;
         check(PlannerEngine.editable(r.base,r.index).includes(id),'这段行程受保护');
         if(r.ids.includes(id))r.ids=r.ids.filter(x=>x!==id);else r.ids.push(id);
       }
       if(name==='say'&&suggestions[i])r.words=[r.words,suggestions[i]].filter(Boolean).join('，').slice(0,500);
       if(name==='review')return requestRevision();
     }else if(stage==='confirm'&&!revision&&name==='previous'&&i>=0&&i<=2){
       step=i;alertText='';return present('form');
     }else if(stage==='result'&&name==='plan'&&preview.trip.plans[i])planView=i;
     else return;
     alertText='';render();
   }catch(err){alertText=err.message;toast(alertText);render()}
 };

 return {enabled,screen,mount,back};
})();
