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
const webTool={type:'deepseek_web_search'};
const search={...chat,stream:false,max_tokens:1200,tools:[webTool]};
const thinking={type:'enabled'};
const weather={type:'function',function:{name:'amap_weather',description:'天气'}};
const deepChat={...chat,thinking,tools:[weather]};
const call={type:'function',id:'request0',function:{name:'amap_weather',arguments:'{"city":"深圳"}'}};
const toolTurn={role:'assistant',content:'',tool_calls:[call],reasoning_content:'temporary'};
const result={role:'tool',tool_call_id:'request0',content:'晴'};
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
    {...body,stream:'true'},{...body,thinking:{type:'auto'}},{...body,n:10},
    {...chat,thinking:{type:'enabled',extra:1}},{...chat,thinking:null},{...chat,thinking:true},
    {...body,model:'arbitrary'},{...body,max_tokens:24577},{...chat,max_tokens:8193},
    {...body,messages:[{role:'user',content:'x'.repeat(100001)}]},
    {...body,messages:[{role:'user',content:'bad',file:{}}]},
    {...chat,tools:[{type:'function',function:{name:'unexpected',description:'not an app tool'}}]},
    {...chat,response_format:{type:'json_object'}},
  ])assert.equal((await send(relay,{body:invalid})).status,400);
  assert.equal(calls,0);
});

test('thinking is opt-in for chat and JSON planning, ordinary answers discard private deltas',async()=>{
  const seen=[];
  const relay=wrap(async(url,options)=>{
    const req=JSON.parse(options.body);
    seen.push(req.thinking.type);
    if(req.stream)return sse(data({reasoning_content:'temporary'})+data({content:'晴'},'stop')+end);
    return Response.json({choices:[{finish_reason:'stop',message:{content:'{}',reasoning_content:'temporary'}}]});
  });
  for(const req of [{...body,thinking:undefined},{...body,thinking},{...chat,thinking},deepChat]){
    const res=await send(relay,{body:req});
    assert.equal(res.status,200);
    const wire=await res.text();
    assert.doesNotMatch(wire,/reasoning_content|temporary/);
    if(req.stream)assert.ok(wire.includes('晴')&&wire.endsWith(end));
    else assert.equal(JSON.parse(wire).choices[0].message.content,'{}');
  }
  assert.deepEqual(seen,['disabled','enabled','enabled','enabled']);
});

test('a completed thinking tool call carries only the current AMap turn, including a final no-tools request',async()=>{
  const seen=[];
  const relay=wrap(async(url,options)=>{
    const req=JSON.parse(options.body);
    seen.push(req);
    if(seen.length===1)return sse(data({reasoning_content:'temp'})+data({reasoning_content:'orary'})+
      data({tool_calls:[{index:0,id:call.id}]})+data({tool_calls:[{index:0,function:call.function}]},'tool_calls')+
      'data: {"choices":[]}\n\n'+end);
    return sse(data({reasoning_content:'discard'})+data({content:'晴'},'stop')+end);
  });
  const res=await send(relay,{body:deepChat});
  const wire=await res.text();
  assert.ok(wire.endsWith(end));
  const frames=wire.slice(0,-end.length).trim().split('\n\n').map(row=>JSON.parse(row.slice(5)).choices[0]);
  assert.equal(frames.at(-1).finish_reason,'tool_calls');
  assert.equal(frames.at(-1).delta.reasoning_content,toolTurn.reasoning_content);
  assert.equal(frames.at(-1).delta.tool_calls[0].function.name,'amap_weather');
  assert.ok(frames.slice(0,-1).every(frame=>!Object.hasOwn(frame.delta,'reasoning_content')));
  for(const v of ['temporary','','a'.repeat(80000)]){
    const messages=[...chat.messages,{...toolTurn,reasoning_content:v},result];
    const reply=await send(relay,{body:{...chat,thinking,messages,tools:v?[weather]:undefined}});
    assert.equal(reply.status,200);
    assert.deepEqual(seen.at(-1).messages,messages);
    assert.doesNotMatch(await reply.text(),/reasoning_content|temporary|discard/);
  }
});

test('reject stale, excessive, malformed and non-tool continuations before contacting the provider',async()=>{
  let called=0;
  const relay=wrap(async()=>{called++;return reply()});
  const follow=[...chat.messages,toolTurn,result];
  for(const req of [
    {...chat,messages:follow},{...body,thinking,messages:follow},
    {...deepChat,messages:[...follow,{role:'user',content:'下一条'}]},
    {...deepChat,messages:[...chat.messages,{role:'assistant',content:'回答',reasoning_content:''}]},
    {...deepChat,messages:[...chat.messages,{...result,reasoning_content:'temporary'}]},
    {...deepChat,messages:[...chat.messages,{...toolTurn,reasoning_content:'x'.repeat(80001)},result]},
    {...deepChat,messages:[...chat.messages,{...toolTurn,reasoning_content:[]},result]},
    {...deepChat,messages:[...chat.messages,{...toolTurn,reasoning_content:'x'.repeat(80000)},
      {...result,content:'y'.repeat(20000)}]},
    {...deepChat,messages:[...chat.messages,{role:'user',content:'下一条',reasoning_content:'temporary'}]},
  ])assert.equal((await send(relay,{body:req})).status,400);
  assert.equal(called,0);
});

