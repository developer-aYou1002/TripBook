import {test} from 'node:test';
import assert from 'node:assert/strict';
import {request} from 'node:http';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createTestPool} from '../neon/test-pool.ts';
import {issueInvite} from '../neon/registration.ts';
import {newKey,seal,snapshot,openSnapshot} from '../deploy/windows-server/snapshot.mjs';
const basedir=resolve(process.env.TRIPBOOK_PACKAGE||'.');
const {start}=await import(pathToFileURL(join(basedir,'deploy/windows-server/server.mjs')));
// Optional local upgrade rehearsal against an extracted, verified earlier release.
// Both versions use the isolated test profile, never the developer's settings.
const initial=process.env.TRIPBOOK_PREVIOUS_PACKAGE?
  (await import(pathToFileURL(resolve(process.env.TRIPBOOK_PREVIOUS_PACKAGE,'deploy/windows-server/server.mjs')))).start:start;
const origin='https://sample.invalid-demo.nyat.app:45321';
const hostname=new URL(origin).host;
const bin=process.platform==='win32'?undefined:process.env.PGMB;
const calls=[];
const options={adminPort:0,publicPort:0,bin,fetchImpl:async(url,init)=>{
  calls.push({url:String(url),auth:new Headers(init.headers).get('authorization')});
  if(String(url).startsWith('https://restapi.amap.com/'))
    return Response.json({status:'1',lives:[{weather:'晴',city:'南澳县'}]});
  if(String(url).endsWith('/models'))return Response.json({data:[{id:'deepseek-flash'}]});
  return Response.json({usage:{total_tokens:36},choices:[{message:{content:'ok'},finish_reason:'stop'}]});
}};
function mobile(server,path,body,token,host=hostname,ref=origin){
  return new Promise((resolve,reject)=>{
    const headers={Host:host,Origin:ref,'Content-Type':'application/json'};
    if(token)headers.Authorization='Bearer '+token;
    const req=request({host:'127.0.0.1',port:server.status().publicPort,path,method:body?(path==='/v1/trip'?'PUT':'POST'):'GET',headers},res=>{
      let text='';res.setEncoding('utf8');res.on('data',s=>text+=s);res.on('end',()=>resolve({code:res.statusCode,text}));
    });req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
  });
}
test('Windows x64 package: install once, sign up, verify persistence and restore on a fresh machine', {timeout:220000},async()=>{
  const pool=await createTestPool(), db=await pool.connect();
  let code,fixture;
  const key=newKey();
  try{
    code=(await issueInvite(db,null,1,1,true)).inviteCode;
    fixture=seal(await snapshot(db),key);
  }finally{db.release();await pool.end()}
  const work=await mkdtemp(join(tmpdir(),'tb-win-'));
  const root=join(work,'profile');
  let server;
  const admin=async(path,data,pass=key)=>{
    const res=await fetch('http://127.0.0.1:'+server.adminPort+'/'+path,{
      method:'POST',headers:{Authorization:'Bearer '+server.key,'X-TripBook-Origin':origin,'X-TripBook-Unlock':pass},body:data});
    const result=await res.json();return [res.status,result];
  };
  const call=async(path,body,token)=>{
    const r=await mobile(server,'/v1/'+path,body,token);
    assert.equal(r.code,200,r.code===200?'ok':r.text.slice(0,120));return JSON.parse(r.text);
  };
  try{
    server=await initial({...options,root});
    assert.equal((await admin('install',fixture,newKey()))[0],500);
    assert.equal(server.status().running,false);
    const [status,r]=await admin('install',fixture);
    assert.equal(status,200,r.error);assert.equal(r.backup.counts.accounts,0);
    assert.equal((await admin('install',fixture))[0],409);
    assert.equal((await mobile(server,'/status')).code,404);
    assert.equal((await mobile(server,'/panel.html')).code,404);
    assert.equal((await mobile(server,'/v1/health',null,null,'localhost')).code,403);
    assert.equal((await mobile(server,'/v1/health',null,null,hostname,'https://other.invalid')).code,403);
    assert.equal((await mobile(server,'/')).code,200);
    assert.equal((await call('health')).protocol,1);
    assert.equal((await call('auth/register',{probe:'connection'})).registration,'invite');
    const who={username:'traveltest',password:newKey(),device:'手机'};
    const user=await call('auth/register',{...who,inviteCode:code});
    assert.equal(user.isAdmin,true);
    const oldTrip={title:'仅测试',kind:'custom',plans:[]};
    const {room,token}=await call('cloud/create',{device:'安卓',trip:oldTrip},user.token);
    await call('cloud/backup',{trip:{title:'测试备份'}},user.token);
    const backup=(await admin('backup'))[1].backup;
    assert.equal(backup.counts.accounts,1);assert.equal(backup.counts.rooms,1);assert.equal(backup.counts.backups,2);
    const legacyArchive=await readFile(backup.file), legacy=openSnapshot(legacyArchive,key);
    if(server.status().ai){
      await configure(newKey());
      await call('ai/assign',{profileId:user.profileId,mode:'shared',revision:server.status().ai.revision},user.token);
    }
    const config=await readFile(join(root,'settings.dpapi'));
    await server.close();
    server=await start({...options,root});
    const info=server.status();
    assert.equal(info.version,'3.15.0');
    assert.equal(info.running,true);
    assert.equal(info.origin,origin);
    assert.deepEqual(await readFile(join(root,'settings.dpapi')),config);
    if(info.ai.configured){
      const oldGrant=await call('ai/policy',{},user.token);
      assert.equal(oldGrant.mode,'shared');assert.equal(oldGrant.mapMode,'personal');
      await configure('');
    }
    assert.equal(openSnapshot(await readFile(info.backup.file),key).digest,legacy.digest);
    assert.deepEqual(info.backup.journal,{rooms:0,events:0});
    assert.deepEqual((await call('trip',null,token)).trip,oldTrip);

    const event={id:'0123456789abcdef0123',at:Date.now(),who:'测试',plan:0,text:'删除测试账目',type:'delete',slot:'计划 A',ref:'item1',
      bill:{id:'item1',amount:8.5,title:'示例',item:'',category:'food',payer:0,day:0,memo:''}};
    const modern={...oldTrip,journal:{version:1,events:[event]}};
    assert.equal((await call('trip',{revision:1,trip:modern},token)).revision,2);
    const denied=await mobile(server,'/v1/trip',{revision:2,trip:oldTrip},token);
    assert.equal(denied.code,409);
    assert.equal(JSON.parse(denied.text).error,'upgrade_required');
    const updated=(await admin('backup'))[1].backup;
    assert.equal(updated.counts.backups,3);
    assert.deepEqual(updated.journal,{rooms:1,events:1});
    assert.ok(!JSON.stringify(updated).includes(event.text));
    const archive=await readFile(updated.file);
    await server.close();
    server=await start({...options,root});
    assert.deepEqual((await call('trip',null,token)).trip,modern);
    assert.equal((await call('auth/login',who)).account,user.account);
    await server.close();

    // Two devices on one invited account observe the same server policy.
    // No active membership, public role or cached UI state grants AI access.
    server=await start({...options,root});
    const invite=await call('auth/invite',{days:'1',uses:'1'},user.token);
    const member={...who,username:'guest380',password:newKey()};
    // Preflight contains no form data. An obsolete Host or Origin fails
    // before registration, and must never spend a use of the private link.
    for(const [host,ref] of [['stale.example.invalid',origin],[hostname,'https://stale.example.invalid']]){
      const denied=await mobile(server,'/v1/auth/register',{probe:'connection'},null,host,ref);
      assert.equal(denied.code,403);assert.equal(denied.text,'');
    }
    const probe=await mobile(server,'/v1/auth/register',{probe:'connection'});
    assert.equal(probe.code,200);assert.equal(JSON.parse(probe.text).registration,'invite');
    assert.equal((await call('auth/invites',null,user.token)).invites.find(x=>x.id===invite.id).remaining,1);
    const inviteCode=invite.inviteCode.replaceAll('-','');
    const a=await call('auth/register',{...member,inviteCode});
    const spent=await mobile(server,'/v1/auth/register',{...member,inviteCode,username:'otherGuest'});
    assert.equal(spent.code,403);assert.equal(JSON.parse(spent.text).error,'invalid_invite_code');
    const b=await call('auth/login',{...member,device:'第二台'});
    const check=t=>call('ai/policy',{},t);
    assert.equal((await check(a.token)).mode,'personal');
    assert.equal((await mobile(server,'/v1/ai/users',{},a.token)).code,403);
    assert.equal((await mobile(server,'/v1/ai/policy',{},token)).code,401);
    assert.equal((await mobile(server,'/v1/ai/models',{},b.token)).code,403);
    assert.equal((await mobile(server,'/v1/ai/models',{},user.token)).code,403);
    assert.equal((await mobile(server,'/ai-key',{},user.token)).code,404);
    const target={profileId:a.profileId,mode:'shared'};
    const before=await call('ai/users',{},user.token);
    assert.equal(before.users.length,2);
    assert.equal((await mobile(server,'/v1/ai/assign',{...target,revision:before.revision},user.token)).code,409);
    async function configure(key){
      const [status,result]=await admin('ai-key',JSON.stringify({revision:server.status().ai.revision,key}));
      assert.equal(status,200);
      if(key)assert.ok(!JSON.stringify(result).includes(key));
    }
    const secret=newKey();
    await configure(secret);
    const adminView=await call('ai/users',{},user.token);
    const edit={...target,revision:adminView.revision};
    assert.equal((await mobile(server,'/v1/ai/assign',edit,b.token)).code,403);
    const allow=await call('ai/assign',edit,user.token);
    assert.equal((await mobile(server,'/v1/ai/assign',edit,user.token)).code,409);
    assert.ok(!JSON.stringify(allow).includes(secret));
    assert.equal((await check(user.token)).mode,'personal');
    const granted=await check(b.token);
    assert.equal(granted.mode,'shared');assert.equal(granted.ready,true);
    assert.equal(granted.mapMode,'personal');assert.equal(granted.mapReady,false);
    assert.equal(granted.revision,allow.revision);
    assert.deepEqual(await check(a.token),await check(b.token));
    assert.equal(calls.length,0);
    await call('ai/models',{},b.token);
    assert.equal(calls.length,1);
    assert.equal(calls[0].auth,'Bearer '+secret);
    const msg={model:'deepseek-flash',stream:false,max_tokens:1024,messages:[{role:'user',content:'周末旅行'}]};
    assert.equal((await call('ai/chat',msg,a.token)).choices[0].message.content,'ok');
    await server.close();
    server=await start({...options,root});
    assert.equal((await check(b.token)).mode,'shared');
    const rotated=newKey();
    await configure(rotated);
    await call('ai/models',{},b.token);
    assert.equal(calls.at(-1).auth,'Bearer '+rotated);
    const copy=(await admin('backup'))[1].backup;
    assert.ok(!JSON.stringify(openSnapshot(await readFile(copy.file),key)).includes(rotated));
    const revoke=await call('ai/assign',{...target,revision:(await check(user.token)).revision,mode:'personal'},user.token);
    assert.equal((await mobile(server,'/v1/ai/chat',msg,b.token)).code,403);
    assert.equal(calls.length,3);
    assert.equal((await check(a.token)).mode,'personal');
    await call('ai/assign',{...target,revision:revoke.revision},user.token);
    await configure('');
    assert.equal((await check(a.token)).mode,'personal');
    await configure(newKey());
    assert.equal((await mobile(server,'/v1/ai/models',{},b.token)).code,403);
    // Exercise two sessions, the real quota table and upgraded per-user
    // authorization. No private profile, live service or credentials involved.
    const mapKey='M'.repeat(32);
    const setGlobal=async patch=>{
      const [status,r]=await admin('ai-key',JSON.stringify({revision:server.status().ai.revision,...patch}));
      assert.equal(status,200);
      assert.ok(!JSON.stringify(r).includes(mapKey));
      return r.ai;
    };
    const change=async patch=>call('ai/assign',{profileId:a.profileId,revision:server.status().ai.revision,...patch},user.token);
    const map={path:'v3/weather/weatherInfo',params:{city:'440523',extensions:'base'}};
    const requestMap=t=>mobile(server,'/v1/ai/amap',map,t);
    assert.equal((await requestMap(a.token)).code,403);
    assert.equal((await mobile(server,'/v1/ai/assign',{profileId:a.profileId,revision:server.status().ai.revision,mapMode:'shared'},user.token)).code,409);
    const setup=await setGlobal({mapKey});
    assert.equal(setup.mapCount,0);
    assert.equal(setup.usage.deepseek,1);
    assert.equal(setup.usage.tokens,36);
    assert.equal((await mobile(server,'/v1/ai/assign',{profileId:a.profileId,revision:setup.revision,mapMode:'shared'},a.token)).code,403);
    assert.equal((await mobile(server,'/v1/ai/assign',{profileId:a.profileId,revision:setup.revision,limits:{amap:-1,deepseek:2}},user.token)).code,400);
    const mapOnly=await change({mapMode:'shared',limits:{amap:1,deepseek:2}});
    assert.ok(!JSON.stringify(mapOnly).includes(mapKey));
    assert.equal(mapOnly.mapCount,1);
    assert.equal((await check(b.token)).mapReady,true);
    assert.equal((await check(b.token)).mode,'personal');
    assert.equal((await requestMap(user.token)).code,403);
    assert.equal((await mobile(server,'/v1/ai/amap',{...map,path:'v3/unlisted'},a.token)).code,400);
    const pair=await Promise.all([requestMap(a.token),requestMap(b.token)]);
    assert.deepEqual(pair.map(r=>r.code).sort(),[200,429]);
    assert.equal(JSON.parse(pair.find(r=>r.code===429).text).error,'quota_exceeded');
    assert.equal(JSON.parse(pair.find(r=>r.code===200).text).lives[0].weather,'晴');
    assert.ok(!JSON.stringify(pair).includes(mapKey));
    assert.equal(calls.filter(c=>c.url.startsWith('https://restapi.amap.com/')).length,1);
    assert.equal(new URL(calls.at(-1).url).searchParams.get('key'),mapKey);
    assert.ok(!calls.at(-1).auth);
    assert.equal((await check(a.token)).usage.weather,1);
    assert.equal((await check(user.token)).usage.amap,0);
    const both=await change({mode:'shared'});
    assert.equal(both.users.find(u=>u.profileId===a.profileId).mapMode,'shared');
    assert.match((await check(b.token)).warnings.join(''),/高德/);
    const chat=t=>mobile(server,'/v1/ai/chat',msg,t);
    const simultaneous=await Promise.all([chat(a.token),chat(b.token)]);
    assert.deepEqual(simultaneous.map(r=>r.code).sort(),[200,429]);
    assert.equal((await check(b.token)).usage.tokens,72);
    assert.equal((await check(b.token)).usage.todayDeepseek,2);
    await change({limits:{amap:0,deepseek:0}});
    const global=await setGlobal({limits:{...setup.limits,threshold:50,weather:1,monthlyDeepseek:2}});
    assert.equal(global.warnings.length,2);
    assert.equal((await chat(b.token)).code,429);
    assert.equal((await requestMap(a.token)).code,429);
    assert.equal((await check(b.token)).warnings.length,2);
    assert.equal((await check(user.token)).warnings.length,0);
    const newArchive=openSnapshot(await readFile((await admin('backup'))[1].backup.file),key);
    assert.ok(!JSON.stringify(newArchive).includes(mapKey));
    await server.close();server=await start({...options,root});
    assert.equal((await check(b.token)).mapReady,true);
    assert.equal((await check(b.token)).usage.todayAmap,1);
    assert.equal((await check(b.token)).usage.tokens,72);
    assert.equal((await chat(a.token)).code,429);
    const noMaps=await setGlobal({mapKey:''});
    assert.equal(noMaps.count,1);
    assert.equal(noMaps.mapCount,0);
    assert.equal((await requestMap(b.token)).code,403);
    await setGlobal({mapKey});
    assert.equal((await requestMap(a.token)).code,403);
    await change({mapMode:'shared'});
    await configure('');
    assert.equal((await check(b.token)).mapMode,'shared');
    assert.equal((await check(b.token)).mode,'personal');
    await change({mapMode:'personal'});
    assert.equal((await requestMap(b.token)).code,403);
    assert.deepEqual((await call('trip',null,token)).trip,modern);
    await server.close();

    for(const [name,bytes,trip,backups] of [['legacy',legacyArchive,oldTrip,2],['modern',archive,modern,3]]){
      server=await start({...options,root:join(work,name)});
      const [restored,z]=await admin('install',bytes);
      assert.equal(restored,200,z.error);
      assert.equal((await call('auth/login',who)).account,user.account);
      assert.deepEqual((await call('cloud/restore',{device:'平板',room},user.token)).trip,trip);
      assert.equal(z.backup.counts.backups,backups);
      await server.close();
    }
  }finally{await server?.close();await rm(work,{recursive:true,force:true,maxRetries:3})}
});
