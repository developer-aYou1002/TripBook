// Only accept the exact public release and portable ZIP layout emitted by package.py.
// A panel request never supplies a download URL, an extraction path or a command.
import {createHash} from 'node:crypto';
import {createWriteStream} from 'node:fs';
import {lstat,mkdir,readdir,readFile,rm} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {createInflateRaw,crc32} from 'node:zlib';

export class ReleaseError extends Error {}
const repository='developer-aYou1002/TripBook';
const latest='https://api.github.com/repos/'+repository+'/releases/latest';
const hosts=new Set(['release-assets.githubusercontent.com','objects.githubusercontent.com']);
const MB=1024*1024, maxZip=128*MB;
const digest=b=>createHash('sha256').update(b).digest('hex');
const filename=version=>'TripBook-v'+version+'-Windows-x64.zip';
const downloads=version=>'https://github.com/'+repository+'/releases/download/v'+version+'/';
const validDigest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);

function versionNumbers(v){
  if(typeof v!=='string'||!/^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/.test(v))
    throw new ReleaseError('版本号无效，请核对正式发布版本。');
  return v.split('.').map(Number);
}
export function compareVersions(a,b){
  const x=versionNumbers(a),y=versionNumbers(b);
  return Math.sign(x[0]-y[0]||x[1]-y[1]||x[2]-y[2]);
}
function requireValid(ok){
  if(!ok)throw new ReleaseError('Windows 更新包缺失或校验未通过，已取消更新。请稍后重试。');
}

// Follow only GitHub release asset redirects. Never forward private settings,
// server credentials or the local management session to any download endpoint.
async function get(url,limit,fetchImpl,onProgress){
  const signal=AbortSignal.timeout(onProgress?300000:20000);
  try{
    for(let hop=0;hop<=3;hop++){
      const res=await fetchImpl(url,{redirect:'manual',signal,headers:{'User-Agent':'TripBook-Windows-Updater'}});
      if([301,302,303,307,308].includes(res.status)){
        await res.body?.cancel();
        const next=new URL(res.headers.get('location'));
        requireValid(url!==latest&&next.protocol==='https:'&&hosts.has(next.hostname)&&!next.port&&!next.username&&!next.password);
        url=next.href;
        continue;
      }
      if(res.status!==200||!res.body||Number(res.headers.get('content-length'))>limit){
        await res.body?.cancel();
        throw new ReleaseError(res.status===403||res.status===429?'GitHub 暂时限制访问，请稍后重试。':'无法获取 GitHub 正式发布文件，请检查网络后重试。');
      }
      const data=Buffer.alloc(limit);
      let bytes=0;
      for await(const chunk of res.body){
        requireValid(bytes+chunk.byteLength<=limit);
        data.set(chunk,bytes);
        bytes+=chunk.byteLength;
        onProgress?.(Math.floor(80*bytes/limit));
      }
      return data.subarray(0,bytes);
    }
    throw new ReleaseError('下载重定向次数过多，请稍后重试。');
  }catch(e){
    if(e instanceof ReleaseError)throw e;
    throw new ReleaseError('连接 GitHub 失败或超时，请检查网络后重试。');
  }
}

export async function checkRelease(current,fetchImpl=fetch){
  const bytes=await get(latest,MB,fetchImpl);
  let info;
  try{info=JSON.parse(bytes.toString('utf8'))}catch{throw new ReleaseError('无法读取 GitHub 版本信息，请稍后重试。')}
  requireValid(info?.draft===false&&info.prerelease===false&&typeof info.tag_name==='string'&&info.tag_name.startsWith('v'));
  const version=info.tag_name.slice(1);
  if(compareVersions(version,current)<=0)return null;
  const name=filename(version);
  function asset(file,limit){
    requireValid(Array.isArray(info.assets));
    const rows=info.assets.filter(a=>a?.name===file),a=rows[0];
    requireValid(rows.length===1&&a.state==='uploaded'&&a.browser_download_url===downloads(version)+file&&
      Number.isSafeInteger(a.size)&&a.size>0&&a.size<=limit&&typeof a.digest==='string'&&
      a.digest.startsWith('sha256:')&&validDigest(a.digest.slice(7)));
    return a;
  }
  const zip=asset(name,maxZip),sum=asset(name+'.sha256',1024);
  return {version,size:zip.size,digest:zip.digest.slice(7),checksumDigest:sum.digest.slice(7)};
}

