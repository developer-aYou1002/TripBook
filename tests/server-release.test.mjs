import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {deflateRawSync,crc32} from 'node:zlib';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkRelease,compareVersions,stageRelease,ReleaseError} from '../deploy/windows-server/release.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const product='developer-aYou1002/TripBook';
const endpoint='https://api.github.com/repos/'+product+'/releases/latest';
const next='3.15.0',prefix='TripBook-Server-3150/';
const server='deploy/windows-server/server.mjs';
const required=['runtime/node.exe','pg/bin/pg_ctl.exe','pg/bin/postgres.exe','pg/bin/initdb.exe',
  'deploy/windows-server/cli.mjs','deploy/windows-server/panel.html','deploy/windows-server/panel.js',
  'deploy/windows-server/service.mjs','deploy/windows-server/supervisor.mjs','deploy/windows-server/updater.mjs',
  'deploy/windows-server/release.mjs','update.json',server,'neon/index.ts','build/pwa/index.html',
  'build/pwa/nanao.html','一键启动.cmd','停止服务.cmd','打开管理页.cmd','立即备份.cmd'];

// Minimal deflated fixtures include records that ordinary archivers sanitize.
function zip({extra=[],version=next,skip,symlink=false,badCRC=false}={}){
  const parts=[],directory=[];
  let offset=0;
  for(const file of [...required,...extra].filter(f=>f!==skip)){
    const name=Buffer.from(prefix+file),data=Buffer.from(file===server?"export const VERSION='"+version+"';":file);
    const compressed=deflateRawSync(data);
    const local=Buffer.alloc(30),entry=Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20,4);
    local.writeUInt16LE(0x800,6);
    local.writeUInt16LE(8,8);
    local.writeUInt32LE(badCRC?0:crc32(data),14);
    local.writeUInt32LE(compressed.length,18);
    local.writeUInt32LE(data.length,22);
    local.writeUInt16LE(name.length,26);
    entry.writeUInt32LE(0x02014b50);
    local.copy(entry,6,4);
    entry.writeUInt16LE(symlink?0xa1ff:0x81a4,40);
    entry.writeUInt32LE(offset,42);
    offset+=local.length+name.length+compressed.length;
    directory.push(entry,name);
    parts.push(local,name,compressed);
  }
  const cd=Buffer.concat(directory),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(directory.length/2,8);
  end.writeUInt16LE(directory.length/2,10);
  end.writeUInt32LE(cd.length,12);
  end.writeUInt32LE(offset,16);
  return Buffer.concat([...parts,cd,end]);
}

