// Windows is the only holder of shared keys. Policy and quota changes use the
// same revision and atomic protected file as the pre-3.12 DeepSeek grants.
import {random,digest,reply} from '../../neon/protocol.ts';
import {createRelay} from './deepseek.mjs';
import {createMapRelay} from './amap.mjs';
import {defaults,validLimits,counters,report,reserve,addTokens} from './meter.mjs';

const denied=()=>reply(403,{error:'forbidden'});
const bad=()=>reply(400,{error:'invalid_request'});
const stale=()=>reply(409,{error:'policy_changed'});
const object=obj=>obj&&typeof obj==='object'&&!Array.isArray(obj);
const fields=(obj,keys)=>object(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const assignment=body=>object(body)&&typeof body.revision==='string'&&
  typeof body.profileId==='string'&&/^[1-9][0-9]{0,18}$/.test(body.profileId)&&
  Object.keys(body).length>=3&&Object.keys(body).every(k=>['profileId','mode','mapMode','revision','limits'].includes(k))&&
  ['mode','mapMode'].every(k=>!Object.hasOwn(body,k)||['shared','personal'].includes(body[k]))&&
  (!Object.hasOwn(body,'limits')||validLimits(body.limits));

export function createAi({pool,initial,save,fetchImpl}){
  const deepseek=createRelay({fetchImpl}),amap=createMapRelay({fetchImpl});
  let state={revision:random(),key:'',shared:[],mapKey:'',mapShared:[],limits:defaults,perUser:{},...initial};
  const shared=(id,map)=>state[map?'mapShared':'shared'].includes(id);
  const mode=(id,map)=>shared(id,map)?'shared':'personal';
  const live=new Map();
  let requests=0,closed=false;
  function abort(id,services){
    for(const [controller,owner] of live)
      if((!id||owner.id===id)&&(!services||services.includes(owner.service)))controller.abort();
  }
  const status=()=>({revision:state.revision,configured:!!state.key,count:state.shared.length,
    mapConfigured:!!state.mapKey,mapCount:state.mapShared.length});
  async function summary(){
    const usage=await counters(pool);
    return {...status(),...report(usage,state)};
  }
  async function change(expected,patch,id,services){
    if(closed||expected!==state.revision)return false;
    const next={...state,...patch,revision:random()};
    return save(next,()=>!closed&&expected===state.revision,()=>{
      state=next;
      if(services.length)abort(id,services);
    });
  }
  async function configure(body){
    if(fields(body,['limits','revision'])&&validLimits(body.limits,true))
      return await change(body.revision,{limits:body.limits},null,[])?200:409;
    const map=fields(body,['mapKey','revision']);
    if(!map&&!fields(body,['key','revision']))return 400;
    const key=map?'mapKey':'key',ids=map?'mapShared':'shared',value=body[key];
    const pattern=map?/^[A-Za-z0-9]{32}$/:/^[A-Za-z0-9_~.+/=-]{12,512}$/;
    if(typeof value!=='string'||(value!==''&&!pattern.test(value)))return 400;
    return await change(body.revision,{[key]:value,[ids]:value?state[ids]:[]},null,[map?'amap':'deepseek'])?200:409;
  }
  async function list(){
    const [{rows},usage]=await Promise.all([pool.query(`SELECT id,profile_id,username,nickname FROM tripbook.accounts
      WHERE username IS NOT NULL ORDER BY profile_id`),counters(pool)]);
    return reply(200,{...status(),...report(usage,state),users:rows.map(u=>({
      profileId:String(u.profile_id),username:u.username,nickname:u.nickname||'',
      mode:mode(u.id,false),mapMode:mode(u.id,true),...report(usage,state,u.id)
    }))});
  }
  async function assign(body){
    if(!assignment(body))return bad();
    const {rows:[target]}=await pool.query('SELECT id FROM tripbook.accounts WHERE profile_id::text=$1 AND username IS NOT NULL',[body.profileId]);
    if(!target||body.revision!==state.revision)return stale();
    const patch={},services=[];
    for(const [field,key,ids,service] of [['mode','key','shared','deepseek'],['mapMode','mapKey','mapShared','amap']]){
      if(!body[field])continue;
      const next=new Set(state[ids]);
      if(body[field]==='shared'){
        if(!state[key])return reply(409,{error:'key_required'});
        next.add(target.id);
      }else next.delete(target.id);
      if(next.size!==state[ids].length){
        patch[ids]=[...next];
        services.push(service);
      }
    }
    if(body.limits){
      patch.perUser={...state.perUser};
      if(body.limits.deepseek||body.limits.amap)patch.perUser[target.id]=body.limits;
      else delete patch.perUser[target.id];
    }
    if(Object.keys(patch).length&&!await change(body.revision,patch,target.id,services))return stale();
    return list();
  }
  async function handle(op,auth,body,signal){
    if(closed)return reply(503);
    const bearer=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(auth||'');
    if(!bearer)return reply(401,{error:'unauthorized'});
    if(requests>=12)return reply(429,{error:'rate_limited'});
    requests++;
    try{
      const {rows:[user]}=await pool.query(`SELECT a.id,a.is_admin FROM tripbook.sessions s
        JOIN tripbook.accounts a ON a.id=s.account WHERE s.token=$1 AND s.expires>clock_timestamp()
        AND a.username IS NOT NULL`,[digest(bearer[1])]);
      if(!user)return reply(401,{error:'unauthorized'});
      if(!['chat','assign','amap'].includes(op)&&!fields(body,[]))return bad();
      const id=user.id;
      if(op==='policy'){
        const usage=await counters(pool);
        const own=report(usage,state,id);
        // Only expose other accounts' contribution to a shared pool as a
        // generic warning, never their limits, identities or statistics.
        const alerts=new Set();
        report(usage,state,null,service=>alerts.add(service));
        if(shared(id,false)&&alerts.has('deepseek'))own.warnings.push('共享 DeepSeek 额度接近或已达上限');
        if(shared(id,true)&&alerts.has('amap'))own.warnings.push('共享高德额度接近或已达上限');
        return reply(200,{mode:mode(id,false),ready:shared(id,false)&&!!state.key,revision:state.revision,
          mapMode:mode(id,true),mapReady:shared(id,true)&&!!state.mapKey,...own});
      }
      if(op==='users'||op==='assign'){
        if(user.is_admin!==true)return denied();
        return op==='users'?await list():await assign(body);
      }
      if(!['chat','models','amap'].includes(op))return reply(404);
      const map=op==='amap',key=map?'mapKey':'key';
      if(!shared(id,map)||!state[key])return denied();
      if(!object(body))return bad();
      const c=new AbortController(),current=state[key];
      live.set(c,{id,service:map?'amap':'deepseek'});
      signal.addEventListener('abort',()=>c.abort(),{once:true});
      if(signal.aborted)c.abort();
      const valid=()=>!closed&&!c.signal.aborted&&shared(id,map)&&state[key]===current;
      let day;
      try{
        return await (map?amap:deepseek)({account:id,key:current,body:op==='models'?null:body,
          signal:c.signal,valid,
          charge:async category=>!!(day=await reserve(pool,()=>state,id,category,valid)),
          recordTokens:n=>addTokens(pool,id,day,n)});
      }finally{
        // The caller closes the signal after piping the last byte, including
        // on downstream disconnect. Keep pending streams revocable until then.
        if(signal.aborted)live.delete(c);
        else signal.addEventListener('abort',()=>live.delete(c),{once:true});
      }
    }finally{requests--}
  }
  return {handle,status,summary,configure,close(){closed=true;abort()}};
}