// package.py writes only ordinary, deflated files. Accept neither filesystem
// links nor ZIP64, descriptors, encrypted records, comments or extra fields.
function entries(zip,prefix){
  const end=zip.length-22;
  requireValid(end>=0&&zip.readUInt32LE(end)===0x06054b50&&zip.readUInt32LE(end+4)===0&&zip.readUInt16LE(end+20)===0);
  const count=zip.readUInt16LE(end+10),directory=zip.readUInt32LE(end+16);
  requireValid(count>0&&count<=4096&&count===zip.readUInt16LE(end+8)&&directory+zip.readUInt32LE(end+12)===end);
  let pos=directory,offset=0,total=0;
  const names=new Set(),files=[];
  const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
  for(let i=0;i<count;i++){
    requireValid(pos+46<=end&&zip.readUInt32LE(pos)===0x02014b50&&zip.readUInt32LE(pos+42)===offset);
    const length=zip.readUInt16LE(pos+28),flags=zip.readUInt16LE(pos+8),crc=zip.readUInt32LE(pos+16);
    const size=zip.readUInt32LE(pos+24),packed=zip.readUInt32LE(pos+20);
    requireValid(pos+46+length<=end&&[0,0x800].includes(flags)&&zip.readUInt16LE(pos+10)===8&&
      zip.readUInt32LE(pos+30)===0&&zip.readUInt16LE(pos+34)===0&&(zip.readUInt16LE(pos+40)&0xf000)===0x8000);
    const raw=zip.subarray(pos+46,pos+46+length);
    const path=utf8.decode(raw),name=path.slice(prefix.length);
    requireValid(path.startsWith(prefix)&&name.length<=150&&!names.has(name.toLowerCase()));
    // Restrict names to the portable package alphabet. Exclude drive names,
    // NTFS streams, backslashes, dot components, devices and trailing dots.
    for(const part of name.split('/')){
      requireValid(/^[a-zA-Z0-9_+@.\-\u4e00-\u9fff]+$/.test(part)&&!part.endsWith('.')&&
        !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part));
    }
    names.add(name.toLowerCase());
    const start=offset+30+length;
    total+=size;
    requireValid(packed>0&&size>0&&size<=192*MB&&total<=384*MB&&start+packed<=directory);
    requireValid(zip.readUInt32LE(offset)===0x04034b50&&zip.readUInt16LE(offset+28)===0&&
      zip.subarray(offset+4,offset+28).equals(zip.subarray(pos+6,pos+30))&&raw.equals(zip.subarray(offset+30,start)));
    files.push({name,size,crc,data:zip.subarray(start,start+packed)});
    pos+=46+length;
    offset=start+packed;
  }
  requireValid(pos===end&&offset===directory);
  for(const name of ['runtime/node.exe','pg/bin/pg_ctl.exe','pg/bin/postgres.exe','pg/bin/initdb.exe',
    'deploy/windows-server/cli.mjs','deploy/windows-server/panel.html','deploy/windows-server/panel.js',
    'deploy/windows-server/service.mjs','deploy/windows-server/supervisor.mjs','deploy/windows-server/updater.mjs',
    'deploy/windows-server/release.mjs','update.json','deploy/windows-server/server.mjs','neon/index.ts','build/pwa/index.html','build/pwa/nanao.html',
    '一键启动.cmd','停止服务.cmd','打开管理页.cmd','立即备份.cmd']){
    requireValid(files.some(file=>file.name===name));
  }
  return files;
}

export async function stageRelease(release,outDir,onProgress=()=>{},fetchImpl=fetch){
  const {version,size,digest:expected,checksumDigest}=release;
  versionNumbers(version);
  requireValid(Number.isSafeInteger(size)&&size>0&&size<=maxZip&&validDigest(expected)&&validDigest(checksumDigest));
  let previous=-1;
  const progress=value=>{if(value>previous){previous=value;onProgress(value)}};
  progress(0);
  const name=filename(version),url=downloads(version)+name;
  const sum=await get(url+'.sha256',1024,fetchImpl);
  requireValid(digest(sum)===checksumDigest&&sum.toString('utf8').trimEnd()===expected+'  '+name);
  const zip=await get(url,size,fetchImpl,progress);
  requireValid(zip.length===size&&digest(zip)===expected);
  const prefix='TripBook-Server-'+version.replaceAll('.','');
  const dir=resolve(outDir,prefix);
  let created=false;
  try{
    const files=entries(zip,prefix+'/');
    requireValid((await lstat(outDir)).isDirectory()&&!(await readdir(outDir)).length);
    await mkdir(dir,{mode:0o700});
    created=true;
    for(const [i,file] of files.entries()){
      const dest=join(dir,file.name);
      await mkdir(dirname(dest),{recursive:true,mode:0o700});
      let bytes=0,crc=0;
      await pipeline([file.data],createInflateRaw(),async function* verify(source){
        for await(const part of source){
          bytes+=part.length;
          requireValid(bytes<=file.size);
          crc=crc32(part,crc);
          yield part;
        }
        requireValid(bytes===file.size&&crc===file.crc);
      },createWriteStream(dest,{flags:'wx',mode:0o600}));
      progress(80+Math.floor(19*(i+1)/files.length));
    }
    const source=await readFile(join(dir,'deploy/windows-server/server.mjs'),'utf8');
    requireValid(/export const VERSION=['"]([^'"]+)['"];/.exec(source)?.[1]===version);
    progress(100);
    return dir;
  }catch(e){
    if(created)await rm(dir,{recursive:true,force:true}).catch(()=>{});
    if(e instanceof ReleaseError)throw e;
    throw new ReleaseError('解压更新包失败，请检查磁盘空间、写入权限和文件完整性。');
  }
}