function registry(data=zip(),version=next){
  const name='TripBook-v'+version+'-Windows-x64.zip';
  const base='https://github.com/'+product+'/releases/download/v'+version+'/';
  const files=[data,Buffer.from(sha(data)+'  '+name+'\n')];
  const assets=files.map((b,i)=>{
    const file=name+(i?'.sha256':'');
    return {name:file,state:'uploaded',size:b.length,digest:'sha256:'+sha(b),browser_download_url:base+file};
  });
  const info={draft:false,prerelease:false,assets,tag_name:'v'+version};
  const fetch=async(url,options)=>{
    assert.equal(options.redirect,'manual');
    assert.ok(options.signal instanceof AbortSignal);
    assert.ok(!Object.keys(options.headers).some(k=>/^authorization$/i.test(k)));
    if(url===endpoint)return Response.json(info);
    const index=assets.findIndex(a=>a.browser_download_url===url);
    if(index>=0)return Response.redirect('https://release-assets.githubusercontent.com/file/'+index,302);
    if(url==='https://release-assets.githubusercontent.com/file/0')return new Response(files[0]);
    if(url==='https://release-assets.githubusercontent.com/file/1')return new Response(files[1]);
    throw Error('unexpected URL');
  };
  return {info,files,fetch};
}
async function temp(t){
  const p=await mkdtemp(join(tmpdir(),'tripbook-release-'));
  t.after(()=>rm(p,{recursive:true,force:true}));
  return p;
}
test('release checks require a newer stable version and verified Windows artifacts',async()=>{
  assert.equal(compareVersions('3.9.1','3.10.0'),-1);
  assert.equal(compareVersions('4.0.0','3.11.0'),1);
  assert.equal(compareVersions('3.15.0','3.15.0'),0);
  for(const v of ['3.2','3.3.1-beta','3.03.1','3.14.0/..',null,{}])assert.throws(()=>compareVersions(v,next),ReleaseError);
  const same=registry();
  assert.equal(await checkRelease(next,same.fetch),null);
  assert.equal(await checkRelease('4.0.0',same.fetch),null);
  for(const damage of [
    r=>r.tag_name='v3.15.0-rc',r=>r.prerelease=true,r=>r.draft=true,r=>r.assets.pop(),
    r=>r.assets[1].digest=null,r=>r.assets[0].size=1e9,r=>r.assets[0].state='open',
    r=>r.assets[0].browser_download_url='https://example.org/fake',r=>r.assets.push(r.assets[1])
  ]){
    const {info,fetch}=registry();
    damage(info);
    await assert.rejects(checkRelease('3.14.0',fetch),ReleaseError);
  }
  await assert.rejects(checkRelease(next,async()=>{throw Error('hidden /private/path')}),e=>e instanceof ReleaseError&&!e.message.includes('private'));
});
test('verified release extracts into a fresh directory with monotone progress',async t=>{
  const out=await temp(t),{fetch}=registry(),events=[];
  const item=await checkRelease('3.14.1',fetch);
  assert.equal(item.version,next);
  const path=await stageRelease(item,out,n=>events.push(n),fetch);
  assert.equal(path,join(out,prefix.slice(0,-1)));
  assert.equal(await readFile(join(path,'一键启动.cmd'),'utf8'),'一键启动.cmd');
  assert.equal(events[0],0);
  assert.equal(events.at(-1),100);
  assert.ok(events.every((v,i)=>!i||events[i-1]<v));
  await writeFile(join(path,'keep'),'keep');
  await assert.rejects(stageRelease(item,out,undefined,fetch),ReleaseError);
  assert.equal(await readFile(join(path,'keep'),'utf8'),'keep');
});
test('reject untrusted redirect destinations, truncated transfers and digest mismatches before extraction',async t=>{
  const out=await temp(t);
  for(const destination of ['https://github.com.example.org/foo','http://release-assets.githubusercontent.com/a',
    'https://127.0.0.1/private','https://release-assets.githubusercontent.com:999/a']){
    const {fetch}=registry();
    const item=await checkRelease('3.14.1',fetch);
    let requests=0;
    await assert.rejects(stageRelease(item,out,undefined,async()=>{requests++;return Response.redirect(destination)}),ReleaseError);
    assert.equal(requests,1);
  }
  for(const damage of [f=>f[0]=f[0].subarray(1),f=>f[0]=Buffer.concat([f[0],Buffer.of(0)]),f=>f[0][0]^=1,f=>f[1][0]^=1]){
    const {files,fetch}=registry();
    const item=await checkRelease('3.14.1',fetch);
    damage(files);
    await assert.rejects(stageRelease(item,out,undefined,fetch),ReleaseError);
  }
  assert.deepEqual(await readdir(out),[]);
});
test('ZIP validation rejects dangerous Windows names, links, malformed data and incompatible packages',async t=>{
  const out=await temp(t);
  const unsafe=['../oops','/etc/file','C:/file','folder\\file','a:b','tmp/AUX.cmd','CON','tmp/..','tmp.','runtime/NODE.exe'];
  for(const data of [Buffer.of(1),zip().subarray(1),zip({badCRC:true}),zip({symlink:true}),
    zip({skip:'update.json'}),zip({skip:'deploy/windows-server/supervisor.mjs'}),zip({version:'3.12.0'}),
    ...unsafe.map(path=>zip({extra:[path]}))]){
    const {fetch}=registry(data);
    const item=await checkRelease('3.14.1',fetch);
    await assert.rejects(stageRelease(item,out,undefined,fetch),ReleaseError);
    assert.deepEqual(await readdir(out),[]);
  }
});
test('actual distributed archive matches the updater format',{skip:!process.env.TRIPBOOK_PACKAGE},async t=>{
  const dir=process.env.TRIPBOOK_PACKAGE;
  const {version}=JSON.parse(await readFile(join(dir,'update.json'),'utf8'));
  const data=await readFile('build/TripBook-v'+version+'-Windows-x64.zip');
  const {fetch}=registry(data,version);
  const item=await checkRelease('0.0.0',fetch);
  const extracted=await stageRelease(item,await temp(t),undefined,fetch);
  for(const name of [server,'deploy/windows-server/release.mjs','build/pwa/index.html','update.json'])
    assert.deepEqual(await readFile(join(extracted,name)),await readFile(join(dir,name)));
});
