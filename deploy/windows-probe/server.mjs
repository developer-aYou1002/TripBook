// Only a temporary connectivity check. No live handlers, storage paths, proxy or account form.
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import qrcode from 'qrcode-generator';
import { createSandbox } from './sandbox.mjs';

const makeKey = () => randomBytes(24).toString('base64url');
const assets = new Map(await Promise.all([
  ['/', 'index.html', 'text/html'], ['/style.css','style.css','text/css'], ['/app.js','app.js','text/javascript']
].map(async ([path,name,type]) => [path,[type,await readFile(new URL(name,import.meta.url))]])));
const headers = {
  'Cache-Control':'no-store, max-age=0', 'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff', 'X-Frame-Options':'DENY', 'X-Robots-Tag':'noindex, nofollow, noarchive',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
};
const typeJson = 'application/json';
function send(res, status, data, type=typeJson) {
  const payload = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data));
  res.writeHead(status, {...headers, 'Content-Type':type+'; charset=utf-8','Content-Length':payload.length});
  res.end(payload);
}
function address(raw) {
  if (typeof raw !== 'string' || raw.length>220 || !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+nyat\.app:[1-9][0-9]{0,4}\/?$/i.test(raw)) return '';
  try {return new URL(raw).origin;} catch {return '';}
}
function fields(value,keys) {
  return value && typeof value==='object' && !Array.isArray(value)
      && Object.keys(value).length===keys.length && keys.every(k=>Object.hasOwn(value,k));
}
async function parse(req) {
  if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type']||'') ||
      req.headers['content-encoding'] || Number(req.headers['content-length'])>1024) return null;
  const chunks=[];let total=0;
  try {
    for await (const buf of req.iterator({destroyOnReturn:false})) {
      if ((total+=buf.length)>1024) return null;
      chunks.push(buf);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch { return null; }
}
export async function start({port=3000}={}) {
  const admin=makeKey();
  let mobileKey=makeKey(), site='', stopping, pending=0, hits=0, reset=0;
  const results=new Map(), runs=new Map();
  const sandbox=await createSandbox();
  const probes = new Map([
    ['GET /probe/edge', async()=>({ok:true,service:'tripbook-probe',version:'3.6.2'})],
    ['GET /v1/health',sandbox.health], ['POST /v1/auth/register',sandbox.registration],
    ['POST /probe/roundtrip',sandbox.roundtrip],
  ]);
  const server=http.createServer({maxHeaderSize:8192, headersTimeout:8000, requestTimeout:12000}, (req,res)=>{
    dispatch(req,res).catch(()=>{if(!res.headersSent)send(res,503,{error:'busy'});else res.end();});
  });
  server.maxConnections=48;
  server.keepAliveTimeout=5000;
  server.setTimeout(15000,s=>s.destroy());
  async function close() {
    if(!stopping)stopping=(async()=>{
      const gone=new Promise(resolve=>server.close(resolve));
      server.closeAllConnections();
      await gone;
      await sandbox.close();
      results.clear();runs.clear();
    })();
    return stopping;
  }
  async function dispatch(req,res) {
    const route=req.method+' '+req.url;
    const err=(code,error='invalid')=>send(res,code,{error});
    const ok=data=>send(res,200,data);
    if(req.method==='GET' && assets.has(req.url)) {
      const [type,bytes]=assets.get(req.url);
      return send(res,200,bytes,type);
    }
    if(req.url.includes('?') || req.headers.cookie || req.headers['sec-fetch-site']==='cross-site')return err(400);
    const local='127.0.0.1:'+server.address().port;
    const control=req.headers.host===local && (!req.headers.origin || req.headers.origin==='http://'+local)
      && req.headers.authorization==='Bearer '+admin;
    if(!control && (!site || req.headers.authorization!=='Bearer '+mobileKey ||
       (req.headers.origin && req.headers.origin!==site)))return err(401,'expired');
    if(!control && Date.now()>=reset){hits=0;reset=Date.now()+60000;}
    if(!control && ++hits>180)return err(429,'limit');
    if(control && route==='GET /local/status')return ok({service:'tripbook-probe',results:[...results.values()],site});
    if(control && route==='POST /local/stop'){
      const b=await parse(req);
      if(!fields(b,['stop']) || b.stop!==true)return err(400);
      res.once('finish',()=>setTimeout(()=>void close(),60));
      return ok({stopped:true});
    }
    if(control && route==='POST /local/link'){
      const input=await parse(req), target=address(input?.address);
      if(!target || !fields(input,['address']))return err(400,'address');
      if(site && target!==site){mobileKey=makeKey();results.clear();runs.clear();}
      site=target;
      const url=site+'/#check='+mobileKey;
      const qr=qrcode(0,'M');
      qr.addData(url);
      qr.make();
      return ok({url,svg:qr.createSvgTag({cellSize:4,margin:16,scalable:true})});
    }
    const run=req.headers['x-tripbook-run']||'';
    const isRun=/^[a-z0-9-]{16,48}$/i.test(run);
    if(!control && route==='POST /probe/report'){
      const body=await parse(req);
      const proof=runs.get(run);
      if(!fields(body,['os','network','ok']) || !['ios','android','other'].includes(body.os)
         || !['wifi','cell'].includes(body.network) || typeof body.ok!=='boolean' || !isRun) return err(400);
      runs.delete(run);
      if(body.ok && (proof?.seen.size!==probes.size || Date.now()-proof.time>120000))return err(409,'incomplete');
      if(body.os!=='other') results.set(body.os+'-'+body.network,{...body,time:Date.now()});
      return ok({received:true});
    }
    const probe=probes.get(route);
    if(!probe)return err(404,'not_found');
    if(!control && !isRun)return err(400);
    if(req.method==='POST'){
      const body=await parse(req);
      if(route.endsWith('/register') ? !(fields(body,['probe']) && body.probe==='connection') :
         !(fields(body,['probe']) && body.probe==='roundtrip'))return err(400);
    }
    if(pending>=8)return err(429,'busy');
    pending++;
    try {
      const result=await probe();
      if(!control){
        for(const [id,item] of runs)if(Date.now()-item.time>120000)runs.delete(id);
        if(!runs.has(run)){
          if(runs.size>=40)runs.delete(runs.keys().next().value);
          runs.set(run,{time:Date.now(),seen:new Set()});
        }
        runs.get(run).seen.add(route);
      }
      return ok(result);
    } finally {pending--;}
  }
  try {
    await new Promise((resolve,reject)=>{
      server.once('error',reject);
      server.listen(port,'127.0.0.1',resolve);
    });
  }catch(e){await sandbox.close();throw e;}
  const controlUrl='http://127.0.0.1:'+server.address().port+'/#control='+admin;
  return {controlUrl,get mobileKey(){return mobileKey;},close,done:new Promise(resolve=>server.once('close',()=>resolve()))};
}
