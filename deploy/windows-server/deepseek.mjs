// Only a server-owned credential can enter this adapter. Never fetch caller
// URLs or relay upstream headers, errors, or arbitrary tool definitions.
import {isIP} from 'node:net';

const models=['deepseek-flash','deepseek-v4-pro'];
const allowedTools=['amap_weather','amap_places','amap_route'];
const continuationLimit=80000;
const webSearch='deepseek_web_search';
const base='https://api.deepseek.com/';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const failure=status=>Response.json({error:'ai_unavailable'},{status,headers});
const text=(s,max)=>typeof s==='string'&&s.length<=max;
const only=(obj,fields)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(k=>fields.includes(k));

function message(m,continuation){
  if(!only(m,['role','content','tool_calls','tool_call_id','reasoning_content'])||!text(m.content,100000))return false;
  if(Object.hasOwn(m,'reasoning_content')&&(!continuation||m.role!=='assistant'||
     !Object.hasOwn(m,'tool_calls')||!text(m.reasoning_content,continuationLimit)))return false;
  if(m.role==='tool')return text(m.tool_call_id,256)&&m.tool_call_id.length>0&&!Object.hasOwn(m,'tool_calls');
  if(Object.hasOwn(m,'tool_call_id')||!['user','assistant','system'].includes(m.role))return false;
  if(!Object.hasOwn(m,'tool_calls'))return m.content.length>0;
  return m.role==='assistant'&&Array.isArray(m.tool_calls)&&m.tool_calls.length>0&&m.tool_calls.length<=10&&
    m.tool_calls.every(c=>only(c,['type','id','function'])&&c.type==='function'&&text(c.id,256)&&c.id.length>0&&
      only(c.function,['name','arguments'])&&allowedTools.includes(c.function.name)&&text(c.function.arguments,16000));
}

// Mirror Android SmartTools. The handset invokes these tools. Never forward
// caller-defined schemas, URLs, credentials or arbitrary tool types.
function toolSpec(t){
  const {name,description}=t.function;
  const properties={city:{type:'string'}},required=['city'];
  if(name==='amap_places'){
    properties.keyword={type:'string'};required.push('keyword');
  }else if(name==='amap_route'){
    properties.stops={type:'array',items:{type:'string'},minItems:2,maxItems:8};
    properties.mode={type:'string',enum:['driving','transit','walking','bicycling','electrobike']};
    properties.optimize={type:'boolean'};required.push('stops','mode');
  }
  return {type:'function',function:{name,description,parameters:{type:'object',properties,required}}};
}

function prepare(body){
  if(!only(body,['model','messages','thinking','response_format','stream','max_tokens','tools']))return null;
  const {model,messages,stream,max_tokens,thinking,response_format,tools}=body;
  if(!models.includes(model)||typeof stream!=='boolean'||!Number.isInteger(max_tokens)||
     max_tokens<1||max_tokens>(stream?8192:24576))return null;
  if(thinking!==undefined&&(!only(thinking,['type'])||!['disabled','enabled'].includes(thinking.type)))return null;
  const mode=thinking?.type??'disabled';
  if(!Array.isArray(messages)||!messages.length||messages.length>64)return null;
  // AMap follow-ups can carry a transient tool continuation only for this
  // user turn. The last streaming request may omit tools to force an answer.
  const turn=messages.findLastIndex(m=>m?.role==='user');
  if(turn<0||!messages.every((m,i)=>message(m,stream&&mode==='enabled'&&i>turn))||
     messages.reduce((sum,m)=>sum+m.content.length+(m.reasoning_content?.length||0),0)>100000)return null;
  const data={model,messages,stream,max_tokens,thinking:{type:mode}};
  if(response_format!==undefined){
    if(stream||!only(response_format,['type'])||response_format.type!=='json_object')return null;
    data.response_format={type:'json_object'};
  }
  if(tools!==undefined&&!stream){
    // Search precedes the separate chat or JSON planner call. Authorize one
    // exact Flash request, never arbitrary URLs, tool histories or schemas.
    if(model!=='deepseek-flash'||thinking?.type!=='disabled'||max_tokens!==1200||response_format!==undefined||
       !Array.isArray(tools)||tools.length!==1||!only(tools[0],['type'])||tools[0].type!==webSearch||
       messages.length!==2||messages[0].role!=='system'||messages[1].role!=='user'||
       !messages.every(m=>only(m,['role','content'])&&m.content.trim()&&m.content.length<=8192))return null;
    data.tools=[{type:webSearch}];
  }else if(tools!==undefined){
    if(!Array.isArray(tools)||tools.length<1||tools.length>3||!tools.every(t=>
      only(t,['type','function'])&&t.type==='function'&&only(t.function,['name','description','parameters'])&&
      allowedTools.includes(t.function.name)&&text(t.function.description,500)))return null;
    data.tools=tools.map(toolSpec);
  }
  const encoded=JSON.stringify(data);
  return encoded.length<=640000?encoded:null;
}

