import test from 'node:test';
import assert from 'node:assert/strict';
import { start } from '../deploy/windows-probe/server.mjs';

test('loopback controls, fixed probes, QR destination and latest per-device result are scoped to a run',async t=>{
  const app=await start({port:0});
  t.after(app.close);
  const base=new URL(app.controlUrl).origin;
  const key=app.controlUrl.split('#control=')[1];
  const run='111111111111111111111111';
  async function call(path,token=key,body=null,status=200,headers={}){
    const r=await fetch(base+path,{
      method:body?'POST':'GET', redirect:'manual',
      headers:{Authorization:'Bearer '+token, 'Content-Type':'application/json','X-TripBook-Run':run,...headers},
      body:body?JSON.stringify(body):undefined,
    });
    assert.equal(r.status,status,path);
    assert.equal(r.headers.get('cache-control'),'no-store, max-age=0');
    return r.json();
  }
  const home=await fetch(base);
  assert.match(home.headers.get('content-security-policy'),/connect-src 'self'/);
  const bytes=await home.text();
  assert.ok(!bytes.includes(key) && !bytes.includes(app.mobileKey));
  await call('/v1/health',app.mobileKey,null,401);
  for(const address of ['http://test.nyat.app:8888','https://nyat.app:1234','https://test.nyat.app.evil.test:123',
    'https://a.nyat.app:65536','https://a.nyat.app:8080/#control=key','https://example.org:44','https://a.nyat.app:8080?x']){
    await call('/local/link',key,{address},400);
  }
  const address='https://p.demo.nyat.app:43434';
  const first=await call('/local/link',key,{address});
  const phone=app.mobileKey;
  assert.ok(first.url===address+'/#check='+phone && first.svg.startsWith('<svg'));
  await call('/local/status',phone,null,404);
  await call('/local/stop',phone,{stop:true},404);
  await call('/v1/health',key,null,401,{origin:address});
  await call('/v1/health',phone,null,401,{origin:'https://unexpected.invalid'});
  await call('/v1/health?x=1',phone,null,400);
  await call('/v1/trip',phone,null,404);
  await call('/v1/auth/register',phone,{probe:'connection',code:'unused'},400);
  await call('/v1/auth/register',phone,{username:'test'},400);
  await call('/probe/roundtrip',phone,{probe:'roundtrip',content:'not permitted'},400);
  await call('/probe/roundtrip',phone,{probe:'x'.repeat(1200)},400);
  await call('/probe/report',phone,{ok:true,os:'ios',network:'wifi'},409);
  await call('/probe/report',phone,{ok:false,os:'ios',network:'wifi',detail:'not permitted'},400);
  assert.equal((await call('/local/status')).results.length,0);
  for(const os of ['android','ios']){
    for(const network of ['wifi','cell']){
      assert.equal((await call('/probe/edge',phone)).service,'tripbook-probe');
      assert.equal((await call('/v1/health',phone)).protocol,1);
      assert.equal((await call('/v1/auth/register',phone,{probe:'connection'})).registration,'invite');
      assert.deepEqual(await call('/probe/roundtrip',phone,{probe:'roundtrip'}),{ok:true});
      assert.deepEqual(await call('/probe/report',phone,{os,network,ok:true}),{received:true});
    }
  }
  assert.equal((await call('/local/status')).results.filter(r=>r.ok).length,4);
  await call('/probe/report',phone,{os:'android',network:'wifi',ok:false});
  assert.equal((await call('/local/status')).results.filter(r=>r.ok).length,3);
  await call('/local/link',key,{address:address+'/'});
  assert.equal((await call('/local/status')).results.length,4);
  await call('/local/link',key,{address:'https://other.nyat.app:12345'});
  assert.deepEqual((await call('/local/status')).results,[]);
  await call('/v1/health',phone,null,401);
});
