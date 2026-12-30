// Offline fixtures only. Never read an environment key or contact a real service.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRelay} from '../deploy/windows-server/deepseek.mjs';

const key='example-credential-not-real';
const body={
  model:'deepseek-flash',max_tokens:24576,response_format:{type:'json_object'},
  stream:false,thinking:{type:'disabled'},
  messages:[{role:'system',content:'规划旅行'},{role:'user',content:'去深圳'}]
};
const {response_format,...chat}=body;
chat.stream=true;chat.max_tokens=8192;
const send=(relay,options={})=>relay({account:'guest',key,body,valid:()=>true,...options});
const reply=()=>Response.json({choices:[{finish_reason:'stop',message:{content:'好的'}}]});
const data=(delta,finish_reason=null)=>'data: '+JSON.stringify({choices:[{delta,finish_reason}]})+'\r\n\r\n';
const end='data: [DONE]\n\n';
const sse=stream=>new Response(stream,{headers:{'Content-Type':'text/event-stream; charset=utf-8'}});
const wrap=(fetchImpl,options)=>createRelay({fetchImpl,...options});

test('fixed upstream, sanitized model list and JSON completion',async()=>{
  const calls=[];
  const relay=wrap(async(url,options)=>{
    calls.push({url,options});
    if(options.method==='GET')return Response.json({data:[{id:'deepseek-flash',owner:key},{id:key}]});
    return Response.json({id:key,choices:[{message:{content:'{"days":[]}',extra:key},finish_reason:'stop'}],
      usage:{total_tokens:42,extra:key}},{headers:{'Set-Cookie':key,'X-Test':key}});
  });
  const probe=await send(relay,{body:null});
  assert.deepEqual(await probe.json(),{data:[{id:'deepseek-flash'}]});
  assert.equal(calls[0].url,'https://api.deepseek.com/models');
  assert.equal(calls[0].options.body,undefined);
  const r=await send(relay);
  assert.equal(r.status,200);
  assert.equal(calls[1].url,'https://api.deepseek.com/chat/completions');
  const {options}=calls[1];
  assert.equal(options.method,'POST');
  assert.equal(options.headers.Authorization,'Bearer '+key);
  assert.equal(options.redirect,'error');
  assert.equal(options.credentials,'omit');
  assert.deepEqual(JSON.parse(options.body),body);
  assert.equal(r.headers.get('cache-control'),'no-store');
  assert.equal(r.headers.get('set-cookie'),null);
  assert.equal(r.headers.get('x-test'),null);
  assert.deepEqual(await r.json(),{
    choices:[{message:{role:'assistant',content:'{"days":[]}'},finish_reason:'stop'}],usage:{total_tokens:42}
  });
});

test('reject unauthorized, unknown parameters, excessive limits and foreign tools before fetching',async()=>{
  let calls=0;
  const relay=wrap(async()=>{calls++;return reply()});
  assert.equal((await send(relay,{valid:()=>false})).status,403);
  assert.equal((await send(relay,{signal:AbortSignal.abort()})).status,403);
  assert.equal((await send(relay,{key:''})).status,503);
  for(const invalid of [
    {},{...body,url:'https://example.org/'},{...body,key:'mine'},{...body,headers:{}},
    {...body,stream:'true'},{...body,thinking:{type:'enabled'}},{...body,n:10},
    {...body,model:'arbitrary'},{...body,max_tokens:24577},{...chat,max_tokens:8193},
    {...body,messages:[{role:'user',content:'x'.repeat(100001)}]},
    {...body,messages:[{role:'user',content:'bad',file:{}}]},
    {...chat,tools:[{type:'function',function:{name:'unexpected',description:'not an app tool'}}]},
    {...chat,response_format:{type:'json_object'}},
  ])assert.equal((await send(relay,{body:invalid})).status,400);
  assert.equal(calls,0);
});