function check(ok){if(!ok)throw Error('invalid_ai_reply')}
function reason(value){
  return ['stop','length','content_filter','tool_calls'].includes(value)?value:'incomplete';
}
// These are display-only sources. Drop credentials, controls, local hosts,
// snippets, model reasoning, signatures and search actions. Never visit links.
function sourceLink(item,key){
  const raw=item?.url;
  if(!text(raw,2048)||!/^https:\/\//i.test(raw)||/[\s\\\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(raw))return;
  try{
    const url=new URL(raw),host=url.hostname.replace(/\.$/,'');
    if(url.protocol!=='https:'||url.username||url.password||!host.includes('.')||isIP(host)||
       /\.(localhost|local|internal|lan|home)$/i.test(host)||url.href.length>2048||
       raw.includes(key)||url.href.includes(key)||decodeURIComponent(raw).includes(key))return;
    for(const name of url.searchParams.keys()){
      if(/^(?:api[_-]?key|key|access[_-]?token|auth(?:orization)?|token|password|secret|signature)$/i.test(name))return;
    }
    if(typeof item.title==='string'&&item.title.includes(key))return;
    const title=typeof item.title==='string'?
      item.title.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/gu,' ').trim().slice(0,240):'';
    return {title:title||host,url:url.href};
  }catch{return}
}
function searchMetadata(message,key){
  const annotations=[],server_tool_calls=[];
  if(Array.isArray(message.annotations))for(const annotation of message.annotations){
    if(annotation?.type!=='url_citation')continue;
    const url_citation=sourceLink(annotation.url_citation,key);
    if(url_citation)annotations.push({type:'url_citation',url_citation});
    if(annotations.length>=12)break;
  }
  let remaining=12;
  if(Array.isArray(message.server_tool_calls))for(const step of message.server_tool_calls.slice(0,8)){
    if(!Array.isArray(step?.calls))continue;
    const calls=[];
    for(const call of step.calls.slice(0,8)){
      if(call?.type!==webSearch)continue;
      const status=call.status==='completed'?'completed':'failed',sources=[];
      if(status==='completed'&&Array.isArray(call.sources))for(const item of call.sources){
        if(!remaining)break;
        if(item?.type!=='url')continue;
        const link=sourceLink(item,key);
        if(link){sources.push({type:'url',...link});remaining--}
      }
      calls.push({type:webSearch,status,sources});
    }
    if(calls.length)server_tool_calls.push({calls});
  }
  return {annotations,server_tool_calls};
}
function cleanReply(reply,probe,key,search){
  check(reply&&!reply.error);
  if(probe){
    check(Array.isArray(reply.data));
    return {data:reply.data.filter(m=>text(m?.id,128)&&!m.id.includes(key)).map(({id})=>({id}))};
  }
  const choice=reply.choices?.[0],content=choice?.message?.content,count=reply.usage?.total_tokens;
  check(text(content,search?24000:300000)&&!content.includes(key));
  const result={role:'assistant',content};
  if(search)Object.assign(result,searchMetadata(choice.message,key));
  return {
    choices:[{message:result,finish_reason:reason(choice.finish_reason)}],
    usage:{total_tokens:Number.isSafeInteger(count)&&count>=0?count:0}
  };
}

