// Run with node tests/pwa-ai-tools.cjs. No network, API key or account required.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../pwa/ai-tools.js'),'utf8');
const key='simulated-credential-for-amap-only';
const city='汕头市';
const poi=(name,x)=>({name,cityname:city,adname:'南澳县',address:'沿海路',citycode:'0754',location:x+',23.4567891'});
const responses={
  '/v3/geocode/geo':()=>({geocodes:[{adcode:'440500'}]}),
  '/v3/weather/weatherInfo':p=>{
    assert.equal(p.city,'440500');
    if(p.extensions==='base')return {lives:[{city,temperature:'18',weather:'晴',reporttime:'2026-12-30 15:00',extra:'omit me'}]};
    assert.equal(p.extensions,'all');
    return {forecasts:[{city,casts:[{date:'2026-12-31',dayweather:'多云',nightweather:'小雨',daytemp:'19',nighttemp:'15'}]}]};
  },
  '/v3/place/text':p=>{
    if(p.keywords==='同名公园')return {pois:[poi(p.keywords,114),poi(p.keywords,116)]};
    const x=116+['甲','乙','丙','丁','戊','己','庚','辛'].indexOf(p.keywords)/10;
    return {pois:[poi('无效',222),poi('近似地点',116.4),poi(p.keywords,x)]};
  }
};
function setup(mock=()=>{},options={}){
  const calls=[],progress=[],failures=[];
  const fetch=async(href,init)=>{
    try{
      const u=new URL(href), path=u.pathname, p=Object.fromEntries(u.searchParams);
      assert.equal(u.origin,'https://restapi.amap.com');
      assert.equal(p.key,key);
      assert.equal(init.redirect,'error');
      assert.equal(init.credentials,'omit');
      assert.equal(init.referrerPolicy,'no-referrer');
      assert.equal(init.cache,'no-store');
      assert.equal(init.headers,undefined);
      assert.equal(init.signal.aborted,false);
      delete p.key;
      calls.push({path,p});
      let data=await mock(path,p,init.signal);
      if(!data&&responses[path])data=responses[path](p);
      if(!data){
        assert.match(path,/^\/v5\/direction\/(?:driving|walking|electrobike|bicycling|transit\/integrated)$/);
        assert.equal(p.show_fields,'cost');
        const bus=path.endsWith('integrated');
        if(bus){assert.equal(p.city1,'0754');assert.equal(p.city2,'0754')}
        else assert.equal(p.city1,undefined);
        const n=Math.round(Math.abs(parseFloat(p.origin)-parseFloat(p.destination))*10);
        const part={distance:String(n*500),cost:{duration:String(60*n+1)}};
        data={route:{taxi_cost:'13.5',[bus?'transits':'paths']:[part]}};
      }
      return data instanceof Response?data:Response.json({status:'1',...data});
    }catch(err){
      if(err.code==='ERR_ASSERTION')failures.push(err);
      throw err;
    }
  };
  const create=vm.runInNewContext(source+'\ncreateTripTools',{fetch,URL,URLSearchParams,TextDecoder,AbortController,DOMException,setTimeout,clearTimeout});
  const tools=create({key,onStatus:s=>progress.push(s),reserve:120,...options});
  async function invoke(name,args){
    const reply=await tools.invoke(name,{city,...args});
    if(failures.length)throw failures[0];
    assert(!JSON.stringify([tools,progress,reply]).includes(key));
    return JSON.parse(reply);
  }
  const route=(mode='driving',stops=['甲','乙'],optimize=false)=>invoke('amap_route',{mode,stops,optimize});
  return {tools,calls,invoke,route};
}

