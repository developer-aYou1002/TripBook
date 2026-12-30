// All service responses are local fixtures. No AMap or account credentials.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMapRelay} from '../deploy/windows-server/amap.mjs';

const key='notARealKey'.padEnd(32,'Z');
const request=(path,params)=>({path,params});
const geo=request('v3/geocode/geo',{address:'南澳县'});
const weather=extensions=>request('v3/weather/weatherInfo',{city:'440523',extensions});
const search=request('v3/place/text',{city:'汕头市',keywords:'青澳湾',extensions:'base',offset:'5',page:'1'});
const origin='117.046290,23.418512',destination='117.132023,23.458020';
const direction=mode=>request('v5/direction/'+mode,{origin,destination,show_fields:'cost',
  ...(mode==='transit/integrated'?{city1:'0754',city2:'0754'}:{})});
const preview=request('v3/staticmap',{location:origin,markers:'mid,,A:'+origin,zoom:'15',size:'680*400'});
const overview=request('v3/staticmap',{markers:'mid,,A:'+origin+'|mid,,B:'+destination,size:'800*620'});

function fixture(mock,opts){
  const charged=[],requests=[];
  const relay=createMapRelay({fetchImpl:async(url,options)=>{
    requests.push({url:new URL(url),options});
    return mock(url,options);
  },...opts});
  const call=(body=geo,overrides)=>relay({body,key,account:'tester',valid:()=>true,
    charge:async kind=>{charged.push(kind);return true},...overrides});
  return {charged,requests,call};
}
const reply=(data={})=>Response.json({status:'1',...data},{headers:{'X-Extra':'private','Set-Cookie':'session=secret'}});

test('geocoding and weather use the exact host and charge separate categories, with narrow JSON results',async()=>{
  const {call,requests,charged}=fixture(async url=>{
    const u=new URL(url);
    if(u.pathname==='/v3/geocode/geo')return reply({geocodes:[{adcode:'440523',other:12},{adcode:'440515'}]});
    if(u.searchParams.get('extensions')==='base')return reply({lives:[{city:'南澳县',weather:'晴',temperature:23,windpower:'3',extra:'unused'}]});
    return reply({forecasts:[{city:'南澳县',casts:[{date:'2027-01-01',dayweather:'晴',extra:1}]}]});
  });
  const first=await call();
  assert.equal(first.status,200);
  assert.deepEqual(await first.json(),{status:'1',geocodes:[{adcode:'440523'}]});
  assert.equal(first.headers.get('cache-control'),'no-store');
  assert.ok(!first.headers.has('x-extra')&&!first.headers.has('set-cookie'));
  assert.deepEqual((await (await call(weather('base'))).json()).lives,[{city:'南澳县',weather:'晴',temperature:'23',windpower:'3'}]);
  assert.deepEqual((await (await call(weather('all'))).json()).forecasts,[{city:'南澳县',casts:[{date:'2027-01-01',dayweather:'晴'}]}]);
  assert.deepEqual(charged,['lbs','weather','weather']);
  for(const [index,{url,options}] of requests.entries()){
    assert.equal(url.origin,'https://restapi.amap.com');
    const req=[geo,weather('base'),weather('all')][index];
    assert.equal(url.pathname,'/'+req.path);
    assert.deepEqual(Object.fromEntries(url.searchParams),{...req.params,key});
    assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
    assert.equal(options.method,'GET');assert.equal(options.body,undefined);
    assert.equal(options.headers,undefined);
  }
});

test('direct search permits optional city, limits rows, removes address-book fields and classifies search',async()=>{
  const {call,charged}=fixture(()=>reply({pois:Array(9).fill({name:'景点',location:origin,tel:'private',citycode:'0754'})}));
  const {city,...noCity}=search.params;
  for(const req of [search,request(search.path,noCity)]){
    const data=await (await call(req)).json();
    assert.equal(data.pois.length,5);
    assert.deepEqual(data.pois[0],{name:'景点',location:origin,citycode:'0754'});
  }
  assert.deepEqual(charged,['places','places']);
});

test('Android and iPhone route shapes preserve travel times but not steps or upstream metadata',async()=>{
  for(const mode of ['driving','walking','bicycling','electrobike','transit/integrated']){
    const name=mode.includes('/')?'transits':'paths';
    const {call,charged}=fixture(()=>reply({route:{taxi_cost:'18.5',secret:4,[name]:[
      {distance:1244,cost:{duration:'166',other:32},steps:[{foo:1}]},{duration:444}]}}));
    const data=await (await call(direction(mode))).json();
    assert.deepEqual(data.route,{taxi_cost:'18.5',[name]:[{distance:'1244',cost:{duration:'166'}}]});
    assert.deepEqual(charged,['lbs']);
  }
});