async function* chunks(reader,max,authorized){
  const decoder=new TextDecoder('utf-8',{fatal:true});
  for(;;){
    const {value,done}=await reader.read();
    check(authorized());
    if(done)break;
    max-=value.byteLength;
    check(max>=0);
    yield decoder.decode(value,{stream:true});
  }
  yield decoder.decode();
}

// Re-encode only fields consumed by DeepSeekTransport. Withhold a possible
// key prefix across separate JSON events until the next fragment disambiguates it.
async function* events(reader,key,authorized,toolNames,recordTokens){
  let measured=false;
  let pending='',continuation='',toolFinish;
  const calls=new Map();
  const frame=choice=>Buffer.from('data: '+JSON.stringify({choices:[choice]})+'\n\n');
  const tails=new Map();
  function fragment(channel,part,max){
    check(text(part,max));
    const s=(tails.get(channel)||'')+part;
    check(!s.includes(key));
    let safe=s.length;
    for(let i=Math.max(0,s.length-key.length+1);i<s.length;i++){
      if(s[i]===key[0]&&key.startsWith(s.slice(i))){safe=i;break}
    }
    tails.set(channel,s.slice(safe));
    return s.slice(0,safe);
  }
  function toolCall(c){
    const index=c.index;
    check(Number.isInteger(index)&&index>=0&&index<10);
    const out={index,type:'function'};
    if(c.id!=null){
      check(text(c.id,256)&&!c.id.includes(key));
      out.id=c.id;
    }
    if(c.function){
      const {name,arguments:args}=c.function;
      out.function={};
      if(name!=null){
        check(allowedTools.includes(name));
        out.function.name=name;
      }
      if(args!=null)out.function.arguments=fragment('args'+index,args,16000);
    }
    if(toolNames){
      const call=calls.get(index)||{};
      if(out.id)call.id=out.id;
      if(out.function?.name)call.name=out.function.name;
      calls.set(index,call);
    }
    return out;
  }
  for await(const part of chunks(reader,6000000,authorized)){
    pending+=part;
    let end;
    while((end=pending.indexOf('\n'))>=0){
      check(end<=300000);
      const line=pending.slice(0,end);pending=pending.slice(end+1);
      if(!line.startsWith('data:'))continue;
      const payload=line.slice(5).trim();
      if(payload==='[DONE]'){
        // Hold the continuation until a complete, authorized AMap tool call.
        // Ordinary answers, truncated streams and revoked grants discard it.
        if(toolFinish){
          check(authorized()&&calls.size>0);
          for(let i=0;i<calls.size;i++){
            const call=calls.get(i);
            check(call?.id&&toolNames.has(call.name));
          }
          check(!continuation.includes(key));
          if(continuation)toolFinish.delta.reasoning_content=continuation;
          yield frame(toolFinish);
        }
        yield Buffer.from('data: [DONE]\n\n');return;
      }
      const event=JSON.parse(payload);
      check(!event.error&&Array.isArray(event.choices));
      if(!measured&&Number.isSafeInteger(event.usage?.total_tokens)&&event.usage.total_tokens>0){
        measured=true;
        await recordTokens?.(event.usage.total_tokens);
        check(authorized());
      }
      if(!event.choices.length)continue;
      check(!toolFinish);
      const choice=event.choices[0],src=choice.delta,delta={};
      if(toolNames&&src?.reasoning_content!=null){
        check(text(src.reasoning_content,continuationLimit-continuation.length));
        continuation+=src.reasoning_content;
      }
      if(src?.content!=null)delta.content=fragment('content',src.content,64000);
      if(src?.tool_calls!=null){
        check(Array.isArray(src.tool_calls)&&src.tool_calls.length<=10);
        delta.tool_calls=src.tool_calls.map(toolCall);
      }
      const finish_reason=choice.finish_reason==null?null:reason(choice.finish_reason);
      if(finish_reason&&tails.get('content')){
        delta.content=(delta.content||'')+tails.get('content');
        tails.delete('content');
      }
      if(toolNames&&finish_reason==='tool_calls')toolFinish={delta,finish_reason};
      else yield frame({delta,finish_reason});
    }
    check(pending.length<=300000);
  }
  // A transport error or truncation must never yield a fabricated [DONE].
}