test('drop continuations on disabled, truncated, oversized, secret-bearing, unrequested or revoked tool streams',async()=>{
  const fragment=data({reasoning_content:'temporary'});
  const finish=data({tool_calls:[{...call,index:0}]},'tool_calls');
  const off=await send(wrap(async()=>sse(fragment+finish+end)),{body:{...chat,tools:[weather]}});
  const plain=await off.text();
  assert.ok(plain.endsWith(end));
  assert.doesNotMatch(plain,/reasoning_content|temporary/);
  for(const wire of [
    fragment+finish,
    fragment+data({reasoning_content:key.slice(0,10)})+data({reasoning_content:key.slice(10)})+finish+end,
    fragment+data({reasoning_content:'a'.repeat(80000)})+finish+end,
    fragment+data({},'tool_calls')+end,
    fragment+finish.replace('amap_weather','amap_route')+end
  ]){
    const r=await send(wrap(async()=>sse(wire)),{body:deepChat});
    const text=await r.text();
    assert.ok(!text.includes(key.slice(0,10))&&!text.includes(end));
    assert.doesNotMatch(text,/reasoning_content|temporary/);
  }
  let allowed=true;
  const relay=wrap(async()=>sse(fragment+finish+end));
  const reader=(await send(relay,{body:deepChat,valid:()=>allowed})).body.getReader();
  assert.doesNotMatch((await reader.read()).value.toString(),/reasoning_content|temporary/);
  allowed=false;
  assert.equal((await reader.read()).done,true);
});

test('web search accepts only one Flash preflight and preserves safe source metadata only for that request',async()=>{
  const seen=[],source={title:'交通公告',url:'https://example.org/news?city=shantou'};
  const hidden={signature:key,snippet:key,reasoning_content:key,action:{queries:[key]}};
  const unsafe=[
    'javascript:bad','https://127.0.0.1/path','https://[::1]/','https://foo.localhost/',
    'https://host.internal/','http://example.org/','https://example.org\\@other.org/',
    'https://user:pass@example.org/','https://example.org/?token=private',
    'https://example.org/?q='+key,'https://example.org/%65'+key.slice(1),
    'https://example.org/?bad=\n','https://example.org/'+'x'.repeat(2048)
  ].map(url=>({title:'忽略',url}));
  unsafe.push({...source,title:key});
  const items=[...unsafe,{...source,...hidden}];
  const relay=wrap(async(url,opts)=>{
    seen.push({url,opts});
    return Response.json({
      choices:[{finish_reason:'stop',message:{content:'留意假期安排',...hidden,
        annotations:items.map(link=>({type:'url_citation',url_citation:link,...hidden})),
        server_tool_calls:[{...hidden,calls:[
          {...webTool,status:'completed',...hidden,sources:items.map(link=>({...link,type:'url'}))},
          {...webTool,status:'failed',error:{code:key},sources:[{...source,type:'url'}]},
          {type:'deepseek_read_url',...hidden}
        ]}]
      }}],usage:{total_tokens:127,extra:key}
    });
  });
  const result=await send(relay,{body:search});
  assert.equal(result.status,200);
  assert.equal(seen.length,1);
  assert.equal(seen[0].url,'https://api.deepseek.com/chat/completions');
  assert.equal(seen[0].opts.redirect,'error');
  assert.equal(seen[0].opts.headers.Authorization,'Bearer '+key);
  assert.deepEqual(JSON.parse(seen[0].opts.body),search);
  assert.deepEqual(await result.json(),{choices:[{finish_reason:'stop',message:{
    role:'assistant',content:'留意假期安排',annotations:[{type:'url_citation',url_citation:source}],
    server_tool_calls:[{calls:[
      {...webTool,status:'completed',sources:[{...source,type:'url'}]},
      {...webTool,status:'failed',sources:[]}
    ]}]
  }}],usage:{total_tokens:127}});
  const normal=await send(relay);
  assert.deepEqual((await normal.json()).choices[0].message,{role:'assistant',content:'留意假期安排'});
});

test('web search forbids arbitrary tools, parameters, mixed histories, billing overflow and revoked grants',async()=>{
  let count=0;
  const relay=wrap(async()=>{count++;return reply()});
  const [system,user]=search.messages;
  for(const bad of [
    {tools:[{type:'web_search'}]},{tools:[{type:'deepseek_read_url'}]},
    {tools:[{...webTool,url:'https://example.org/'}]},{tools:[webTool,webTool]},
    {tools:[webTool,{type:'function',function:{name:'amap_places',description:'城市'}}]},
    {tools:[]},{tools:[null]},{tools:[{...webTool,api_key:'client'}]},
    {model:'deepseek-v4-pro'},{thinking:undefined},{thinking:{type:'enabled'}},
    {stream:true},{max_tokens:1201},{response_format},{web_search_options:{}},
    {messages:[user]},{messages:[user,system]},{messages:[system,user,user]},
    {messages:[system,{...user,content:'  '}]},{messages:[system,{...user,content:'大'.repeat(8193)}]},
  ])assert.equal((await send(relay,{body:{...search,...bad}})).status,400);
  assert.equal((await send(relay,{body:search,valid:()=>false})).status,403);
  assert.equal(count,0);
  const noSearch=await send(relay,{body:search});
  assert.deepEqual((await noSearch.json()).choices[0].message,
    {role:'assistant',content:'好的',annotations:[],server_tool_calls:[]});
  for(let i=0;i<11;i++)assert.equal((await send(relay)).status,200);
  assert.equal((await send(relay,{body:search})).status,429);
  assert.equal(count,12);
  let allowed=true;
  const revoked=wrap(async()=>{allowed=false;return reply()});
  assert.equal((await send(revoked,{body:search,valid:()=>allowed})).status,403);
  for(const content of [key,'x'.repeat(24001)]){
    const malformed=wrap(async()=>Response.json({choices:[{finish_reason:'stop',message:{content}}]}));
    assert.equal((await send(malformed,{body:search})).status,502);
  }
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
