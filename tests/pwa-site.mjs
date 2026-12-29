// Run node pwa/build.mjs first. All network traffic stays on a temporary
// loopback port. Neither cloud credentials nor a real database are used.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {packageFunction} from '../pwa/package.mjs';

const manifest = JSON.parse(readFileSync(new URL('../build/pwa-assets.json',import.meta.url)));
const read = name => readFileSync(new URL('../build/pwa/'+name,import.meta.url));

function verifyHeaders(response) {
  assert.equal(response.status,200);
  for (const [name,value] of Object.entries({
    'X-TripBook-Build':manifest.build, 'Cache-Control':'no-cache',
    'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer', 'X-Frame-Options':'DENY',
  })) assert.equal(response.headers.get(name),value);
}

test('generated Neon entry serves the exact offline shell and only public assets', async () => {
  packageFunction();
  const {default: site} = await import('../neon/build/entry.ts');
  const get = (path, init) => site.fetch(new Request('https://example.invalid'+path,init));
  for (const name of manifest.files) {
    const route = '/'+name;
    const bytes = read(name);
    for (const gzip of [false,true]) {
      const response = await get(route,{headers:{'accept-encoding':gzip?'br, gzip':'gzip;q=0'}});
      verifyHeaders(response);
      const encoding = response.headers.get('content-encoding');
      const wire = Buffer.from(await response.arrayBuffer());
      assert.equal(Number(response.headers.get('content-length')),wire.length);
      if (gzip && name.endsWith('.html')) {
        assert.equal(encoding,'gzip');
        assert.ok(wire.length<bytes.length);
      } else if (!gzip) assert.equal(encoding,null);
      const decoded = encoding==='gzip' ? gunzipSync(wire) : wire;
      assert.ok(bytes.equals(decoded),name+' bytes mismatch');
    }
    const head = await get(route,{method:'HEAD'});
    verifyHeaders(head);
    assert.equal(await head.text(),'');
  }
  assert.equal((await (await get('/manifest.webmanifest')).json()).tripbook_protocol,1);
  assert.ok((await (await get('/sw.js')).text()).includes('tripbook-shell-'+manifest.build));
  assert.ok(read('index.html').equals(Buffer.from(await (await get('/')).arrayBuffer())));
  assert.equal((await (await get('/manifest.webmanifest')).json()).tripbook_invites,1);
  for (const join of ['/join','/join/']){
    const page=await get(join);
    verifyHeaders(page);
    assert.ok(read('index.html').equals(Buffer.from(await page.arrayBuffer())));
  }
  const proof=await get('/.well-known/assetlinks.json');
  assert.equal(proof.status,200);
  assert.equal(proof.headers.get('content-type'),'application/json');
  const [entry]=await proof.json();
  assert.equal(entry.target.package_name,'cn.niko.tripbook');
  assert.deepEqual(entry.relation,['delegate_permission/common.handle_all_urls']);
  assert.match(entry.target.sha256_cert_fingerprints[0],/^([A-F0-9]{2}:){31}[A-F0-9]{2}$/);
  assert.equal((await get('/.well-known/assetlinks.json',{method:'POST'})).status,405);
  assert.equal((await get('/join-other')).status,404);
  const nanao = await get('/nanao.html?id=example&plan=1');
  assert.ok(read('nanao.html').equals(Buffer.from(await nanao.arrayBuffer())));
  for (const path of ['/.env','/schema.sql','/index.ts','/neon/build/entry.ts','/icon.svg',
                      '/__proto__','/constructor','/%2e%2e%2fserver/README.md']) {
    assert.equal((await get(path)).status,404,path);
  }
  assert.equal((await get('/sw.js',{method:'POST'})).status,405);
});

test('loopback preview pairs two private devices, synchronizes, and rejects stale or revoked writes',
     {timeout:30000}, async t => {
  const invitation=randomBytes(10).toString('hex').toUpperCase();
  const admin = randomBytes(32).toString('hex');
  const child = spawn(process.execPath,['pwa/serve.mjs'],{
    cwd:new URL('../',import.meta.url),
    env:{PORT:'0',TRIPBOOK_ADMIN:admin,TRIPBOOK_TEST_INVITE:invitation},
    stdio:['ignore','pipe','inherit'],
  });
  const closed = once(child,'exit');
  t.after(async () => {
    if (child.exitCode===null) child.kill('SIGTERM');
    await closed;
  });
  const line = await Promise.race([
    once(child.stdout,'data').then(([data])=>data.toString()),
    closed.then(()=>{throw Error('Local server stopped before listening');}),
  ]);
  assert.ok(!line.includes(admin));
  const origin = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(origin);
  verifyHeaders(await fetch(origin+'/'));
  const cached = await fetch(origin+'/nanao.html?id=fixture');
  verifyHeaders(cached);
  assert.ok(read('nanao.html').equals(Buffer.from(await cached.arrayBuffer())));

  async function api(path, token, body, expected=200, method=body?'POST':'GET') {
    const headers = {'Content-Type':'application/json'};
    if (token) headers.Authorization = 'Bearer '+token;
    const response = await fetch(origin+'/v1/'+path,{method,headers,body:JSON.stringify(body)});
    assert.equal(response.status,expected,path);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal(response.headers.has('x-tripbook-build'),false);
    return response.status===204 ? null : response.json();
  }
  assert.deepEqual(await api('health'),{service:'tripbook',protocol:1});
  await api('create',undefined,{device:'甲',trip:{}},401);
  const trip = {title:'南澳岛',bills:[]};
  await api('create',admin,{device:'安卓',trip},401);
  const register=username=>api('auth/register',undefined,{username,password:randomBytes(12).toString('hex'),inviteCode:invitation,device:'本机'});
  const owner=await register('旅客甲'),member=await register('旅客乙');
  const {token}=await api('cloud/create',owner.token,{device:'安卓',trip});
  const {invite}=await api('invite',token,{});
  await api('join',undefined,{device:'iPhone',invite},401);
  const guest=await api('join',member.token,{device:'iPhone',invite});
  assert.deepEqual(guest.trip,trip);
  await api('trip?since=1',guest.token,undefined,204);
  trip.bills.push({cents:853});
  await api('trip',guest.token,{trip,revision:1},200,'PUT');
  await api('trip',token,{trip,revision:1},409,'PUT');
  assert.deepEqual((await api('trip',token)).trip,trip);
  const {devices} = await api('devices',token);
  await api('revoke',token,{id:devices[1].id});
  await api('trip',guest.token,{trip,revision:2},401,'PUT');
});
