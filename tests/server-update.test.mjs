import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {request} from 'node:http';
import {mkdtemp,readFile,writeFile,rm,readdir,cp,rename,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {createUpdater,validateProgram} from '../deploy/windows-server/updater.mjs';
import {createTestPool} from '../neon/test-pool.ts';
import {issueInvite} from '../neon/registration.ts';
import {newKey,seal,snapshot,openSnapshot} from '../deploy/windows-server/snapshot.mjs';

async function wait(fn,ms=120000){
  const start=Date.now();
  do{
    const result=await fn();
    if(result)return result;
    await delay(125);
  }while(Date.now()-start<ms);
  throw Error('Timed out: '+String(fn).slice(0,100));
}
async function temp(t){
  const dir=await mkdtemp(join(tmpdir(),'tb update '));
  t.after(()=>rm(dir,{force:true,recursive:true,maxRetries:5,retryDelay:500}));
  return dir;
}
test('an unavailable check, invalid program or failed backup must not commit a version',async t=>{
  const root=await temp(t);
  let n=0,prepared=0,resumed=0,started=0;
  const target='3.14.2';
  const u=createUpdater({root,version:'3.14.1',
    discover:async()=>{if(!n++)throw Error('private');return {version:target}},
    stage:async(release,slot)=>{
      const dir=join(slot,'TripBook-Server-3142');
      await mkdir(dir);
      await writeFile(join(dir,'update.json'),JSON.stringify({version:target,product:'TripBook-Windows-x64',
        handler:1,postgres:17,dataFormat:1,rollbackSafe:n>2}));
      return dir;
    },
    prepare:async()=>{prepared++;throw Error('disk')},handoff:()=>{started++},resume:()=>{resumed++}});
  assert(u.check());assert(!u.check());
  await wait(()=>u.status().phase==='failed',2000);
  assert(!u.status().message.includes('private'));
  for(let i=0;i<2;i++){
    assert(u.check());await wait(()=>u.status().phase==='available',2000);
    assert(!u.install('3.14.3'));assert(u.install(target));assert(!u.install(target));assert(!u.check());
    await wait(()=>u.status().phase==='failed',2000);
    assert.match(u.status().message,i?/备份/:/手动迁移/);
  }
  assert.equal(prepared,1);assert.equal(started,0);assert.equal(resumed,2);
  u.close();assert(!u.check());
});

async function port(){
  const s=createServer();
  await new Promise(done=>s.listen(0,'127.0.0.1',done));
  const p=s.address().port;
  await new Promise(done=>s.close(done));return p;
}
const source=process.env.TRIPBOOK_PACKAGE;
const origin='https://demo.test.nyat.app:41000';
test('automatic detection, backup failure, actual rollback, upgrade and next boot from original launcher',
  {skip:!source,timeout:390000},async t=>{
  const work=await temp(t),root=join(work,'data'),dir=join(work,'old bundle');
  await mkdir(root);
  await cp(source,dir,{recursive:true});
  const module=name=>join(dir,'deploy/windows-server',name+'.mjs');
  const {version}=JSON.parse(await readFile(join(source,'update.json')));
  await validateProgram(source,version);
  const old='3.14.1';
  const zip=resolve('build/TripBook-v'+version+'-Windows-x64.zip');
  // In the isolated OLD copy only: feed the real ZIP to the normal verifier.
  // No custom source URL, test switch or credential is exposed in the product.
  const server=await readFile(module('server'),'utf8');
  await writeFile(module('server'),server.replace("VERSION='"+version+"'","VERSION='"+old+"'"));
  await rename(module('release'),module('real'));
  await writeFile(module('release'),`
    import {readFile,writeFile} from 'node:fs/promises';
    import {join} from 'node:path';
    import {createHash} from 'node:crypto';
    import {stageRelease as actual} from './real.mjs';
    export {ReleaseError,compareVersions} from './real.mjs';
    const zip=${JSON.stringify(zip)};
    const digest=b=>createHash('sha256').update(b).digest('hex');
    export async function checkRelease(){
      const data=await readFile(zip);
      return {version:${JSON.stringify(version)},size:data.length,digest:digest(data),checksumDigest:digest(await readFile(zip+'.sha256'))};
    }
    export async function stageRelease(r,dir,progress){
      const base=await actual(r,dir,progress,async url=>new Response(await readFile(zip+(url.endsWith('.sha256')?'.sha256':''))));
      if((await readFile('mode','utf8'))==='rollback'){
        // Candidate actually starts PostgreSQL, then fails the digest gate.
        const p=join(base,'deploy/windows-server/service.mjs');
        await writeFile(p,(await readFile(p,'utf8')).replace('verify:server.verification()', "verify:{...server.verification(),digest:'wrong'}"));
      }
      return base;
    }
  `);
  const {supervise}=await import(pathToFileURL(module('supervisor')));
  const adminPort=await port(),publicPort=await port();
  const admin='http://127.0.0.1:'+adminPort+'/';
  const bin=process.platform==='win32'?undefined:process.env.PGMB;
  const pool=await createTestPool(),db=await pool.connect(),unlock=newKey();
  let inviteCode,seed;
  try{inviteCode=(await issueInvite(db,null,1,1,true)).inviteCode;seed=seal(await snapshot(db),unlock)}
  finally{db.release();await pool.end()}
  let key,worker,error,stopped;
  function boot(){
    key='';stopped=false;
    worker=supervise({base:{dir,version:old},root,bin,adminPort,publicPort,
      started:info=>{key=info.key}}).catch(e=>{error=e}).finally(()=>{stopped=true});
  }
  function call(path,body,headers={}){
    return fetch(admin+path,{method:body===undefined?'GET':'POST',body,headers:{Authorization:'Bearer '+key,...headers},
      signal:AbortSignal.timeout(25000)});
  }
  const status=async()=>{
    if(error)throw error;
    if(!key)return;
    try{const res=await call('status');if(res.ok)return await res.json()}catch{}
  };
  const phase=target=>wait(async()=>{
    const s=await status();if(s?.update.phase===target)return s;
    if(stopped)throw error||Error('unexpected worker exit');
  });
  const mobile=(path,body,token)=>new Promise((done,fail)=>{
    const req=request({host:'127.0.0.1',port:publicPort,path,method:'POST',headers:{
      Host:new URL(origin).host,Origin:origin,'Content-Type':'application/json',Authorization:'Bearer '+token
    }},res=>{
      let b='';res.on('data',x=>b+=x);res.on('end',()=>done({code:res.statusCode,b}));
    });req.on('error',fail);req.end(JSON.stringify(body));
  });
  const install=()=>call('update/install','',{'X-TripBook-Version':version});
  const check=async()=>{
    assert.equal((await call('update/check','')).status,202);
    await phase('available');
  };
  async function stop(){
    if(!stopped){
      await wait(async()=>stopped||await status());
      if(!stopped)assert.equal((await call('stop','')).status,200);
    }
    await worker;if(error)throw error;
  }
  try{
    boot();assert.equal((await wait(status)).running,false);
    assert.equal((await call('install',seed,{'X-TripBook-Origin':origin,'X-TripBook-Unlock':unlock})).status,200);
    const who=await mobile('/v1/auth/register',{username:'testswitch',password:newKey(),device:'升级测试',inviteCode});
    assert.equal(who.code,200);
    const token=JSON.parse(who.b).token;
    const trip={title:'海岛',kind:'custom',plans:[{entries:[]},{entries:[{amount:29600}]}],planLock:'1'};
    assert.equal((await mobile('/v1/cloud/create',{device:'Android',trip},token)).code,200);
    const before=await phase('available');
    assert.equal(before.version,old);
    assert.equal((await mobile('/update/install',{},key)).code,404);
    assert.equal((await call('update/install','',{Authorization:'Bearer bad'})).status,403);
    assert.equal((await call('update/install','',{'X-TripBook-Version':'9.9.9'})).status,409);
    const secret=key;
    const config=await readFile(join(root,'settings.dpapi'));
    const path=join(root,'backups');
    await rename(path,path+'.saved');await writeFile(path,'blocked');
    await writeFile(join(dir,'mode'),'ok');
    assert.equal((await install()).status,202);
    assert.equal((await install()).status,409);
    assert.equal((await call('stop','')).status,409);
    const failure=await phase('failed');assert.match(failure.update.message,/备份/);
    assert.equal(failure.version,old);
    assert.equal((await mobile('/v1/auth/register',{probe:'connection'})).code,200);
    await rm(path);await rename(path+'.saved',path);
    await check();await writeFile(join(dir,'mode'),'rollback');
    assert.equal((await install()).status,202);
    const rolled=await phase('rollback');
    assert.equal(rolled.version,old);assert(rolled.running);assert.equal(key,secret);
    assert.equal(rolled.backup.counts.accounts,1);assert.equal(rolled.backup.counts.rooms,1);
    await assert.rejects(readFile(join(root,'current.json')),{code:'ENOENT'});
    await check();await writeFile(join(dir,'mode'),'ok');
    assert.equal((await install()).status,202);
    const done=await phase('success');
    assert.equal(done.version,version);assert(done.running);assert.equal(done.origin,origin);
    assert.equal(key,secret);assert.equal(done.backup.counts.rooms,1);
    assert.deepEqual(await readFile(join(root,'settings.dpapi')),config);
    const settings=(await readdir(path)).filter(f=>f.endsWith('.settings.dpapi'));
    assert.equal(settings.length,2);
    for(const name of settings){
      assert.deepEqual(await readFile(join(path,name)),config);
      const snap=openSnapshot(await readFile(join(path,name.split('.settings')[0])),unlock);
      assert.equal(snap.digest,openSnapshot(await readFile(done.backup.file),unlock).digest);
    }
    assert.equal((await mobile('/v1/ai/policy',{},token)).code,200);
    await stop();boot();
    const after=await wait(status);
    assert.equal(after.version,version);assert.equal(after.backup.counts.accounts,1);
    assert.equal(after.backup.counts.rooms,1);assert.notEqual(key,secret);
  }finally{await stop()}
});
