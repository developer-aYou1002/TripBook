// Download while serving traffic. Only the verified package may enter maintenance.
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {checkRelease,stageRelease,compareVersions,ReleaseError} from './release.mjs';
import {UserError} from './postgres.mjs';

const day=86400000;
export const programName=v=>'TripBook-Server-'+v.replaceAll('.','');

export async function validateProgram(dir,version){
  const meta=JSON.parse(await readFile(join(dir,'update.json'),'utf8'));
  if(meta.product!=='TripBook-Windows-x64'||meta.version!==version||meta.handler!==1||
     meta.postgres!==17||meta.dataFormat!==1||meta.rollbackSafe!==true)
    throw new UserError('新版需要手动迁移，请按发布说明操作。当前服务未停止。');
}

// settings.dpapi stays encrypted and is only usable by the same Windows account.
// Store beside the verified logical archive, never in the replaceable app folder.
export async function backupSettings(root,file){
  const protectedData=await readFile(join(root,'settings.dpapi'));
  const path=file+'.settings.dpapi';
  if(!protectedData.length)throw Error('settings');
  await writeFile(path,protectedData,{mode:0o600,flag:'wx'});
  if(!(await readFile(path)).equals(protectedData))throw Error('settings');
}

export function createUpdater({root,version,initial,prepare,handoff,resume,discover=checkRelease,stage=stageRelease}){
  let release,closed=false,first,timer;
  const state={phase:initial||'idle',version:'',progress:0,checkedAt:'',message:
    initial==='rollback'?'新版启动或数据核对失败，已重新启动原版。请检查磁盘和发布说明。':
    initial==='success'?'已完成更新，原账号和旅行数据核对通过。':''};
  const installing=()=>['downloading','backup','restarting'].includes(state.phase);
  function fail(e,backup=false){
    state.phase='failed';state.progress=0;
    state.message=e instanceof ReleaseError||e instanceof UserError?e.message:
      backup?'备份或核验失败，更新已取消。请检查磁盘空间和权限，原服务仍在运行。':
      '无法获取或校验更新，请检查 GitHub 连接和剩余空间后重试。原服务仍在运行。';
  }
  function check(){
    if(closed||installing()||state.phase==='checking')return false;
    release=null;
    Object.assign(state,{phase:'checking',message:'',version:'',progress:0});
    void (async()=>{
      try{
        release=await discover(version);
        if(release&&compareVersions(release.version,version)<=0)throw Error('older');
        Object.assign(state,{phase:release?'available':'current',version:release?.version||''});
      }catch(e){release=null;fail(e)}
      finally{state.checkedAt=new Date().toISOString()}
    })();
    return true;
  }
  function install(wanted){
    if(closed||!release||state.phase!=='available'||wanted!==release.version)return false;
    const next=release;
    Object.assign(state,{phase:'downloading',message:'',progress:0});
    void (async()=>{
      let slot;
      try{
        const parent=join(root,'versions');
        await mkdir(parent,{recursive:true,mode:0o700});
        slot=await mkdtemp(join(parent,'v-'));
        const dir=await stage(next,slot,n=>{state.progress=Math.max(0,Math.min(100,Math.round(n)))});
        if(dir!==join(slot,programName(wanted)))throw Error('package');
        await validateProgram(dir,wanted);
        Object.assign(state,{phase:'backup',progress:100});
        const verify=await prepare();
        state.phase='restarting';
        handoff({version:wanted,slot:basename(slot),verify});
      }catch(e){
        resume();
        fail(e,state.phase==='backup');
        release=null;
        if(slot)await rm(slot,{recursive:true,force:true}).catch(()=>{});
      }
    })();
    return true;
  }
  function schedule(){
    if(timer||closed)return;
    if(!initial)first=setTimeout(()=>{if(state.phase==='idle')check()},2000).unref();
    timer=setInterval(check,day).unref();
  }
  function close(){closed=true;clearTimeout(first);clearInterval(timer)}
  return {status:()=>({...state}),installing,check,install,schedule,close};
}