export function createRelay({fetchImpl=globalThis.fetch,timeoutMs=240000}={}){
  const recent=new Map(),running=new Map();
  let total=0;
  return async function relay({account,key,body,signal,valid,charge,recordTokens}){
    const authorized=()=>!signal?.aborted&&valid()===true;
    if(!account||!authorized())return failure(403);
    if(typeof key!=='string'||!/^[A-Za-z0-9_~.+/=-]{12,512}$/.test(key))return failure(503);
    const probe=body===null,encoded=probe?undefined:prepare(body);
    if(!probe&&!encoded)return failure(400);
    const now=performance.now();
    for(const [id,times] of recent){
      while(times.length&&times[0]<=now-60000)times.shift();
      if(!times.length)recent.delete(id);
    }
    const times=recent.get(account)||[],active=running.get(account)||0;
    if(total>=6||active>=2||times.length>=12)return failure(429);
    times.push(now);recent.set(account,times);
    running.set(account,active+1);total++;

    const upstream=new AbortController();
    let timer,reader,closeStream,finished=false,streaming=false,timedOut=false;
    function release(){
      if(finished)return;
      finished=true;
      clearTimeout(timer);
      signal?.removeEventListener('abort',release);
      const left=running.get(account)-1;
      if(left)running.set(account,left);else running.delete(account);
      total--;
      upstream.abort();
      reader?.cancel().catch(()=>{});
      closeStream?.();
    }
    signal?.addEventListener('abort',release,{once:true});
    timer=setTimeout(()=>{timedOut=true;release()},probe?Math.min(18000,timeoutMs):timeoutMs);
    const live=()=>!finished&&authorized();
    const stopped=()=>failure(timedOut?504:!authorized()?403:502);
    try{
      // Connection probes have no model usage. Count search, planning and
      // each chat continuation once, only after validating the entire request.
      if(!probe&&charge&&!await charge('deepseek'))return Response.json({error:'quota_exceeded'},{status:429,headers});
      if(!live())return stopped();
      const sse=body?.stream===true;
      const res=await fetchImpl(base+(probe?'models':'chat/completions'),{
        method:probe?'GET':'POST',redirect:'error',signal:upstream.signal,credentials:'omit',
        headers:{Authorization:'Bearer '+key,Accept:sse?'text/event-stream':'application/json',
          ...(!probe&&{'Content-Type':'application/json'})},body:encoded
      });
      reader=res.body?.getReader();
      if(finished)reader?.cancel().catch(()=>{});
      if(!live())return stopped();
      if(res.status!==200)return failure([400,402,408,413,422,429,503,504].includes(res.status)?res.status:502);
      if(!sse){
        let raw='';
        for await(const part of chunks(reader,probe?262144:1048576,live))raw+=part;
        if(!live())return stopped();
        const cleaned=cleanReply(JSON.parse(raw),probe,key,!!body?.tools);
        if(cleaned.usage?.total_tokens)await recordTokens?.(cleaned.usage.total_tokens);
        if(!live())return stopped();
        return Response.json(cleaned,{headers});
      }
      check(reader&&/^text\/event-stream(?:;|$)/i.test(res.headers.get('content-type')||''));
      const toolNames=body.thinking?.type==='enabled'&&body.tools&&new Set(body.tools.map(t=>t.function.name));
      const frames=events(reader,key,live,toolNames,recordTokens);
      const stream=new ReadableStream({
        start(out){closeStream=()=>out.close()},
        async pull(out){
          try{
            if(!live())return release();
            const {value,done}=await frames.next();
            if(done||!live())return release();
            out.enqueue(value);
          }catch{release()}
        },
        cancel(){closeStream=null;release()}
      },{highWaterMark:0});
      streaming=true;
      return new Response(stream,{headers:{...headers,'Content-Type':'text/event-stream; charset=utf-8'}});
    }catch{return stopped()}
    finally{if(!streaming)release()}
  };
}