test('Android static previews restrict size/markers, accept PNG or JPEG only, drop upstream metadata',async()=>{
  for(const [input,magic,type] of [[preview,'89504e470d0a1a0a','image/png'],[overview,'ffd8ff','image/jpeg']]){
    const bytes=Buffer.from(magic,'hex');
    const {call,charged}=fixture(()=>new Response(bytes,{headers:{'Set-Cookie':'private'}}));
    const out=await call(input);
    assert.equal(out.headers.get('content-type'),type);
    assert.equal(out.headers.has('set-cookie'),false);
    assert.deepEqual(Buffer.from(await out.arrayBuffer()),bytes);
    assert.deepEqual(charged,['lbs']);
  }
  for(const malformed of ['<svg>',key,JSON.stringify({status:'0'})]){
    const out=await fixture(()=>new Response(malformed)).call(preview);
    assert.equal(out.status,502);
    assert.ok(!(await out.text()).includes(key));
  }
});

test('bad inputs, missing grants, invalid keys, and excessive quota never reach AMap',async()=>{
  const {call,charged,requests}=fixture(()=>reply());
  const changed=(r,v)=>({...r,params:{...r.params,...v}});
  for(const body of [
    null,{},[],request(geo.path,[]),{...geo,url:'http://example.org'}, {...geo,path:'/v3/geocode/geo'},
    {...geo,path:'v3/geocode/geo?address=other'}, {...geo,path:'https://example.org/'},
    {...geo,path:['v3/geocode/geo']},changed(geo,{address:'我的手机 13456781234'}),
    changed(geo,{address:'私密&key=abc'}),changed(geo,{address:'　'}),changed(geo,{key:'a'}),
    changed(geo,{address:key}),changed(geo,{address:22}),changed(geo,{address:null}),
    weather('extended'),changed(weather('base'),{city:'test'}),changed(search,{page:2}),changed(search,{offset:'30'}),
    changed(search,{keywords:'sk-Abc'}),direction('cycling'),changed(direction('driving'),{origin:'200,90'}),
    changed(direction('walking'),{destination:'1,2|3,5'}),changed(direction('transit/integrated'),{city1:'12'}),
    changed(preview,{location:destination}),changed(preview,{size:'500*999'}),changed(overview,{markers:'http://example.org/'}),
    changed(overview,{markers:'mid,,A:180,10|mid,,C:22,33'}),changed(overview,{markers:'mid,,A:90,91'}),
  ])assert.equal((await call(body)).status,400);
  assert.equal((await call(geo,{account:''})).status,403);
  assert.equal((await call(geo,{valid:()=>false})).status,403);
  assert.equal((await call(geo,{signal:AbortSignal.abort()})).status,403);
  assert.equal((await call(geo,{key:'not amap'})).status,503);
  const limited=await call(geo,{charge:async()=>false});
  assert.equal(limited.status,429);
  assert.equal((await limited.json()).error,'quota_exceeded');
  assert.deepEqual(charged,[]);assert.deepEqual(requests,[]);
});

test('reject reflections, redirects, large payloads and errors without disclosing credentials',async()=>{
  for(const mock of [
    ()=>new Response(null,{status:302,headers:{location:'https://example.org/?key='+key}}),
    ()=>new Response('X'.repeat(2097153)),
    ()=>reply({geocodes:[{adcode:key}]}),
    ()=>new Response(JSON.stringify({status:'1',geocodes:[{adcode:key}]}).replace('notAReal','\\u006eotAReal')),
    ()=>{throw Error('request?key='+key)}
  ]){
    const out=await fixture(mock).call();
    assert.equal(out.status,502);
    assert.ok(!(await out.text()).includes(key)&&!out.headers.has('location'));
  }
  const reject=await fixture(()=>reply({status:'0',infocode:'10003',info:'private'})).call();
  assert.deepEqual(await reject.json(),{status:'0',infocode:'10003'});
});

test('abort, timeout and revocation cut off partial responses, releasing concurrency slots',async()=>{
  const upstream=[];
  let start;
  const attached=new Promise(resolve=>{start=resolve});
  const {call}=fixture((url,{signal})=>{
    upstream.push(signal);if(upstream.length===2)start();
    return new Response(new ReadableStream({start(c){c.enqueue(Buffer.from('{"status":'))}}));
  },{timeoutMs:90});
  const a=new AbortController(),b=new AbortController();
  const jobs=[call(geo,{signal:a.signal}),call(geo,{signal:b.signal})];
  assert.equal((await call()).status,429);
  await attached;
  a.abort();b.abort();
  for(const job of jobs)assert.equal((await job).status,403);
  assert.equal((await call()).status,504);
  assert.equal(upstream.length,3);assert.ok(upstream.every(s=>s.aborted));
  let enabled=true;
  const stub=fixture(()=>reply());
  assert.equal((await stub.call(geo,{valid:()=>enabled,charge:async()=>{enabled=false;return true}})).status,403);
  assert.equal(stub.requests.length,0);
});

test('burst queries are paced even with alternating accounts',async()=>{
  const clock=[];
  const {call}=fixture(()=>{clock.push(performance.now());return reply()});
  for(let i=0;i<4;i++)assert.equal((await call(geo,{account:'a'+(i%2)})).status,200);
  assert.ok(clock[3]-clock[0]>=970);
});
