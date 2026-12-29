import { spawn } from 'node:child_process';
import { readFile, mkdir, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const win = process.platform==='win32';
const root = path.join(win && process.env.LOCALAPPDATA || os.tmpdir(), 'TripBook-Probe-362');
const session = path.join(root,'local.json');
const prefix = 'http://127.0.0.1:3000';
const quiet = process.env.TRIPBOOK_PROBE_NO_OPEN==='1';
async function removeOwn(pid) {
  try{
    const info=JSON.parse(await readFile(session,'utf8'));
    if(info.pid===pid)await unlink(session);
  }catch{}
}
async function running() {
  try{
    const info=JSON.parse(await readFile(session,'utf8'));
    if(!/^[\w-]{32}$/.test(info.key)||!Number.isSafeInteger(info.pid)||info.pid<=0)return;
    process.kill(info.pid,0);
    const data=await localCommand(info.key);
    if(data.service==='tripbook-probe')return info;
  }catch{}
}
async function localCommand(key,stop=false) {
  const req={headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(3500),redirect:'error'};
  if(stop){req.method='POST';req.headers['Content-Type']='application/json';req.body='{"stop":true}'}
  const response=await fetch(prefix+(stop?'/local/stop':'/local/status'),req);
  if(!response.ok)throw new Error();
  return response.json();
}
function openPage(key){
  if(quiet)return;
  const url=prefix+'/#control='+key;
  console.log('电脑控制页（仅本机使用，请勿分享）\n'+url);
  if(!win)return;
  const file=path.join(process.env.SystemRoot||'C:\\Windows','System32','rundll32.exe');
  const browser=spawn(file,['url.dll,FileProtocolHandler',url],{detached:true,stdio:'ignore',windowsHide:true});
  browser.on('error',()=>console.log('请把上方完整地址复制到电脑浏览器。'));
  browser.unref();
}
async function main(){
  console.log('TripBook 3.6.2  |  Windows 临时连接检测');
  const command=process.argv[2]||'start';
  if(!['start','stop','open'].includes(command))throw Error();
  const found=await running();
  if(command==='stop'){
    if(!found){console.log('没有正在运行的本机检测。');return;}
    if(!(await localCommand(found.key,true)).stopped)throw Error();
    console.log('已通知本机检测程序结束。请同时关闭樱花中的测试隧道。');
    return;
  }
  if(found){
    console.log('检测已在运行，正在打开原来的控制页。');openPage(found.key);return;
  }
  if(command==='open'){
    console.log('尚未启动。请先双击「一键启动.cmd」。');process.exitCode=1;return;
  }
  console.log('正在准备临时数据库。无需管理员权限，无需填写账号。');
  const {start}=await import('./server.mjs');
  let server;
  try{server=await start();}
  catch(e){
    if(['EADDRINUSE','EACCES'].includes(e.code)){
      console.error('127.0.0.1:3000 已被占用或不可用。请不要将该端口映射出去。\n请先检查占用程序，关闭冲突服务后再启动。');
      process.exitCode=2;return;
    }
    throw e;
  }
  const key=server.controlUrl.split('#control=')[1];
  try{
    await mkdir(root,{recursive:true,mode:0o700});
    await writeFile(session,JSON.stringify({key,pid:process.pid}),{mode:0o600});
    for(const event of ['SIGINT','SIGTERM','SIGHUP'])process.once(event,()=>void server.close());
    console.log('本机已启动 · 127.0.0.1:3000\n保持此窗口打开。测试完成后请先关闭测试隧道，再双击「停止检测.cmd」。');
    openPage(key);
    await server.done;
  }finally{
    await server.close();
    await removeOwn(process.pid);
  }
  console.log('检测已停止，模拟记录和测试码已失效。');
}
main().catch(()=>{
  console.error('启动或操作失败。请完整解压到本地可读写的短路径，检查是否缺少文件，重新启动后再试。');
  process.exitCode=1;
});
