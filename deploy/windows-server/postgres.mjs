// Local PostgreSQL cluster per Windows profile. No network database mode or demo fallback.
import {installMeter} from './meter.mjs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {mkdir,writeFile,readFile,unlink,rename,access,appendFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {newKey,restore,snapshot,openSnapshot,seal,counts,journalCounts} from './snapshot.mjs';
const {Pool}=createRequire(new URL('../../neon/package.json',import.meta.url))('pg');
const windows=process.platform==='win32';
const clusterBin=fileURLToPath(new URL('../../pg/bin/',import.meta.url));
const secretOptions={mode:0o600,flag:'wx'};
const suffix=()=>randomBytes(8).toString('hex');
export class UserError extends Error {}
function protect(data,decode=false){
  // Linux/macOS are used only to exercise disposable test clusters.
  if(!windows) return data;
  const op=decode?'Unprotect':'Protect';
  const script="Add-Type -AssemblyName System.Security; $ErrorActionPreference='Stop'; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::"+op+"($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))";
  const path=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const out=execFileSync(path,['-NoLogo','-NoProfile','-NonInteractive','-Command',script],
    {input:data.toString('base64'),windowsHide:true,timeout:30000,stdio:['pipe','pipe','pipe']});
  if(out.length===0) throw Error('protect');
  return Buffer.from(out.toString().trim(),'base64');
}
export async function load(root){
  let b;
  try{b=await readFile(join(root,'settings.dpapi'))}catch(e){if(e.code==='ENOENT')return null;throw e}
  try {
    const c=JSON.parse(protect(b,true));
    if(!/^cluster-[0-9a-f]{16}$/.test(c.name)||!c.app||!c.key||!Number.isInteger(c.port))throw Error();
    return c;
  }catch { throw new UserError('无法解锁原数据库配置。请使用首次部署时的 Windows 账号，不要删除数据目录。'); }
}
export async function save(root,config){
  const tmp=join(root,'settings-'+suffix()+'.tmp');
  await writeFile(tmp,protect(Buffer.from(JSON.stringify(config))),secretOptions);
  await rename(tmp,join(root,'settings.dpapi'));
}
async function choosePort(){
  const s=createServer();
  await new Promise((resolve,reject)=>s.once('error',reject).listen(0,'127.0.0.1',resolve));
  const port=s.address().port;
  await new Promise(resolve=>s.close(resolve));
  return port;
}
export async function openDatabase(root,config,seed,bin=clusterBin){
  const fresh=!!seed;
  const run=(cmd,args,ok=[0])=>{
    try {
      execFileSync(join(bin,cmd+(windows?'.exe':'')),args,{windowsHide:true,timeout:95000,
        // On Windows pg_ctl starts a long-lived cmd.exe child. A captured pipe
        // can remain open after pg_ctl exits. The server already logs to -l.
        stdio:'ignore',
        cwd:bin,
        env:{...process.env,PATH:bin+(windows?';':':')+process.env.PATH,PGDATABASE:'postgres',PGHOST:'127.0.0.1',PGPASSWORD:'',PGOPTIONS:'',PGSERVICE:'',PGSSLMODE:'disable',LC_ALL:'C'}});
      return 0;
    }catch(e){
      if(ok.includes(e.status))return e.status;
      if(e.status===3221225781||e.status===-1073741515||args[0]==='--version')
        throw new UserError('数据库运行库未就绪。请完整解压，按教程安装微软 VC++ x64 运行库后重试。');
      throw new UserError('数据库 '+cmd+' 操作失败。检查磁盘空间、目录权限、端口和运行库，保留数据目录。');
    }
  };
  run('initdb',['--version']);
  if(fresh){
    if(await load(root))throw new UserError('已有数据库，禁止覆盖。');
    Object.assign(config,{name:'cluster-'+suffix(),owner:newKey(),app:newKey(),port:await choosePort()});
  }
  const dir=join(root,config.name);
  const ctl=(op,args=[],ok)=>run('pg_ctl',[op,'-D',dir,...args],ok);
  if(fresh){
    const pw=join(root,'init-'+suffix()+'.tmp');
    try{
      await writeFile(pw,config.owner+'\n',secretOptions);
      run('initdb',['-D',dir,...(windows?['-L',join(bin,'..','share')]:[]),'--locale=C','--encoding=UTF8',
        '--username=tb_owner','--auth=scram-sha-256','--pwfile='+pw,'--no-instructions']);
    }finally{await unlink(pw).catch(()=>{})}
    await appendFile(join(dir,'postgresql.conf'),"\nlisten_addresses='127.0.0.1'\nport="+config.port+"\nlog_statement='none'\nlog_min_error_statement='panic'\nlog_parameter_max_length_on_error=0\n"+(windows?'':"unix_socket_directories=''\n"));
  }
  await access(join(dir,'PG_VERSION'));
  if(ctl('status',[],[0,3])===3)ctl('start',['-l',join(dir,'server.log'),'-w','-t','75']);
  const pool=(user,password,max)=>{
    const p=new Pool({host:'127.0.0.1',port:config.port,user,password,database:'postgres',max,
      ssl:false,connectionTimeoutMillis:8000,idleTimeoutMillis:15000,query_timeout:35000,statement_timeout:30000});
    p.on('error',()=>{});return p;
  };
  const owner=pool('tb_owner',config.owner,1);
  const app=pool('tb_service',config.app,5);
  let closed=false;
  async function close(){
    if(closed)return;closed=true;
    await Promise.all([app.end(),owner.end()]);
    ctl('stop',['-m','fast','-w','-t','45']);
  }
  async function archive(){
    const c=await owner.connect();
    try{
      const s=await snapshot(c), bytes=seal(s,config.key);
      const path=join(root,'backups');
      await mkdir(path,{recursive:true,mode:0o700});
      const file=join(path,'TripBook-'+s.created.replace(/[:.]/g,'-')+'-'+suffix()+'.tbk');
      const tmp=file+'.tmp';
      await writeFile(tmp,bytes,secretOptions);
      if(openSnapshot(await readFile(tmp),config.key).digest!==s.digest)throw Error('archive');
      await rename(tmp,file);
      // Compare the full snapshot across a restart, without exposing it in /status.
      return Object.defineProperty({file,created:s.created,counts:counts(s),journal:journalCounts(s)},'digest',{value:s.digest});
    }finally{c.release()}
  }
  try{
    if(fresh){
      const c=await owner.connect();
      try{
        await restore(c,seed);
        if(!/^[\w-]{43}$/.test(config.app))throw Error();
        await c.query("CREATE ROLE tb_service LOGIN PASSWORD '"+config.app+"' NOSUPERUSER NOCREATEDB NOCREATEROLE");
        await c.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA tripbook TO tb_service; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA tripbook TO tb_service; GRANT USAGE ON ALL SEQUENCES IN SCHEMA tripbook TO tb_service");
        if((await snapshot(c)).digest!==seed.digest)throw Error('post-commit mismatch');
      }finally{c.release()}
    }
    await app.query('SELECT a.profile_id,r.revision FROM tripbook.accounts a,tripbook.rooms r LIMIT 0');
    await installMeter(owner);
    return {app,archive,close};
  }catch(e){await close();throw e}
}
