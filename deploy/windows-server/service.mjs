// Child of the original launcher. Session secret and update handshake use private IPC.
import {start,VERSION} from './server.mjs';
import {UserError} from './postgres.mjs';

let server,stopping=false;
async function stop(next){
  if(stopping)return;
  stopping=true;
  if(!server)return;
  try{
    await server.close();
    if(next&&process.connected)process.send({type:'handoff',next});
  }catch{process.exitCode=1}
  finally{if(process.connected)process.disconnect()}
}
process.once('disconnect',()=>void stop());
process.on('message',async message=>{
  if(message.type==='stop')return stop();
  if(message.type==='publish'&&server&&!stopping){
    server.publish();
    process.send({type:'live',running:server.status().running});
    return;
  }
  if(message.type!=='start'||server||stopping)return;
  try{
    if(message.version!==VERSION)throw Error('version');
    const {root,key,initial,bin,adminPort,publicPort}=message;
    server=await start({root,bin,adminPort,publicPort,control:{key,initial,
      handoff:next=>setImmediate(()=>void stop(next))}});
    if(stopping||!process.connected){
      await server.close();
      if(process.connected)process.disconnect();
      return;
    }
    process.send({type:'ready',version:VERSION,verify:server.verification()});
    await server.done;
    // A regular stop comes from the authenticated management socket.
    if(!stopping&&process.connected)process.disconnect();
  }catch(e){
    if(e instanceof UserError)console.error(e.message);
    if(e.code==='EADDRINUSE')console.error('本机管理端口已占用。');
    process.exitCode=1;
    if(process.connected)process.disconnect();
  }
});
