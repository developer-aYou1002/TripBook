import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { handle } from '../deploy/workers-check/index.mjs';

const root = 'https://tripbook-check.example';
const path = '/v1/auth/register';
const health = '/v1/health';
const env = { PROBES:{ async limit(){ return { success:true }; } } };
const request = (url, init = {}) => new Request(root + url, init);
const post = (body = '{"probe":"connection"}', headers = {}) => request(path, {
  method:'POST', body, headers:{'Content-Type':'application/json', ...headers},
});
const forbidden = () => { throw new Error('Unexpected upstream call'); };

test('phone page is self-contained, no-store and has a new nonce per visit', async () => {
  const a = await handle(request('/'), env, forbidden);
  const b = await handle(request('/'), env, forbidden);
  assert.equal(a.status, 200);
  assert.equal(a.headers.get('cache-control'), 'no-store');
  const csp = a.headers.get('content-security-policy');
  assert.notEqual(csp, b.headers.get('content-security-policy'));
  const html = await a.text();
  assert.match(html, /手机直连测试/);
  assert.doesNotMatch(html, /<form|<input|https?:\/\/|localStorage|document\.cookie|indexedDB|serviceWorker/);
  const nonce = csp.match(/script-src 'nonce-([a-f0-9]+)'/)[1];
  assert.ok(html.includes('<script nonce="'+nonce+'">'));
  assert.ok(html.includes('<style nonce="'+nonce+'">'));
  const edge = await handle(request('/edge'), env, forbidden);
  assert.deepEqual(await edge.json(), { service:'tripbook-check', version:'3.6.2' });
});

test('the only upstream requests are fixed, anonymous probes to the same service as Android', async () => {
  const source = await readFile(new URL('../android/src/cn/niko/tripbook/SyncTransport.java', import.meta.url), 'utf8');
  const origin = source.match(/DEFAULT\s*=\s*"(https:\/\/[^"]+)"/)[1];
  for (const req of [request(health),post(undefined,{'Content-Type':'application/json; charset=utf-8',Origin:root})]) {
    req.headers.set('X-Client-Secret', 'do-not-forward');
    req.headers.set('X-Forwarded-Host', 'untrusted.invalid');
    const register = req.method === 'POST';
    const payload = register ? { service:'tripbook', registration:'invite' } : { service:'tripbook', protocol:1 };
    let called = 0;
    const res = await handle(req,env,async (url, init) => {
      called++;
      assert.equal(url, origin+(register?path:health));
      assert.equal(init.method, req.method);
      assert.equal(init.redirect, 'manual');
      assert.equal(init.body,register?'{"probe":"connection"}':undefined);
      assert.deepEqual(Object.keys(init.headers).sort(),register?['Accept','Cache-Control','Content-Type']:['Accept','Cache-Control']);
      assert.ok(init.signal);
      return Response.json({...payload, other:'discard'},{headers:{'Set-Cookie':'discard=1'}});
    });
    assert.equal(called,1);
    assert.equal(res.status,200);
    assert.equal(res.headers.get('set-cookie'),null);
    assert.equal(res.headers.get('cache-control'),'no-store');
    assert.deepEqual(await res.json(),payload);
  }
});

test('no account action, invitation, session, cross-origin call, query, redirect target or alternate method', async () => {
  let calls = 0;
  for (const r of [
    request('/v1/auth/login',{method:'POST'}),request('/v1/trip'),request('/v1/cloud/backup',{method:'POST'}),
    request(path),request(health,{method:'PUT'}),request(health+'?next=https://other.invalid'),request('//other.invalid'),
    request(health,{headers:{'Sec-Fetch-Site':'cross-site'}}),
    post('{"username":"invalid","password":"do-not-send"}'), post('{"probe":"connection","code":"unused"}'),
    post('{"probe":"connection","probe":"connection"}'),post(''),post('a'.repeat(100000)),
    post(undefined,{'Content-Type':'text/plain'}),post(undefined,{Cookie:'test=stub'}),
    post(undefined,{Authorization:'Bearer stub'}),post(undefined,{Origin:'https://elsewhere.invalid'}),
  ]) {
    const res = await handle(r,env,()=>{calls++;forbidden()});
    assert.ok([400,404].includes(res.status));
    assert.doesNotMatch(await res.text(),/do-not-send|stub|unused/);
  }
  assert.equal(calls,0);
});

test('upstream denials are distinguishable from edge failures and never reflect headers or body', async () => {
  for(const status of [301,403,429,500,503]){
    const res=await handle(post(),env,async()=>new Response('sensitive',{status,headers:{Location:'https://other.invalid'}}));
    assert.equal(res.status,502);
    assert.equal(res.headers.get('location'),null);
    assert.deepEqual(await res.json(),{error:'upstream',status});
  }
  for(const fake of [new Response('<html>bad</html>'),Response.json({protocol:1}),Response.json({service:'tripbook',registration:'invite'})]){
    const res=await handle(request(health),env,async()=>fake);
    assert.deepEqual(await res.json(),{error:'unexpected'});
  }
  const fail=await handle(post(),env,async()=>{throw new Error('private')});
  assert.deepEqual(await fail.json(),{error:'unreachable'});
  const limited=await handle(post(),{PROBES:{limit:async()=>({success:false})}},forbidden);
  assert.equal(limited.status,429);
});
