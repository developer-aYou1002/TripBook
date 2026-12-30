// Only the Windows service can hold a shared DeepSeek credential. This state
// lives beside the protected database configuration, outside all trip data.
import {random,digest,reply} from '../../neon/protocol.ts';
import {createRelay} from './deepseek.mjs';

const denied=()=>reply(403,{error:'forbidden'});
const bad=()=>reply(400,{error:'invalid_request'});
const stale=()=>reply(409,{error:'policy_changed'});
const fields=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)
  && Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k));

export function createAi({pool,initial,save,fetchImpl}){
  const relay=createRelay({fetchImpl});
  let state=initial||{revision:random(),key:'',shared:[]};
  const shared=id=>state.shared.includes(id);
  const live=new Map();
  let requests=0,closed=false;
  function abort(id){
    for(const [controller,owner] of live)if(!id||owner===id)controller.abort();
  }
  const status=()=>({revision:state.revision,configured:!!state.key,count:state.shared.length});
  // save() checks the revision again inside the single writer shared with
  // address changes. Publish only after the protected settings were replaced.
  async function change(expected,key,ids,id){
    if(closed||expected!==state.revision)return false;
    const next={revision:random(),key,shared:ids};
    return save(next,()=>!closed&&expected===state.revision,()=>{
      state=next;
      abort(id);
    });
  }
  async function configure(body){
    if(!fields(body,['key','revision'])||typeof body.key!=='string'||
       (body.key!==''&&!/^[A-Za-z0-9_~.+/=-]{12,512}$/.test(body.key)))return 400;
    // Clearing a key also clears grants. A future key starts opt-in again.
    return await change(body.revision,body.key,body.key?state.shared:[])?200:409;
  }
  async function list(){
    const {rows}=await pool.query(`SELECT id,profile_id,username,nickname FROM tripbook.accounts
      WHERE username IS NOT NULL ORDER BY profile_id`);
    return reply(200,{...status(),users:rows.map(u=>({
      profileId:String(u.profile_id),username:u.username,nickname:u.nickname||'',
      mode:shared(u.id)?'shared':'personal'
    }))});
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
      if(op!=='chat'&&op!=='assign'&&!fields(body,[]))return bad();
      if(op==='policy'){
        const on=shared(user.id);
        return reply(200,{mode:on?'shared':'personal',ready:on&&!!state.key,revision:state.revision});
      }
      if(op==='users'||op==='assign'){
        if(user.is_admin!==true)return denied();
        if(op==='users')return await list();
        if(!fields(body,['profileId','mode','revision'])||typeof body.profileId!=='string'||
          !/^[1-9][0-9]{0,18}$/.test(body.profileId)||!['shared','personal'].includes(body.mode))return bad();
        const {rows:[target]}=await pool.query('SELECT id FROM tripbook.accounts WHERE profile_id::text=$1 AND username IS NOT NULL',[body.profileId]);
        if(!target||body.revision!==state.revision)return stale();
        const next=new Set(state.shared);
        if(body.mode==='shared'){
          if(!state.key)return reply(409,{error:'key_required'});
          next.add(target.id);
        }else next.delete(target.id);
        if(next.size!==state.shared.length&&!await change(body.revision,state.key,[...next],target.id))return stale();
        return await list();
      }
      if(op!=='chat'&&op!=='models')return reply(404);
      if(!shared(user.id)||!state.key)return denied();
      if(op==='chat'&&(!body||typeof body!=='object'||Array.isArray(body)))return bad();
      const c=new AbortController(),current=state.key;
      live.set(c,user.id);
      signal.addEventListener('abort',()=>c.abort(),{once:true});
      if(signal.aborted)c.abort();
      try{
        return await relay({account:user.id,key:current,body:op==='models'?null:body,
          signal:c.signal,valid:()=>!closed&&!c.signal.aborted&&shared(user.id)&&state.key===current});
      }finally{
        // The caller closes the signal after piping the last byte, including
        // on downstream disconnect. Keep pending streams revocable until then.
        if(signal.aborted)live.delete(c);
        else signal.addEventListener('abort',()=>live.delete(c),{once:true});
      }
    }finally{requests--}
  }
  return {handle,status,configure,close(){closed=true;abort()}};
}
