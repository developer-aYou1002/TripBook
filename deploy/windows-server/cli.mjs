import {spawn} from 'node:child_process';
import {readFile,writeFile,unlink,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {start,VERSION} from './server.mjs';
import {UserError} from './postgres.mjs';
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
    redirect:'error',signal:AbortSignal.timeout(9000)});
  if(!res.ok)throw new UserError('本机服务正在处理其他任务，请稍后重试。');
  return res.json();
}
async function main(){
  if(process.platform!=='win32'||!process.env.LOCALAPPDATA)throw new UserError('请在 Windows x64 上运行。');
  const task=process.argv[2];
  if(!['start','auto','stop','open','backup'].includes(task))throw Error();
  let session;
  try{
    const data=JSON.parse(await readFile(state,'utf8'));
    if(Number.isSafeInteger(data.pid)&&data.pid>0&&/^[\w-]{43}$/.test(data.key)){
      process.kill(data.pid,0);
      const info=await command(data.key,'status');
      if(info.service==='tripbook-windows')session={...data,version:info.version};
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
    if((task==='start'||task==='auto')&&session.version!==VERSION)
      throw new UserError('其他版本仍在运行，本次未切换。请先暂停隧道，用原程序备份并安全停止，再启动新版本。');
    console.log('服务已运行。');show(session.key);return;
  }
  if(task==='stop'){console.log('本账号下没有正在运行的管理服务。');return}
  if(task==='open'||task==='backup')throw new UserError('请先双击「一键启动.cmd」。');
  await mkdir(root,{recursive:true,mode:0o700});
  console.log('TripBook v'+VERSION+' · 正在加载本地服务，请保留窗口。');
  const server=await start({root});
  try{
    await writeFile(state,JSON.stringify({key:server.key,pid:process.pid}),{mode:0o600});
    console.log(server.status().running?'已连接本机数据库，手机入口为 127.0.0.1:3000。':'请在管理页导入迁移包。完成前不要打开樱花隧道。');
    show(server.key);
    for(const event of ['SIGINT','SIGTERM','SIGHUP','SIGBREAK'])process.once(event,()=>void server.close());
    await server.done;
  }finally{
    await server.close();
    try{if(JSON.parse(await readFile(state,'utf8')).pid===process.pid)await unlink(state)}catch{}
  }
  console.log('服务已停止。');
}
main().catch(e=>{
  console.error(e instanceof UserError?e.message:e.code==='EADDRINUSE'?'管理端口 3001 已占用，请检查是否已启动。':'启动未完成。请完整解压正式包，确认数据目录可读写，保留已有数据和备份。');
  process.exitCode=1;
});