test('streaming is incremental and UTF-8 safe, supports Android tool calls and follow-up requests',async()=>{
  let wire,first=true;
  const relay=wrap(async(url,options)=>{
    const request=JSON.parse(options.body);
    assert.equal(options.headers.Accept,'text/event-stream');
    assert.equal(request.model,'deepseek-v4-pro');
    if(first){
      first=false;
      const fn=request.tools[0].function;
      assert.equal(fn.name,'amap_weather');
      assert.deepEqual(fn.parameters.required,['city']);
      assert.equal(fn.parameters.private,undefined);
      return sse(new ReadableStream({start(out){wire=out}}));
    }
    assert.equal(request.messages.at(-1).tool_call_id,'call_0');
    return sse(data({content:'有阳光'})+data({},'stop')+end);
  });
  const tool={type:'function',function:{name:'amap_weather',description:'天气',parameters:{private:true}}};
  const ask={...chat,model:'deepseek-v4-pro',tools:[tool]};
  const response=await send(relay,{body:ask});
  const reader=response.body.getReader();
  const b=Buffer.from(': ping\r\n\r\n'+data({role:'assistant',content:'好的'}));
  const split=b.indexOf('好')+1;
  wire.enqueue(b.subarray(0,split));wire.enqueue(b.subarray(split));
  const patch=async()=>JSON.parse((await reader.read()).value.toString().slice(5)).choices[0];
  assert.equal((await patch()).delta.content,'好的');
  const call={type:'function',id:'call_0',function:{name:'amap_weather',arguments:'{"city":"深圳"}'}};
  wire.enqueue(Buffer.from(data({tool_calls:[{...call,index:0}]})+data({},'tool_calls')+end));
  assert.deepEqual((await patch()).delta.tool_calls,[{index:0,...call}]);
  assert.equal((await patch()).finish_reason,'tool_calls');
  assert.equal((await reader.read()).value.toString(),end);
  assert.equal((await reader.read()).done,true);
  ask.messages=[...ask.messages,{role:'assistant',content:'',tool_calls:[call]},
    {role:'tool',tool_call_id:'call_0',content:'晴'}];
  const text=await (await send(relay,{body:ask})).text();
  assert.match(text,/有阳光/);assert.ok(text.endsWith(end));
});

test('upstream errors, redirects, oversized responses and echoed credentials are not forwarded',async()=>{
  for(const [upstream,status] of [
    [new Response(key,{status:302,headers:{location:'https://example.org/'}}),502],
    [new Response(key,{status:401}),502],[new Response(key,{status:429}),429],
    [Response.json({error:{message:key}}),502],
    [Response.json({choices:[{message:{content:key},finish_reason:'stop'}]}),502],
    [new Response('x'.repeat(1048577)),502],
    [null,502]
  ]){
    const relay=wrap(async()=>{if(!upstream)throw Error(key);return upstream});
    const res=await send(relay);
    assert.equal(res.status,status);assert.equal(res.headers.get('location'),null);
    assert.ok(!(await res.text()).includes(key));
  }
  for(const wire of [
    'data: '+JSON.stringify({error:{message:key}})+'\n\n'+end,
    data({content:key})+end,
    data({content:key.slice(0,12)})+data({content:key.slice(12)})+end,
    data({content:'开始'})
  ]){
    const res=await send(wrap(async()=>sse(wire)),{body:chat});
    const text=await res.text();
    assert.ok(!text.includes(key.slice(0,12)));assert.ok(!text.includes(end));
  }
});

test('per-account and total concurrency include open streams, cancellation immediately frees slots',async()=>{
  const aborts=[];
  const relay=wrap(async(url,options)=>{
    if(options.headers.Accept==='application/json')return reply();
    aborts.push(options.signal);
    return sse(new ReadableStream());
  });
  const streams=[];
  for(const account of ['one','two','three']){
    for(let i=0;i<2;i++)streams.push(await send(relay,{account,body:chat}));
    assert.equal((await send(relay,{account})).status,429);
  }
  assert.equal((await send(relay,{account:'four'})).status,429);
  for(const r of streams)await r.body.cancel();
  assert.ok(aborts.every(signal=>signal.aborted));
  assert.equal((await send(relay,{account:'four'})).status,200);
  for(let i=0;i<12;i++)assert.equal((await send(relay)).status,200);
  assert.equal((await send(relay)).status,429);
  assert.equal((await send(relay,{account:'other'})).status,200);
});

test('abort, expiry, timeout and mid-stream revocation release active requests',async()=>{
  const delayed=wrap(async(url,{signal})=>new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(Error(key)),{once:true});
  }),{timeoutMs:20});
  assert.equal((await send(delayed)).status,504);
  const ctl=new AbortController();
  const wait=send(delayed,{signal:ctl.signal});
  ctl.abort();
  assert.equal((await wait).status,403);
  let allowed=true,wire,aborted=false;
  const relay=wrap(async()=>sse(new ReadableStream({
    start(out){wire=out},cancel(){aborted=true}
  })));
  const stream=await send(relay,{body:chat,valid:()=>allowed});
  allowed=false;
  wire.enqueue(Buffer.from(data({content:'do not forward'})+end));
  assert.equal(await stream.text(),'');
  assert.equal(aborted,true);
  const cancel=new AbortController();
  const open=await send(relay,{body:chat,signal:cancel.signal});
  wire.enqueue(Buffer.from(data({content:'queued'})+end));
  cancel.abort();
  assert.equal(await open.text(),'');
  const stalled=wrap(async()=>sse(new ReadableStream()),{timeoutMs:20});
  assert.equal(await (await send(stalled,{body:chat})).text(),'');
  assert.equal(await (await send(stalled,{body:chat})).text(),'');
});