(async()=>{
  {
    const {tools,calls,invoke}=setup();
    assert.equal(tools.reserve,120);
    assert.deepEqual(Array.from(tools.schemas,s=>s.function.name),['amap_weather','amap_places','amap_route']);
    const weather=await invoke('amap_weather');
    assert.equal(weather.live.temperature,'18');
    assert.equal(weather.live.extra,undefined);
    assert.equal(weather.forecast.casts[0].dayweather,'多云');
    assert.match(tools.facts.join(' '),/2026-12-31/);
    assert.deepEqual(await invoke('amap_weather'),weather);
    assert.equal(calls.length,3);
    const matches=(await invoke('amap_places',{keyword:'甲'})).matches;
    assert.equal(matches.length,2);
    assert.equal(matches[0].name,'甲');
    assert.equal(matches[0].pos,'116.000000,23.456789');
    assert.equal(matches[0].address,'汕头市南澳县沿海路');
  }
  {
    const {tools,calls,route}=setup();
    const result=await route('driving',['甲','丙','乙','丁'],true);
    assert.equal(result.original.minutes,8);
    assert.equal(result.alternative.minutes,6);
    assert.equal(result.savedMinutes,2);
    assert.equal(result.savedMeters,1000);
    assert.deepEqual(result.alternative.stops.map(s=>s.name),['甲','乙','丙','丁']);
    assert.equal(tools.legs.length,6);
    assert.equal(tools.legs[0].minutes,3);
    assert.equal(tools.legs[5].legNo,6);
    assert.equal(tools.legs[5].taxiEstimate,13.5);
    assert.equal(tools.missing,false);
    assert.equal(calls.length,10);
    await route();
    assert.equal(calls.length,10,'repeated route should reuse POIs and metrics');
    for(const mode of ['transit','walking','bicycling','electrobike']){
      const {original}=await route(mode);
      assert.equal(original.complete,true);
      assert.equal(original.legs[0].taxiEstimate,undefined);
      assert.equal(original.legs[0].mode,mode);
    }
    assert.equal(calls.length,14);
  }
  {
    const {tools,route}=setup((path,p)=>p.destination?.startsWith('116.200')?{route:{paths:[{distance:'500',duration:'0'}]}}:null);
    const {original}=await route('walking',['甲','乙','丙']);
    assert.equal(original.complete,false);
    assert.equal(original.minutes,undefined);
    assert.equal(original.legs[1].unavailable,true);
    assert.equal(original.legs[1].legNo,undefined);
    assert.equal(tools.legs.length,1);
    assert.equal(tools.missing,true);
  }
  {
    const {tools,calls,route}=setup();
    assert.match((await route('transit',['同名公园','甲'])).error,/同名/);
    assert.equal(calls.length,1);
    assert.equal(tools.missing,true);
  }
  {
    const {calls,invoke,route}=setup();
    for(const keyword of ['https://example.invalid',key,'138 1234 5678','Name@example.invalid','sk-invalid'])
      assert((await invoke('amap_places',{keyword})).error);
    assert((await invoke('amap_weather',{url:'bad'})).error);
    assert((await invoke('new_tool')).error);
    assert((await route('constructor')).error);
    assert((await route('walking',['甲','乙','https://example.invalid'])).error);
    assert.equal(calls.length,0);
  }
  {
    const {invoke}=setup(()=>({status:'0',infocode:'10001',info:'private error'}));
    const {error}=await invoke('amap_weather');
    assert.match(error,/10001/);
    assert(!error.includes('private error'));
  }
  {
    const {invoke}=setup((path,p)=>p.extensions==='all'?{status:'0'}:null);
    const result=await invoke('amap_weather',{city:'440500'});
    assert.equal(result.live.temperature,'18');
    assert.equal(result.forecast,null);
  }
  for(const mock of [
    ()=>({pois:[poi(key,116)]}),
    ()=>new Response('{"status":"1","pois":[{"name":"'+key.replace('s','\\u0073')+'","location":"116,23"}]}'),
    ()=>{throw Error('Network error '+key)},
    ()=>new Response('x'.repeat(2097153)),
    ()=>new Response('private error '+key,{status:403})
  ]){
    const {invoke}=setup(mock);
    assert((await invoke('amap_places',{keyword:'甲'})).error);
  }
  {
    const controller=new AbortController();
    const {invoke}=setup((path,p,signal)=>{
      controller.abort();
      assert(signal.aborted);
    },{signal:controller.signal});
    await assert.rejects(invoke('amap_weather'),{name:'AbortError'});
  }
  {
    const {calls,tools,route}=setup();
    const stops=['甲','乙','丙','丁','戊','己','庚','辛'];
    for(const mode of ['driving','walking','transit'])await route(mode,stops);
    assert.equal(calls.length,24);
    assert.equal(tools.missing,true);
    assert.match(tools.facts.join(' '),/上限/);
  }
  {
    const {calls,invoke}=setup();
    for(let i=0;i<10;i++)await invoke('amap_weather');
    assert.match((await invoke('amap_weather')).error,/上限/);
    assert.equal(calls.length,3);
  }
  console.log('PWA AMap tools OK · weather / POIs / 5 modes / optimization / missing legs / privacy / cancellation / limits');
})().catch(err=>{console.error(err);process.exitCode=1});
