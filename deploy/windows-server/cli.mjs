import {spawn} from 'node:child_process';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {VERSION} from './server.mjs';
import {load,UserError} from './postgres.mjs';
import {openSnapshot} from './snapshot.mjs';
import {backupSettings,validateProgram} from './updater.mjs';
import {compareVersions} from './release.mjs';
import {supervise,selected} from './supervisor.mjs';
const baseApp={dir:join(import.meta.dirname,'../..'),version:VERSION};
const auto=process.argv[2]==='auto';
const root=join(process.env.LOCALAPPDATA||'','TripBook-Server');
const state=join(root,'session.json');
const base='http://127.0.0.1:3001/';
function show(key){
  if(auto||process.env.TRIPBOOK_NO_OPEN==='1')return;
  const u=base+'#control='+key;
  console.log('本机管理页（请勿分享）\n'+u);
  const p=spawn(join(process.env.SystemRoot,'System32','rundll32.exe'),['url.dll,FileProtocolHandler',u],
    {detached:true,stdio:'ignore',windowsHide:true});
  p.on('error',()=>console.log('请将上方地址复制到本机浏览器。'));p.unref();
}
async function command(key,action){
  const res=await fetch(base+action,{headers:{Authorization:'Bearer '+key},method:action==='status'?'GET':'POST',
    redirect:'error',signal:AbortSignal.timeout(action==='backup'?180000:15000)});
  if(!res.ok)throw new UserError('本机服务正在处理其他任务，请稍后重试。');
  return res.json();
}
async function main(){
  if(process.platform!=='win32'||!process.env.LOCALAPPDATA)throw new UserError('请在 Windows x64 上运行。');
  const task=process.argv[2];
  if(!['start','auto','stop','open','backup','upgrade'].includes(task))throw Error();
  let session;
  try{
    const data=JSON.parse(await readFile(state,'utf8'));
    if(Number.isSafeInteger(data.pid)&&data.pid>0&&/^[\w-]{43}$/.test(data.key)){
      process.kill(data.pid,0);
      const info=await command(data.key,'status');
      if(info.service==='tripbook-windows')session={...data,version:info.version,running:info.running};
    }
  }catch{}
  if(session){
    if(task==='stop'){
      await command(session.key,'stop');
      console.log('已请求安全停止，请等原窗口关闭。');return;
    }
    if(task==='backup'){
      const {backup}=await command(session.key,'backup');
      console.log('已加密备份并回读核验。\n'+backup.file);return;
    }
    const installed=await selected(root,baseApp);
    if(task==='upgrade'&&compareVersions(session.version,installed.version)<0){
      if(!session.running)throw new UserError('请先完成原服务的数据导入。');
      await validateProgram(installed.dir,installed.version);
      console.log('正在备份原服务和设置。请暂时停止手机编辑，保留此窗口。');
      const config=await load(root);
      const {backup}=await command(session.key,'backup');
      if(!backup.file.startsWith(join(root,'backups')+'\\'))throw Error('backup');
      openSnapshot(await readFile(backup.file),config.key);
      await backupSettings(root,backup.file);
      console.log('已校验备份，正在安全停止原服务。');
      await command(session.key,'stop');
      const until=Date.now()+150000;
      for(;;){
        try{process.kill(session.pid,0)}catch{break}
        if(Date.now()>until)throw new UserError('原窗口尚未关闭。请检查原服务，稍后再试。');
        await new Promise(resolve=>setTimeout(resolve,250));
      }
    }else{
      if((task==='start'||task==='auto')&&compareVersions(session.version,installed.version)<0)
        throw new UserError('原版仍在运行。请用新版目录中的「一键更新.cmd」自动备份并切换。');
      console.log('服务已运行。');show(session.key);return;
    }
  }else if(task==='upgrade'){
    throw new UserError('请先启动原服务，再运行「一键更新.cmd」。首次部署请运行「一键启动.cmd」。');
  }
  if(task==='stop'){console.log('本账号下没有正在运行的管理服务。');return}
  if(task==='open'||task==='backup')throw new UserError('请先双击「一键启动.cmd」。');
  await mkdir(root,{recursive:true,mode:0o700});
  console.log('正在加载本地服务，请保留窗口。');
  await supervise({root,base:baseApp,started:({key,running,version,first})=>{
    console.log('TripBook v'+version+(running?' · 已连接本机数据库，手机入口为 127.0.0.1:3000。':' · 请在管理页导入迁移包。完成前不要打开樱花隧道。'));
    if(first)show(key);
  }});
  console.log('服务已停止。');
}
main().catch(e=>{
  console.error(e instanceof UserError?e.message:e.code==='EADDRINUSE'?'管理端口 3001 已占用，请检查是否已启动。':'启动未完成。请完整解压正式包，确认数据目录可读写，保留已有数据和备份。');
  process.exitCode=1;
});
