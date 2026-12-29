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
const origin='https://sample.invalid-demo.nyat.app:45321';
const hostname=new URL(origin).host;
const bin=process.platform==='win32'?undefined:process.env.PGMB;
const options={adminPort:0,publicPort:0,bin};
function mobile(server,path,body,token,host=hostname,ref=origin){
  return new Promise((resolve,reject)=>{
    const headers={Host:host,Origin:ref,'Content-Type':'application/json'};
    if(token)headers.Authorization='Bearer '+token;
    const req=request({host:'127.0.0.1',port:server.status().publicPort,path,method:body?'POST':'GET',headers},res=>{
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
    server=await start({...options,root});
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
    const {room}=await call('cloud/create',{device:'安卓',trip:{title:'仅测试',kind:'custom',plans:[]}},user.token);
    await call('cloud/backup',{trip:{title:'测试备份'}},user.token);
    const backup=(await admin('backup'))[1].backup;
    assert.equal(backup.counts.accounts,1);assert.equal(backup.counts.rooms,1);assert.equal(backup.counts.backups,2);
    const archive=await readFile(backup.file);openSnapshot(archive,key);
    await server.close();
    server=await start({...options,root});
    assert.equal(server.status().running,true);
    assert.equal((await call('auth/login',who)).account,user.account);
    assert.equal((await call('cloud/restore',{device:'平板',room},user.token)).trip.title,'仅测试');
    await server.close();
    server=await start({...options,root:join(work,'second')});
    const [restored,z]=await admin('install',archive);
    assert.equal(restored,200,z.error);
    assert.equal((await call('auth/login',who)).account,user.account);
    assert.equal((await call('cloud/restore',{device:'平板',room},user.token)).trip.title,'仅测试');
    assert.equal(z.backup.counts.backups,2);
  }finally{await server?.close();await rm(work,{recursive:true,force:true,maxRetries:3})}
});
