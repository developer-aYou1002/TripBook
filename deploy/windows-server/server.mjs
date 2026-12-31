import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createAi} from './ai.mjs';
import {createApi} from '../../neon/index.ts';
import {createSite} from '../../pwa/site.mjs';
import {packAssets} from '../../pwa/package.mjs';
import {load,save,openDatabase,UserError} from './postgres.mjs';
import {openSnapshot,newKey} from './snapshot.mjs';

import {createUpdater,backupSettings} from './updater.mjs';

export const VERSION='3.14.1';
const local='127.0.0.1';
const text='text/plain; charset=utf-8';
function send(res,code,body='',type=text){
  if(typeof body==='object'&&!Buffer.isBuffer(body)){
    body=JSON.stringify(body);type='application/json; charset=utf-8';
  }
  res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});res.end(body);
}
async function read(req,max){
  if(Number(req.headers['content-length'])>max)throw new UserError('文件过大。');
  const chunks=[];let n=0;
  for await (const b of req.iterator({destroyOnReturn:false})){
    if((n+=b.length)>max)throw new UserError('文件过大。');
    chunks.push(b);
  }
  return Buffer.concat(chunks);
}
function address(input){
  const value=(input||'').trim();
  if(value.length<8||value.length>235||!/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+nyat\.app:[1-9][0-9]{0,4}\/?$/i.test(value))
    throw new UserError('请填写带远程端口的樱花 HTTPS 子域名根地址，去掉旧测试码。');
  try{return new URL(value).origin}catch{throw new UserError('端口号无效。')}
}
function listener(handler){
  return createServer({headersTimeout:15000,requestTimeout:90000,maxHeaderSize:16384},(req,res)=>{
    Promise.resolve(handler(req,res)).catch(e=>{
      if(res.headersSent)return res.destroy();
      send(res,500,{error:e instanceof UserError?e.message:'操作未完成。请保留数据和原备份，检查版本、文件和磁盘空间。'});
    });
  });
}
async function bind(server,port){
  await new Promise((ok,fail)=>server.once('error',fail).listen(port,local,ok));
  return server.address().port;
}
function shutdown(server){
  if(!server?.listening)return;
  return new Promise(resolve=>{
    server.close(resolve);
    const wait=setTimeout(()=>server.closeAllConnections(),30000);wait.unref();
  });
}
export async function start({root,bin,adminPort=3001,publicPort=3000,fetchImpl,control}){
  await mkdir(root,{recursive:true,mode:0o700});
  const key=control?.key||newKey(), bundle=packAssets();
  const settings=await load(root);
  let db, api, ai, active, last, busy=false, closing, failMessage='', resolveDone;
  const done=new Promise(resolve=>{resolveDone=resolve});
  let paused=!!control, requests=0, live=!control;
  const updater=control&&createUpdater({
    root,version:VERSION,initial:control.initial,handoff:control.handoff,
    prepare:async()=>{
      paused=true;
      // Draining sockets alone misses a pending transaction after a phone disconnects.
      const until=Date.now()+60000;
      while(requests){
        if(Date.now()>until)throw new UserError('仍有手机请求正在处理，已取消本次更新。请稍后重试。');
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      last=await db.archive();
      await backupSettings(root,last.file);
      failMessage='';
      return verification();
    },
    resume:()=>{paused=false}
  });
  function verification(){return active?{digest:last.digest,origin:active.origin}:null}
  function publish(){
    live=true;paused=false;
    if(active)updater?.schedule();
  }
  function occupied(){return busy||!live||!!updater?.installing()}
  // No control routes, config files or database exports on the tunnel socket.
  const web=listener(async(req,res)=>{
    if(!api||paused||closing)return send(res,503);
    requests++;
    try{await handleWeb(req,res)}finally{requests--}
  });
  async function handleWeb(req,res){
    const origin=active.origin;
    if(req.headers.host?.toLowerCase()!==new URL(origin).host ||
       (req.headers.origin&&req.headers.origin!==origin)||
       !req.url.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\')||
       !['GET','HEAD','POST','PUT'].includes(req.method))return send(res,403);
    if(Number(req.headers['content-length'])>6*1024*1024)return send(res,413);
    const url=new URL(req.url,origin);
    if(url.origin!==origin)return send(res,400);
    if(url.pathname.startsWith('/v1/ai/')){
      const op=url.pathname.slice(7);
      if(!['policy','users','assign','chat','models','amap'].includes(op))return send(res,404);
      if(req.method!=='POST'||url.search||!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return send(res,400);
      if(!req.headers.authorization)return send(res,401,{error:'unauthorized'});
      const c=new AbortController();
      res.once('close',()=>c.abort());
      try{
        let data;
        try{data=JSON.parse((await read(req,op==='chat'?768*1024:op==='amap'?8192:1024)).toString('utf8'))}
        catch(e){return send(res,e instanceof UserError?413:400)}
        const out=await ai.handle(op,req.headers.authorization,data,c.signal);
        res.writeHead(out.status,{...Object.fromEntries(out.headers),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Accel-Buffering':'no'});
        if(out.body)await pipeline(Readable.fromWeb(out.body),res);
        else res.end();
      }finally{c.abort()}
      return;
    }
    const init={method:req.method,headers:req.headers};
    if(!['GET','HEAD'].includes(req.method)){init.body=Readable.toWeb(req);init.duplex='half'}
    const result=await api.fetch(new Request(url,init));
    res.writeHead(result.status,Object.fromEntries(result.headers));
    res.end(result.body?Buffer.from(await result.arrayBuffer()):undefined);
  }
  async function activate(config,seed){
    let candidate;
    try{
      publicPort=await bind(web,publicPort);
      candidate=await openDatabase(root,config,seed,bin);
      const service=createSite(createApi(candidate.app),bundle);
      const check=await service.fetch(new Request(config.origin+'/v1/auth/register',{method:'POST',
        headers:{'Content-Type':'application/json'},body:'{"probe":"connection"}'}));
      if(!check.ok||(await check.json()).registration!=='invite')throw Error('check');
      last=await candidate.archive();
      if(seed)await save(root,config);
      active=config;db=candidate;api=service;
      ai=createAi({pool:db.app,initial:config.ai,fetchImpl,save:async(next,valid,publish)=>{
        if(occupied()||closing||!valid())return false;
        busy=true;
        try{
          const settings={...active,ai:next};
          await save(root,settings);
          active=settings;
          publish();
          return true;
        }finally{busy=false}
      }});
    }catch(e){
      await shutdown(web);await candidate?.close();
      if(['EADDRINUSE','EACCES'].includes(e.code))throw new UserError('本机 3000 已占用。请先关闭测试隧道和旧检测程序，再启动服务。');
      throw e;
    }
  }
  function status(){
    return {service:'tripbook-windows',version:VERSION,running:!!active&&live,update:live?updater?.status():undefined,origin:active?.origin,build:bundle.build,
      publicPort,ai:ai?.status(),backup:last,warning:failMessage,busy:occupied()};
  }
  async function overview(){
    const summary=await ai?.summary();
    return {...status(),ai:summary};
  }
  const files={'/':['panel.html','text/html; charset=utf-8'],'/panel.js':['panel.js','text/javascript'],'/qr.js':['../../pwa/qr.js','text/javascript']};
  const admin=listener(async(req,res)=>{
    const host=local+':'+adminPort;
    if(req.headers.host!==host||req.headers.origin&&req.headers.origin!=='http://'+host)return send(res,403);
    if(req.method==='GET'&&Object.hasOwn(files,req.url)){
      const [file,type]=files[req.url];
      return send(res,200,await readFile(new URL(file,import.meta.url)),type);
    }
    if(req.headers.authorization!=='Bearer '+key)return send(res,403);
    if(!live)return send(res,503,{error:'正在验证启动状态。'});
    if(req.method==='GET'&&req.url==='/status')return send(res,200,await overview());
    if(req.method!=='POST')return send(res,404);
    if(occupied()||closing)return send(res,409,{error:'正在执行操作，请稍后重试。'});
    if(updater&&active&&['/update/check','/update/install'].includes(req.url)){
      const ok=req.url==='/update/check'?updater.check():updater.install(req.headers['x-tripbook-version']);
      if(!ok)return send(res,409,{error:'更新状态已变化，请重新检查版本。'});
      return send(res,202,{update:updater.status()});
    }
    if(req.url==='/ai-key'&&active){
      let value;
      try{value=JSON.parse((await read(req,2048)).toString('utf8'))}catch{return send(res,400,{error:'密钥格式不正确。'})}
      const code=await ai.configure(value);
      if(code!==200)return send(res,code,{error:code===409?'配置已变化，请点共享区域的「刷新」后重试。':'请检查密钥格式、调用上限及预警比例。'});
      return send(res,200,await overview());
    }
    busy=true;
    try{
      if(req.url==='/stop'){
        send(res,200,{stopped:true});setImmediate(()=>void close());return;
      }
      if(req.url==='/install'&&!active){
        const origin=address(req.headers['x-tripbook-origin']);
        const password=String(req.headers['x-tripbook-unlock']||'').trim();
        const data=await read(req,257*1024*1024);
        let seed;
        try{seed=openSnapshot(data,password)}catch{throw new UserError('备份文件或解锁码不匹配，未导入。')}
        await activate({origin,key:password},seed);
        updater?.schedule();
      }else if(req.url==='/backup'&&active){
        last=await db.archive();failMessage='';
      }else if(req.url==='/address'&&active){
        const origin=address(req.headers['x-tripbook-origin']);
        const next={...active,origin};
        await save(root,next);active=next;
      }else return send(res,409,{error:'操作与当前状态不匹配，禁止覆盖已有数据。'});
      send(res,200,await overview());
    }finally{busy=false}
  });
  adminPort=await bind(admin,adminPort);
  try{if(settings)await activate(settings)}
  catch(e){await shutdown(admin);throw e}
  const timer=setInterval(async()=>{
    if(!db||occupied()||closing)return;
    busy=true;
    try{last=await db.archive();failMessage=''}catch{failMessage='自动备份失败，请检查磁盘剩余空间并手动重试。'}
    finally{busy=false}
  },24*3600*1000);
  timer.unref();
  async function close(){
    if(closing)return closing;
    closing=(async()=>{
      updater?.close();
      clearInterval(timer);
      await shutdown(admin);
      while(busy)await new Promise(resolve=>setTimeout(resolve,50));
      ai?.close();
      await shutdown(web);
      try{if(db)await db.close()}finally{resolveDone()}
    })();return closing;
  }
  return {key,adminPort,done,close,status,publish,verification};
}
