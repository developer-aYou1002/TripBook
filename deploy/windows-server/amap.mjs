// Windows only. Accept the small set of requests made by TripBook, never a
// caller-supplied URL, credential, headers, return address or output format.
import {setTimeout as sleep} from 'node:timers/promises';

const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const fail=(status,error='amap_unavailable')=>Response.json({error},{status,headers});
const object=o=>!!o&&typeof o==='object'&&!Array.isArray(o);
const exact=(o,...keys)=>object(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const place=s=>{
  if(s.length>80||!s.trim())return false;
  const name=s.normalize('NFKC');
  return /^[\p{L}\p{N} ·()、.,#'&-]+$/u.test(name)&&
    !/sk-|[a-z0-9]{28}/i.test(name)&&name.replace(/[^0-9]/g,'').length<7;
};
function point(s){
  if(!/^-?\d{1,3}(?:\.\d{1,8})?,-?\d{1,2}(?:\.\d{1,8})?$/.test(s))return false;
  const [x,y]=s.split(',').map(Number);
  return Math.abs(x)<=180&&Math.abs(y)<=90;
}
function mapImage(p){
  if(exact(p,'location','zoom','size','markers'))
    return p.zoom==='15'&&p.size==='680*400'&&point(p.location)&&p.markers==='mid,,A:'+p.location;
  if(!exact(p,'size','markers')||p.size!=='800*620')return false;
  const marks=p.markers.split('|');
  return marks.length<=8&&marks.every((m,i)=>m.startsWith('mid,,'+'ABCDEFGH'[i]+':')&&point(m.slice(7)));
}
function validate(body){
  if(!exact(body,'path','params'))return;
  const {path,params:p}=body;
  if(!object(p)||!Object.values(p).every(s=>typeof s==='string'&&s.length>0&&s.length<=384))return;
  switch(path){
    case 'v3/geocode/geo':
      if(exact(p,'address')&&place(p.address))return 'lbs';
      break;
    case 'v3/weather/weatherInfo':
      if(exact(p,'city','extensions')&&/^\d{6}$/.test(p.city)&&['base','all'].includes(p.extensions))return 'weather';
      break;
    case 'v3/place/text':{
      const keys=['keywords','extensions','offset','page'];
      // Android also offers a manual search without a city.
      if((exact(p,...keys)||(exact(p,...keys,'city')&&place(p.city)))&&
        p.offset==='5'&&p.page==='1'&&p.extensions==='base'&&place(p.keywords))return 'places';
      break;
    }
    case 'v3/staticmap':
      if(mapImage(p))return 'lbs';
      break;
    case 'v5/direction/driving':
    case 'v5/direction/walking':
    case 'v5/direction/bicycling':
    case 'v5/direction/electrobike':
    case 'v5/direction/transit/integrated':{
      const bus=path.endsWith('/integrated'),keys=['origin','destination','show_fields'];
      if(bus){
        if(!exact(p,...keys,'city1','city2')||![p.city1,p.city2].every(s=>/^\d{3,4}$/.test(s)))return;
      }else if(!exact(p,...keys))return;
      if(p.show_fields==='cost'&&point(p.origin)&&point(p.destination))return 'lbs';
    }
  }
}

// AMap can return empty arrays in place of strings. Rebuild only the fields
// needed by the clients. Drop extraneous POI contacts, route steps and debug data.
function pick(row,names){
  const data={};
  for(const name of names){
    const s=row?.[name];
    if(typeof s==='string'||typeof s==='number')
      data[name]=String(s).replace(/[\x00-\x1f\x7f]/g,' ').slice(0,160);
  }
  return data;
}
function rows(items,max,fields,extra){
  return (Array.isArray(items)?items:[]).slice(0,max).filter(object).map(o=>({...pick(o,fields),...extra?.(o)}));
}
function clean({path,params},data){
  if(String(data?.status)==='0'&&/^\d{5}$/.test(data.infocode))return {status:'0',infocode:String(data.infocode)};
  if(String(data?.status)!=='1')throw Error();
  const out={status:'1'};
  if(path==='v3/geocode/geo')out.geocodes=rows(data.geocodes,1,['adcode']);
  else if(path==='v3/place/text')out.pois=rows(data.pois,5,['name','cityname','adname','address','location','citycode']);
  else if(path==='v3/weather/weatherInfo'){
    if(params.extensions==='base'){
      out.lives=rows(data.lives,1,['province','city','weather','temperature','winddirection','windpower','humidity','reporttime']);
    }else{
      out.forecasts=rows(data.forecasts,1,['city','reporttime'],o=>({
        casts:rows(o.casts,4,['date','dayweather','nightweather','daytemp','nighttemp','daywind','nightwind','daypower','nightpower'])
      }));
    }
  }else{
    const route=data.route,k=path.endsWith('/integrated')?'transits':'paths';
    out.route=pick(route,['taxi_cost']);
    out.route[k]=rows(route?.[k],1,['distance','duration'],o=>object(o.cost)?{cost:pick(o.cost,['duration'])}:{});
  }
  return out;
}
function imageType(bytes){
  if(bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return 'image/png';
  if(bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex')))return 'image/jpeg';
  throw Error();
}

export function createMapRelay({fetchImpl=globalThis.fetch,timeoutMs=13000}={}){
  // Bound concurrent/queued work. Pace the single shared grant to three
  // starts per second, including route lookups and multi-part forecasts.
  const active=new Map(),starts=[];
  let total=0,dispatch=Promise.resolve();
  return async function relay({account,key,body,signal,valid,charge}){
    const authorized=()=>!signal?.aborted&&valid()===true;
    if(!account||!authorized())return fail(403,'forbidden');
    if(typeof key!=='string'||!/^[a-z0-9]{32}$/i.test(key))return fail(503);
    const category=validate(body);
    if(!category)return fail(400,'invalid_request');
    const running=active.get(account)||0;
    if(total>=6||running>=2)return fail(429,'rate_limited');
    total++;active.set(account,running+1);
    const ctl=new AbortController();
    let reader;
    const cancel=()=>{ctl.abort();reader?.cancel().catch(()=>{})};
    const check=()=>{if(ctl.signal.aborted||!authorized())throw Error()};
    const timer=setTimeout(cancel,timeoutMs);
    signal?.addEventListener('abort',cancel,{once:true});
    try{
      // Serialize only the reservation/start boundary, not response bodies.
      // A delayed database charge cannot bunch subsequent starts into a burst.
      let release;
      const previous=dispatch;
      dispatch=new Promise(resolve=>{release=resolve});
      try{
        await previous;
        check();
        while(starts.length>=3){
          const wait=starts[0]+1000-performance.now();
          if(wait>0)await sleep(Math.ceil(wait),null,{signal:ctl.signal});
          else starts.shift();
        }
        check();
        const charged=await charge(category);
        check();
        if(!charged)return fail(429,'quota_exceeded');
        starts.push(performance.now());
      }finally{release()}
      const url=new URL('https://restapi.amap.com/'+body.path);
      url.search=new URLSearchParams({...body.params,key});
      const res=await fetchImpl(url.href,{
        method:'GET',redirect:'error',credentials:'omit',signal:ctl.signal,cache:'no-store',referrerPolicy:'no-referrer'
      });
      reader=res.body?.getReader();
      check();
      const max=2*1024*1024;
      if(res.status!==200||!reader||Number(res.headers.get('content-length'))>max)return fail(res.status===429?429:502);
      const chunks=[];
      let size=0;
      for(;;){
        const {done,value}=await reader.read();
        check();
        if(done)break;
        if((size+=value.byteLength)>max)return fail(502);
        chunks.push(value);
      }
      const bytes=Buffer.concat(chunks,size);
      if(bytes.includes(key))return fail(502);
      if(body.path==='v3/staticmap')return new Response(bytes,{headers:{...headers,'Content-Type':imageType(bytes)}});
      const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
      const out=clean(body,data);
      // Inspect decoded content too, in case of escaped JSON characters.
      if(JSON.stringify(out).includes(key))return fail(502);
      return Response.json(out,{headers});
    }catch{
      return !authorized()?fail(403,'forbidden'):fail(ctl.signal.aborted?504:502);
    }finally{
      clearTimeout(timer);
      signal?.removeEventListener('abort',cancel);
      cancel();
      total--;
      const left=active.get(account)-1;
      if(left)active.set(account,left);else active.delete(account);
    }
  };
}
