import {after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {handleAuth, type OtpProvider} from './auth.ts';
import {createTestPool,createEphemeralPgPool} from './test-pool.ts';

const db=await (process.env.TRIPBOOK_EPHEMERAL_POSTGRES==='1'?createEphemeralPgPool():createTestPool());
after(()=>db.end());
const inbox=new Map<string,string>();
const code='238109';
const provider:OtpProvider={
  async send(email){inbox.set(email,code)},
  async verify(email,value){return value===inbox.get(email)&&inbox.delete(email)?'mock-'+email:null}
};
async function api(path:string,body:object|null,token='',status=200,otp:OtpProvider|null=provider) {
  const headers=new Headers({'content-type':'application/json'});
  if(token)headers.set('Authorization','Bearer '+token);
  const req=new Request('https://tests.invalid/v1/auth/'+path,{
    method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined
  });
  const res=await handleAuth(db,req,otp||undefined);
  assert.equal(res.status,status,path+' '+res.status);
  assert.equal(res.headers.get('cache-control'),'no-store');
  const data=await res.json();
  if(status!==200)assert.deepEqual(Object.keys(data),['error']);
  return data;
}
async function run(sql:string,args:unknown[]=[]){
  const conn=await db.connect();
  try{return (await conn.query(sql,args)).rows}finally{conn.release()}
}
test('email proof, throttling, independent sessions, revocation, expiry and log out',async()=>{
  const email='first@example.invalid',device='安卓';
  await api('send',{email:'nope'},'',400);
  await api('send',{email,admin:true},'',400);
  await api('send',{email:'x'.repeat(2099)},'',413);
  await api('send',{email:' FIRST@example.invalid '});
  assert.ok(inbox.has(email));
  await api('send',{email},'',429);
  await api('verify',{email,device,code:'000000'},'',401);
  const a=await api('verify',{email,device,code});
  assert.equal(a.email,email); assert.ok(a.expires>Date.now());
  await api('verify',{email,device,code},'',401);
  await api('me',null,randomBytes(32).toString('base64url'),401);
  await run('DELETE FROM tripbook.auth_limits');
  await api('send',{email});
  const b=await api('verify',{email,code,device:'iPhone'});
  assert.equal(a.account,b.account);assert.notEqual(a.token,b.token);
  const me=await api('me',null,b.token);
  assert.equal(me.sessions.length,2);
  assert.ok(me.sessions.every((s:{added:number})=>s.added>0));
  assert.doesNotMatch(JSON.stringify(me),/token/i);
  const other='next@example.invalid';
  await api('send',{email:other});
  const c=await api('verify',{email:other,code,device});
  const id=me.sessions.find((s:{current:boolean})=>!s.current).id;
  await api('revoke',{id},c.token,404);
  await api('revoke',{id},b.token);
  await api('me',null,a.token,401);
  await api('me',null,b.token);
  await api('logout',{},b.token);
  await api('me',null,b.token,401);
  await run("UPDATE tripbook.sessions SET expires=clock_timestamp()-interval '1 minute' WHERE account=$1",[c.account]);
  await api('me',null,c.token,401);
});
test('server-to-server Neon OTP checks provider identity, email and verification status',async t=>{
  const email='second@example.invalid',device='phone';
  const replies=[
    {success:true},{user:{id:'abc',email,emailVerified:false}},
    {user:{id:'abc',email:'not-mine@example.invalid',emailVerified:true}},
    {user:{id:'abc',email,emailVerified:true}}
  ];
  const base='https://ep-test.neonauth.c-1.aws.neon.tech/neondb/auth';
  process.env.TRIPBOOK_AUTH_URL=base;
  process.env.TRIPBOOK_ORIGIN='https://example.invalid';
  t.mock.method(globalThis,'fetch',async(url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));
    assert.equal(url,base+(body.otp?'/sign-in/email-otp':'/email-otp/send-verification-otp'));
    assert.deepEqual(body,body.otp?{email,otp:code}:{email,type:'sign-in'});
    assert.equal(new Headers(init.headers).get('origin'),process.env.TRIPBOOK_ORIGIN);
    return Response.json(replies.shift());
  });
  await api('send',{email},'',200,null);
  for(const status of [401,401,200])await api('verify',{email,code,device},'',status,null);
  assert.equal(replies.length,0);
  delete process.env.TRIPBOOK_AUTH_URL;
  await api('send',{email},'',503,null);
});
