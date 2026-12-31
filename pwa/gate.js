// Called before rendering either the library or the full island editor.
// The sole global login lives in the encrypted device vault. All app data
// and synchronization grants have a durable namespace keyed by account ID.
let unlock,verifying,checkingLegacy=false;
const avatarNames={sea:'海浪',mountain:'山峰',sun:'暖阳',train:'列车',tent:'帐篷',plane:'飞机'};
function avatarIcon(id){
  const paths={
    sea:'M2 9q3-3 6 0t6 0t7 0M2 14q3-3 6 0t6 0t7 0M2 19q3-3 6 0t6 0t7 0',
    mountain:'M2 19 10 5l4 7 3-5 5 12zM7 11l3 2 3-2',
    sun:'M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
    train:'M5 5q0-2 2-2h10q2 0 2 2v10q0 2-2 2H7q-2 0-2-2zM5 11h14M12 3v8M9 17l-3 4m9-4 3 4M8 14h1m6 0h1',
    tent:'M3 20 14 3m-4 0 11 17H3M9 20l3-6 3 6',
    plane:'M3 7l2-1 7 3 5-5q4-3 4 0t-6 8l3 7-2 2-5-6-4 3v3l-2-2-2-2h3l3-4z',
  };
  if(!Object.hasOwn(paths,id))id='sea';
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.classList.add('ts-avatar','ts-'+id);
  path.setAttribute('d',paths[id]);svg.appendChild(path);return svg;
}
const currentProfile=()=>activeLogin?{
  username:activeLogin.username,nickname:activeLogin.nickname||activeLogin.username,
  avatar:activeLogin.avatar||'sea',profileId:activeLogin.profileId||'',isAdmin:activeLogin.isAdmin===true,
  migration:checkingLegacy
}:null;
function lockScreen(){
  document.documentElement.classList.add('tb-locked');
  if(!document.getElementById('launch-note')){
    const note=document.createElement('div');note.id='launch-note';
    note.textContent='正在检查登录…';document.body.prepend(note);
  }
}
async function restart(){
  if(stopping)return;
  stopping=true;generation++;
  lockScreen();
  for(const d of document.querySelectorAll('dialog[open]'))d.close();
  panel?.remove();panel=null;
  try{await flush()}catch{/* Existing records remain in their account. */}
  document.body.replaceChildren();
  location.replace('/');
}
function gatePanel(){
  if(panel)return;
  document.documentElement.classList.add('ts-active');
  panel=node('div',document.body,undefined,'gate');
  panel.id='tb-sync';panel.tabIndex=-1;panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');
}
// Only count keys before confirmation. Never open a legacy snapshot or
// reveal its titles to another account. A pre-upgrade login retains priority.
async function legacyAvailable(user,reserve){
  const owner=await localSetting('legacyOwner');
  if(owner)return !owner.done&&owner.account===user.account;
  const store=await openTripBookStore('tripbook-library',true);
  const found=store.keys().some(k=>k.startsWith('tb_'));store.close();
  if(found&&reserve)await ownLegacy(user);
  return found;
}
async function ownLegacy(user,done=false){
  await cloud.exact(user);
  const prior=await vault('readwrite',s=>{
    const r=s.get('legacyOwner');
    r.onsuccess=()=>{
      if(!r.result||r.result.account===user.account&&!r.result.done)
        s.put({account:user.account,done},'legacyOwner');
    };
    return r;
  });
  ensure(!prior||prior.account===user.account,'其他账号已关联旧版资料。');
}
// Keep the original databases intact. The mapping is committed alongside
// the copied journeys. A quota failure or interrupted migration can retry
// without duplicating trips or replacing new data created after deferral.
async function migrateLegacy(user,store){
  await ownLegacy(user);
  const old=await openTripBookStore('tripbook-library');
  try{
    await store.flush();
    let mapping=parse(store.getItem('@legacyMap')||'null');
    if(!mapping){
      mapping={};
      const values=Object.fromEntries(store.keys().map(k=>[k,store.getItem(k)]));
      for(const key of old.keys()){
        if(!key.startsWith('tb_'))continue;
        let id=key.slice(3);
        const raw=old.getItem(key),trip=parse(raw);
        ensure(trip.id===id&&/^[\w-]{1,64}$/.test(id),'旧版本机资料无法读取，原有数据已保留。');
        if(Object.hasOwn(values,key))id=Array.from(crypto.getRandomValues(new Uint8Array(10)),n=>n.toString(16).padStart(2,'0')).join('');
        mapping[key]=id;
        values['tb_'+id]=id===trip.id?raw:json({...trip,id});
      }
      values['@legacyMap']=json(mapping);values['@seeded']='yes';
      await cloud.exact(user);await store.replace(values);
    }
    const rows=await db('getAll',undefined,true);
    const current=await db('getAll');
    const imports=rows.filter(m=>mapping['tb_'+m.id]&&!current.some(t=>t.room===m.room||t.id===mapping['tb_'+m.id]))
       .map(m=>({...m,id:mapping['tb_'+m.id]}));
    if(imports.length)await db('import',imports);
    await ownLegacy(user,true);checkingLegacy=false;
  }finally{old.close()}
}
async function finishLogin(user){
  await cloud.exact(user);
  activeLogin=user;
  if(!user.username){gatePanel();cloud.legacy(user);return}
  scope=':'+encodeURIComponent(user.account);
  checkingLegacy=await legacyAvailable(user,false);
  if(checkingLegacy&&!await localSetting('later')){
    gatePanel();
    const main=layout('本机资料',false);
    const card=node('section',main,undefined,'card');
    node('small',card,'升级 · 旧版本机资料');
    node('h2',card,'发现旧版旅行库');
    hint(card,'将原来的行程、账本及同行授权关联至「'+user.username+'」？关联后仅此账号可用。其他本机旅行不会被覆盖，未共享资料不会自动上传。');
    button(card,'关联到当前账号',()=>openLibrary(user,true),'primary');
    button(card,'稍后处理',async()=>{
      await vault('readwrite',s=>s.put(true,localKey('later')));
      await openLibrary(user,false);
    },'plain');
    hint(main,'稍后可从「我的」继续。资料属于其他人时，请先切换账号。');
    button(main,'切换账号',()=>cloud.signOut(user),'plain');
    return;
  }
  await openLibrary(user,false);
}
async function openLibrary(user,importing){
  await cloud.exact(user);
  const store=await openTripBookStore('tripbook-library'+scope);
  try{
    if(importing)await migrateLegacy(user,store);
    await cloud.exact(user);
    if(sea){
      const key='tb_'+(new URLSearchParams(location.search).get('id')||'nanao');
      if(!store.getItem(key)||parse(store.getItem(key)).kind!=='nanao'){store.close();return restart()}
    }
    window.PWAStore=store;
    unlock();
  }catch(e){store.close();throw e}
}
async function enterAccount(){
  const entered=new Promise(yes=>unlock=yes);
  gatePanel();
  let user;
  try{user=await cloud.identity()}
  catch{
    const main=layout('重新登录',false);
    hint(main,'无法读取上次登录。清除失效凭证后，可用原账号重新登录。旅行资料会保留。');
    button(main,'清除失效登录',async()=>cloud.clear((await localSetting('account'))?.tag),'danger');
    return entered;
  }
  function receiveRegistration(){
    const code=registration;
    registration=undefined;
    if(code===undefined)return;
    if(user||activeLogin||!locked()){
      // A link opened in a signed-in tab never replaces or logs out its account.
      entered.then(()=>requestAnimationFrame(()=>{
        if(typeof toast==='function')toast('已登录当前账号，未使用注册邀请。');
      }));
    }else if(!busy&&panel?.querySelector('.ts-welcome')){
      if(!code)return announce('注册链接不完整，请重新打开管理员发来的原链接。',true);
      if([...panel.querySelectorAll('.ts-field input')].some(input=>input.value)){
        announce('已收到新邀请。使用后会清空已填的表单。');
        button(panel.querySelector('[role=status]'),'使用新邀请',()=>cloud.signIn(null,code),'plain');
      }else cloud.signIn(null,code);
    }
  }
  window.addEventListener('tripregister',receiveRegistration);
  if(!user){cloud.signIn();receiveRegistration()}
  else{
    receiveRegistration();
    activeLogin=user;
    if(!user.scoped)await legacyAvailable(user,true);
    layout('旅行手记',false);announce('正在恢复登录…');
    await cloud.verify();
    if(!stopping)await finishLogin(activeLogin);
  }
  await entered;
  async function recheck(){
    if(document.hidden||stopping)return;
    try{
      await cloud.exact(activeLogin);
      await cloud.verify();
    }catch{await restart()}
  }
  window.addEventListener('online',recheck);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)recheck()});
  setInterval(()=>{if(!document.hidden)recheck()},120000);
  setInterval(async()=>{
    if(stopping||document.hidden)return;
    try{
      await cloud.exact(activeLogin);
      if(Date.now()>=activeLogin.expires)await cloud.clear(activeLogin.tag);
    }catch{await restart()}
  },4000);
}
