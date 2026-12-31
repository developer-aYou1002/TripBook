// The launcher stays alive across upgrades, keeping the existing shortcut and console.
import {fork} from 'node:child_process';
import {createServer} from 'node:net';
import {randomBytes} from 'node:crypto';
import {readFile,writeFile,unlink,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {newKey} from './snapshot.mjs';
import {UserError} from './postgres.mjs';
import {programName,validateProgram} from './updater.mjs';
import {compareVersions} from './release.mjs';

async function atomic(file,value){
  const tmp=file+'.'+randomBytes(6).toString('hex')+'.tmp';
  await writeFile(tmp,JSON.stringify(value),{mode:0o600,flag:'wx'});
  try{await rename(tmp,file)}finally{await unlink(tmp).catch(()=>{})}
}
function slotPath(root,{slot,version}){
  if(!/^v-[a-zA-Z0-9]{6}$/.test(slot)||!/^\d+\.\d+\.\d+$/.test(version))throw Error('slot');
  return join(root,'versions',slot,programName(version));
}
export async function selected(root,base){
  let saved;
  try{saved=JSON.parse(await readFile(join(root,'current.json'),'utf8'))}
  catch(e){if(e.code==='ENOENT')return base;throw e}
  const dir=slotPath(root,saved);
  if(compareVersions(saved.version,base.version)<=0)return base;
  await validateProgram(dir,saved.version);
  return {dir,version:saved.version,slot:saved.slot};
}

// Resolve only when the worker has exited, including on trial failure. Never start
// a second PostgreSQL process while the previous application is shutting down.
function runWorker(app,init,controller,commit,started){
  return new Promise(resolve=>{
    let child,next,live=false,failed=false,committing=Promise.resolve();
    try{
      child=fork(join(app.dir,'deploy/windows-server/service.mjs'),[],{
        execPath:process.platform==='win32'?join(app.dir,'runtime/node.exe'):process.execPath,
        execArgv:[],cwd:app.dir,windowsHide:true,stdio:['ignore','inherit','inherit','ipc']
      });
    }catch{return resolve({live:false})}
    function send(msg){if(child.connected)child.send(msg,e=>{if(e)abort()})}
    let force;
    function abort(){
      if(failed)return;
      failed=true;
      send({type:'stop'});
      force=setTimeout(()=>child.kill(),65000).unref();
    }
    const timer=setTimeout(abort,180000).unref();
    controller.stop=abort;
    child.on('error',abort);
    child.once('close',async code=>{
      clearTimeout(timer);clearTimeout(force);
      await committing;
      resolve({live,next:code===0?next:null,ok:code===0});
    });
    let approved=false;
    child.on('message',m=>{
      if(failed)return;
      if(m.type==='ready'&&!approved){
        if(m.version!==app.version||init.verify&&
          (m.verify?.origin!==init.verify.origin||m.verify?.digest!==init.verify.digest))return abort();
        approved=true;
        committing=commit().then(()=>{if(!failed)send({type:'publish'})},abort);
      }else if(m.type==='live'&&approved&&!live){
        clearTimeout(timer);
        live=true;
        started(m.running);
      }else if(m.type==='handoff'&&live)next=m.next;
    });
    send({...init,version:app.version,type:'start'});
  });
}

export async function supervise({root,base,started,bin,adminPort,publicPort}){
  // Hold a single-instance lock through the gap when both HTTP ports are closed.
  const mutex=createServer(socket=>socket.destroy());
  if(process.platform==='win32'){
    const pipe=String.raw`\\.\pipe\TripBook-Windows-Server-3001`;
    await new Promise((done,fail)=>mutex.once('error',fail).listen(pipe,done))
      .catch(()=>{throw new UserError('服务已启动或正在更新，请稍后打开管理页。')});
  }
  const state=join(root,'session.json'), pointer=join(root,'current.json');
  const key=newKey(),controller={};
  let ending=false;
  function cancel(){ending=true;controller.stop?.()}
  const events=['SIGINT','SIGTERM','SIGHUP','SIGBREAK'];
  for(const event of events)process.on(event,cancel);
  const remember=app=>app.slot?atomic(pointer,{slot:app.slot,version:app.version}):
    unlink(pointer).catch(e=>{if(e.code!=='ENOENT')throw e});
  try{
    let current=await selected(root,base),pending,initial,verify,first=true;
    while(!ending){
      const app=pending||current;
      let changed=false;
      const result=await runWorker(app,{key,root,initial,verify,bin,adminPort,publicPort},controller,async()=>{
        if(first)await atomic(state,{key,pid:process.pid});
        if(pending){await remember(app);changed=true}
      },running=>{started({key,running,version:app.version,initial,first});first=false});
      if(ending)return;
      if(!result.live){
        if(!pending)throw new UserError('启动失败。请保留程序与数据目录，检查窗口提示、端口和磁盘空间。');
        if(changed)await remember(current);
        console.log('新版启动或数据校验未通过，正在重启原版。');
        pending=null;initial='rollback';verify=undefined;
        continue;
      }
      if(!result.ok)throw new UserError('服务意外退出。请从原快捷方式重新启动。');
      if(!result.next)return;
      current=app;
      const n=result.next;
      try{
        if(compareVersions(n.version,current.version)<=0||!n.verify?.digest)throw Error('upgrade');
        const dir=slotPath(root,n);
        await validateProgram(dir,n.version);
        pending={dir,version:n.version,slot:n.slot};verify=n.verify;initial='success';
        console.log('正在启动并验证 v'+n.version+'，请保留窗口。');
      }catch{pending=null;initial='rollback';verify=undefined}
    }
  }finally{
    for(const event of events)process.off(event,cancel);
    try{if(JSON.parse(await readFile(state,'utf8')).pid===process.pid)await unlink(state)}catch{}
    if(mutex.listening)mutex.close();
  }
}
