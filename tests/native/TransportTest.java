package cn.niko.tripbook;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.cert.Certificate;
import java.util.concurrent.*;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;
import org.json.JSONArray;
import org.json.JSONObject;

/** Offline JVM harness. Run in an isolated test process: all HTTP(S) URLs use in-memory stubs. */
public final class TransportTest {
    static final String KEY="placeholder-not-a-real-token";
    static final String SYS="请按 JSON 示例返回：{\"city\":\"汕头\"}";
    static final String USER="约束：深圳北 → 汕头\n“假日” / 海岛 🏝️";
    static final String REPLY="{\"route\":\"老街、汕头站 🏝️\",\"verify\":[\"班次\"]}";
    static String model="deepseek-flash";
    static String response="";
    static int code=200,calls,assertions;
    static IOException failure;
    static volatile Stub stub;
    static Stub previous;
    static String firstReply;
    static boolean block;
    static final CountDownLatch waiting=new CountDownLatch(1),disconnected=new CountDownLatch(1);
    static final class Stub extends HttpsURLConnection {
        final ByteArrayOutputStream sent=new ByteArrayOutputStream();
        volatile boolean ended;
        Stub(URL url){super(url);}
        int fixedLength(){return fixedContentLength;}
        public void connect(){}
        public void disconnect(){ended=true;if(block)disconnected.countDown();}
        public boolean usingProxy(){return false;}
        public Certificate[] getLocalCertificates(){return null;}
        public Certificate[] getServerCertificates(){return null;}
        public String getCipherSuite(){return "test";}
        public OutputStream getOutputStream(){return sent;}
        public int getResponseCode() throws IOException{if(failure!=null)throw failure;return code;}
        public InputStream getErrorStream(){return new ByteArrayInputStream(response.getBytes(StandardCharsets.UTF_8));}
        public InputStream getInputStream()throws IOException{
            if(code!=200)throw new AssertionError("Error body should not be read or shown");
            if(block){
                waiting.countDown();
                try{if(!disconnected.await(5,TimeUnit.SECONDS))throw new AssertionError("No cancel");}
                catch(InterruptedException e){throw new IOException(e);}
            }
            // Split UTF-8 bytes across arbitrary read boundaries.
            String wire=firstReply==null?response:firstReply;
            firstReply=null;
            return new ByteArrayInputStream(wire.getBytes(StandardCharsets.UTF_8)){
                public synchronized int read(byte[] b,int off,int len){
                    return super.read(b,off,Math.min(37,len));
                }
            };
        }
    }
    static void check(boolean ok,String label){
        assertions++;
        if(!ok)throw new AssertionError(label);
    }
    static String reply(String reason,Object content,int tokens)throws Exception{
        JSONObject msg=new JSONObject().put("reasoning_content","PRIVATE_REASONING").put("content",content);
        JSONObject choice=new JSONObject().put("message",msg).put("finish_reason",reason);
        return new JSONObject().put("choices",new JSONArray().put(choice))
                .put("usage",new JSONObject().put("total_tokens",tokens)).toString();
    }
    static DeepSeekTransport.Result run(boolean test,String body){
        response=body;
        int n=calls;
        DeepSeekTransport.Result result=new DeepSeekTransport().run(KEY,model,SYS,USER,24576,test);
        check(calls==n+1,"exactly one request");
        check(stub.ended,"connection closed");
        check(!result.message.contains(KEY)&&!result.content.contains(KEY),"credential disclosure");
        check(!result.content.contains("PRIVATE_REASONING"),"reasoning disclosure");
        return result;
    }
    static void fail(DeepSeekTransport.Result result,String fragment){
        check(!result.ok&&result.message.contains(fragment)&&result.content.isEmpty(),
              "expected failure: "+fragment+", received "+result.message);
    }
    static void config(boolean test){
        check(stub.getURL().toString().equals("https://api.deepseek.com/"+(test?"models":"chat/completions")),"fixed endpoint");
        check(!stub.getInstanceFollowRedirects()&&!stub.getUseCaches(),"no redirects or caches");
        check(("Bearer "+KEY).equals(stub.getRequestProperty("Authorization")),"authorization");
        check((test?"GET":"POST").equals(stub.getRequestMethod()),"method");
        check(stub.getConnectTimeout()==15000&&stub.getReadTimeout()==(test?20000:480000),"timeouts");
        check(stub.getDoOutput()!=test,"body switch");
        check(stub.sent.size()==(test?0:stub.fixedLength()),"fixed UTF-8 length");
    }
    static String searchReply(String status,String summary)throws Exception{
        JSONObject ref=new JSONObject().put("url","https://visit.example.org/notice#abc")
            .put("title","假期通知").put("snippet","NOT_FOR_DISPLAY");
        JSONArray sources=new JSONArray().put(ref).put(new JSONObject().put("url","https://visit.example.org/notice"))
            .put(new JSONObject().put("url","http://bad.example.org/"))
            .put(new JSONObject().put("url","https://visit.example.org/"+KEY))
            .put(new JSONObject().put("url","https://city.example.org/guide").put("title","城市指南"));
        JSONObject query=new JSONObject(reply("stop",summary,17));
        JSONObject msg=query.getJSONArray("choices").getJSONObject(0).getJSONObject("message");
        JSONObject call=new JSONObject().put("type","deepseek_web_search").put("status",status).put("sources",sources);
        msg.put("server_tool_calls",new JSONArray().put(new JSONObject().put("calls",new JSONArray().put(call))));
        msg.put("annotations",new JSONArray().put(new JSONObject().put("type","url_citation").put("url_citation",ref)));
        return query.toString();
    }
    static void webSearch(String origin,String bearer,String sse)throws Exception{
        String task=new JSONObject().put("destination","汕头").put("origin","深圳").put("start","2027-01-01")
            .put("dayCount",2).put("fixed","PRIVATE_TRIP").put("budget",3000).toString();
        String result=searchReply("completed","仅作参考的假期通知");
        String pro="deepseek-v4-pro";
        for(boolean shared:new boolean[]{false,true})for(boolean deep:new boolean[]{false,true}){
            String key=shared?null:KEY;
            DeepSeekTransport t=new DeepSeekTransport(deep);
            if(shared)check(t.viaService(origin,bearer),"shared setup");
            int before=calls;
            firstReply=shared?result.replace(KEY,bearer):result;response=reply("stop",REPLY,300);
            DeepSeekTransport.Result r=t.plan(key,pro,SYS,task,10000,false,true);
            check(r.ok&&r.tokens==317&&r.content.equals(REPLY)&&calls==before+2,"lookup plus original planner");
            for(Stub connection:new Stub[]{previous,stub}){
                check(connection.ended,"closed both requests");
                check(connection.getURL().toString().equals(shared?origin+"/v1/ai/chat":"https://api.deepseek.com/chat/completions"),"same billing endpoint");
                check(connection.getRequestProperty("Authorization").equals("Bearer "+(shared?bearer:key)),"same authorization");
                String sent=connection.sent.toString("UTF-8");
                check(!sent.contains(KEY)&&!sent.contains(bearer)&&!sent.contains("PRIVATE_REASONING")&&!sent.contains("NOT_FOR_DISPLAY"),"no secret or raw response");
            }
            JSONObject search=new JSONObject(previous.sent.toString("UTF-8"));
            check(search.getString("model").equals("deepseek-flash")&&!search.has("response_format")&&!search.getBoolean("stream")
                &&search.getString("thinking").contains("disabled")&&search.getInt("max_tokens")==1200,"text-only Flash lookup");
            check(search.getJSONArray("tools").length()==1&&search.getJSONArray("tools").getJSONObject(0).getString("type").equals("deepseek_web_search"),"official tool");
            JSONObject query=new JSONObject(search.getJSONArray("messages").getJSONObject(1).getString("content"));
            check(query.length()==4&&query.getString("destination").equals("汕头")&&query.getString("date").equals("2027-01-01")
                &&query.getString("origin").equals("深圳")&&query.getInt("dayCount")==2,"lookup field allow-list");
            JSONObject original=new JSONObject(stub.sent.toString("UTF-8"));
            JSONArray msg=original.getJSONArray("messages");
            check(original.getJSONObject("thinking").getString("type").equals(deep?"enabled":"disabled"),"final planner uses selected thinking mode");
            check(original.getString("model").equals(pro)&&!original.has("tools")&&original.has("response_format")&&original.getInt("max_tokens")==10000,"planner format preserved");
            check(msg.getJSONObject(2).getString("content").equals(task)&&msg.getJSONObject(1).getString("role").equals("user")
                &&msg.getJSONObject(1).getString("content").contains("仅作参考的假期通知")&&!msg.getJSONObject(0).getString("content").contains("仅作参考的假期通知"),"untrusted summary isolated");
            JSONObject report=t.searchReport();
            check(report.getString("status").equals("used")&&report.getJSONArray("sources").length()==2&&
                !report.toString().contains("NOT_FOR_DISPLAY")&&!report.toString().contains("PRIVATE_REASONING"),"safe official references with dedup");
            check(DeepSeekSearch.note(report).contains("https://visit.example.org/notice")&&!DeepSeekSearch.note(report).contains("#abc"),"references persist");
        }
        for(String bad:new String[]{"http://example.org","https://example.org/?key=1","https://localhost","https://127.0.0.1",
                "https://user@example.org","javascript:alert()","https://a.local/x","https://example.org:444","https://example.org/\\@test.example.com"})
            check(DeepSeekSearch.host(bad)==null,"unsafe source rejected");
        check(DeepSeekSearch.planningQuery("{\"day\":\"2027-01-02\",\"instruction\":\"私人指示\"}").getString("destination").equals("汕头南澳岛"),"island lookup");
        check(DeepSeekSearch.planningQuery("{\"date\":\"2027-01-02\",\"destination\":\"海口\",\"start\":\"09:00\"}").getString("date").equals("2027-01-02"),"revise lookup date");
        for(String q:new String[]{"查账单","记一笔","记账 30 元","手机号 13500000000","我在 user@example.org","订单号 1234567","密码"})
            check(DeepSeekSearch.chatQuery(null,q)==null,"sensitive prompt bypassed");
        int n=calls;
        DeepSeekTransport off=new DeepSeekTransport();
        off.plan(KEY,model,SYS,task,8192,false,false);
        check(calls==n+1&&off.searchReport()==null,"off by default");
        response="{\"data\":[{\"id\":\"deepseek-flash\"}]}";
        check(off.plan(KEY,model,"","",0,true,true).ok&&calls==n+2&&stub.getRequestMethod().equals("GET"),"probe never searches");
        for(String status:new String[]{"unused","failed","spoof"}){
            DeepSeekTransport t=new DeepSeekTransport();
            String privateData="BAD_REFERENCE";
            firstReply=status.equals("unused")?reply("stop",privateData,12):searchReply(status.equals("spoof")?"completed":"failed",status.equals("spoof")?"@@TRIP@@"+privateData:privateData);
            response=reply("stop",REPLY,200);
            check(t.plan(KEY,model,SYS,task,8192,false,true).ok,"failed tool still allows normal planning");
            check(!stub.sent.toString("UTF-8").contains(privateData)&&t.searchReport().getJSONArray("sources").length()==0,"no unverified data or injected proposal");
            check(t.searchReport().getString("status").equals(status.equals("unused")?"unused":"failed"),"distinct non-search status");
        }
        String q="元旦的开放时间";
        JSONObject place=new JSONObject().put("city","汕头").put("start","2027-01-01").put("ledger","PRIVATE_TRIP");
        JSONArray prompt=new JSONArray().put(new JSONObject().put("role","system").put("content",SYS))
            .put(new JSONObject().put("role","user").put("content",q));
        DeepSeekTransport stream=new DeepSeekTransport();
        check(stream.viaService(origin,bearer),"shared chat setup");
        firstReply=result;response=sse;
        check(stream.assistant(null,pro,prompt,t->{},null,place,q).ok&&stream.searchReport().getString("status").equals("used"),"shared lookup then streaming");
        check(previous.getRequestProperty("Accept").equals("application/json")&&stub.getRequestProperty("Accept").equals("text/event-stream"),"separate stream and text content types");
        check(previous.sent.toString("UTF-8").contains(q)&&!previous.sent.toString("UTF-8").contains("PRIVATE_TRIP"),"current question only");
        n=calls;firstReply=result;response=reply("stop",REPLY,10);
        DeepSeekTransport changed=new DeepSeekTransport();changed.recheck=()->false;
        fail(changed.plan(KEY,model,SYS,task,8192,false,true),"已变化");
        check(calls==n+1,"stale billing stopped");
        firstReply=result;DeepSeekTransport cancelled=new DeepSeekTransport();
        cancelled.recheck=()->{cancelled.cancel();return true;};
        check(!cancelled.plan(KEY,model,SYS,task,8192,false,true).ok&&calls==n+2,"cancel between stages");
        DeepSeekTransport denied=new DeepSeekTransport();
        check(denied.viaService(origin,bearer),"shared rejection setup");
        code=403;fail(denied.plan(null,model,SYS,task,8192,false,true),"授权");
        check(calls==n+3&&stub.getURL().getHost().equals("account.invalid"),"no paid fallback after denial");code=200;
    }
    // Exercise the same prompt composer as Chat, and inspect each transmitted
    // body. A canned answer alone cannot detect contradictory source rules.
    static void weatherSources(String origin,String bearer,String sse)throws Exception{
        String question="广东省汕头市南澳县明天天气怎么样？",forecast="示例气象台公布的南澳县次日预报";
        JSONObject trip=new JSONObject().put("city","深圳").put("start","2031-05-01");
        java.util.List<String[]> history=java.util.Arrays.asList(new String[]{"user","OLD_QUESTION"},
            new String[]{"assistant","以前没有启用联网搜索"},new String[]{"note","OLD_LOCAL_NOTE"});
        DeepSeekTransport.Tools amap=new DeepSeekTransport.Tools(){
            public JSONArray schemas()throws org.json.JSONException{
                return new JSONArray().put(new JSONObject().put("type","function")
                    .put("function",new JSONObject().put("name","amap_weather")));
            }
            public String invoke(String name,JSONObject args){throw new AssertionError("unexpected AMap action");}
        };
        for(boolean shared:new boolean[]{false,true})for(boolean deep:new boolean[]{false,true})
        for(boolean web:new boolean[]{false,true})for(boolean maps:new boolean[]{false,true}){
            DeepSeekTransport t=new DeepSeekTransport(deep);
            if(shared)check(t.viaService(origin,bearer),"weather relay authorized");
            int before=calls;
            if(web)firstReply=searchReply("completed",forecast);
            response=sse;
            JSONObject context=shared?trip:null;
            JSONArray messages=ChatPrompt.compose(context,question,history,web,maps,90);
            String useModel=deep?"deepseek-v4-pro":model;
            check(t.assistant(shared?null:KEY,useModel,messages,x->{},maps?amap:null,context,web?question:null).ok,"weather reply");
            check(calls==before+(web?2:1),"no extra weather requests");
            JSONObject answer=new JSONObject(stub.sent.toString("UTF-8"));
            JSONArray turns=answer.getJSONArray("messages");
            String system=turns.getJSONObject(0).getString("content");
            check(answer.getBoolean("stream")&&useModel.equals(answer.getString("model")),"normal stream preserved");
            check(!system.contains("仅在本轮已启用高德")&&!system.contains("不得声称已查询")&&
                !system.contains("只用真实工具结果")&&system.contains("至少预留 90 分钟"),"independent sources with return buffer");
            check(system.contains(maps?"高德联查已开启":"高德联查已关闭")&&answer.has("tools")==maps,"AMap independent");
            if(maps)check(answer.getJSONArray("tools").toString().contains("amap_weather"),"weather tool supplied");
            check(system.contains(web?"本轮联网搜索已开启":"本轮联网搜索已关闭"),"actual web mode");
            check(!turns.toString().contains("OLD_LOCAL_NOTE")&&turns.getJSONObject(turns.length()-1).getString("content").equals(question),
                "current question preserved, private notes excluded");
            if(!web){
                check(t.searchReport()==null&&!turns.toString().contains("web_reference"),"no web evidence when off");
                continue;
            }
            JSONObject lookup=new JSONObject(previous.sent.toString("UTF-8"));
            JSONArray search=lookup.getJSONArray("messages");
            String policy=search.getJSONObject(0).getString("content");
            check(policy.matches("(?s).*手机时间 [0-9-]{10} [0-9:]{5} [+-][0-9]{4}.*")&&policy.contains("主动调用联网搜索")
                &&policy.contains("本次问题指定的地点和日期")&&policy.contains("实况或预报日期"),"weather search freshness and date priority");
            check(search.length()==2&&!search.toString().contains("OLD_QUESTION")&&lookup.getJSONArray("tools").toString().contains("deepseek_web_search"),
                "only one independent, private Flash lookup");
            JSONObject query=new JSONObject(search.getJSONObject(1).getString("content"));
            check(query.length()==(shared?3:1)&&query.getString("question").equals(question),"no extra user fields in weather query");
            check(system.contains("本轮已有网页来源")&&system.contains("无需高德")&&!system.contains(forecast)
                &&new JSONObject(turns.getJSONObject(1).getString("content")).getString("web_reference").equals(forecast)
                &&DeepSeekSearch.note(t.searchReport()).contains("参考来源"),"use the isolated web evidence in both modes");
        }
        for(String status:new String[]{"failed","unused"}){
            DeepSeekTransport t=new DeepSeekTransport();
            firstReply=status.equals("failed")?searchReply("failed","STALE_WEATHER"):reply("stop","STALE_WEATHER",10);
            response=sse;
            JSONArray messages=ChatPrompt.compose(trip,question,history,true,false,0);
            check(t.assistant(KEY,model,messages,x->{},null,trip,question).ok,"missing evidence");
            JSONObject answer=new JSONObject(stub.sent.toString("UTF-8"));
            String system=answer.getJSONArray("messages").getJSONObject(0).getString("content");
            check(system.contains("本轮联网搜索已开启")&&system.contains(status.equals("failed")?"未取得可核对":"未触发网页搜索")
                &&system.contains("不编造")&&!answer.toString().contains("STALE_WEATHER"),"unused and failed are distinct from disabled");
        }
    }
    static String privateDelta(String fragment)throws Exception{
        JSONObject delta=new JSONObject().put("reasoning_content",fragment).put("content","");
        return "data: "+new JSONObject().put("choices",new JSONArray().put(new JSONObject().put("delta",delta)))+"\n\n";
    }
    static void thinking(String origin,String bearer,String toolCall,String answer,DeepSeekTransport.Tools tools)throws Exception{
        String pro="deepseek-v4-pro",q="汕头天气";
        JSONArray prompt=new JSONArray().put(new JSONObject().put("role","system").put("content",SYS))
            .put(new JSONObject().put("role","user").put("content","先去哪"))
            .put(new JSONObject().put("role","assistant").put("content","先看海"))
            .put(new JSONObject().put("role","user").put("content",q));
        String original=prompt.toString(),fragments=privateDelta("HIDDEN")+privateDelta("_TOOL");
        for(boolean shared:new boolean[]{false,true})for(boolean online:new boolean[]{false,true}){
            String key=shared?null:KEY;
            DeepSeekTransport t=new DeepSeekTransport(true);
            if(shared)check(t.viaService(origin,bearer),"thinking planner relay");
            String task=new JSONObject().put("destination","南澳岛").put("start","2027-01-01").toString();
            int n=calls;
            if(online)firstReply=searchReply("completed","交通参考");
            response=reply("stop",REPLY,125);
            DeepSeekTransport.Result plan=t.plan(key,model,SYS,task,8192,false,online);
            check(plan.ok&&plan.content.equals(REPLY)&&calls==n+(online?2:1),"thinking planner only returns final answer");
            JSONObject planning=new JSONObject(stub.sent.toString("UTF-8"));
            check(planning.getJSONObject("thinking").getString("type").equals("enabled")&&planning.has("response_format"),"thinking JSON format");
            StringBuilder shown=new StringBuilder();
            DeepSeekTransport chat=new DeepSeekTransport(true);
            if(shared)check(chat.viaService(origin,bearer),"thinking tools relay");
            if(online)firstReply=searchReply("completed","仅作参考的天气资料");
            response=fragments+toolCall;
            n=calls;
            DeepSeekTransport.Result result=chat.assistant(key,pro,prompt,shown::append,tools,null,online?q:null);
            check(result.ok&&result.content.equals("南澳🏝️")&&shown.toString().equals(result.content)&&calls==n+(online?3:2),"only final answer shown");
            check(prompt.toString().equals(original),"caller input retains its original public dialogue");
            JSONObject first=new JSONObject(previous.sent.toString("UTF-8")),follow=new JSONObject(stub.sent.toString("UTF-8"));
            for(JSONObject body:new JSONObject[]{first,follow}){
                check(body.getString("model").equals(pro)&&body.getJSONObject("thinking").getString("type").equals("enabled")&&body.has("tools"),"all AMap rounds preserve enabled model");
                check(body.toString().contains("仅作参考的天气资料")==online,"web context only when requested");
            }
            JSONArray turns=first.getJSONArray("messages");
            check(turns.length()==(online?5:4)&&turns.getJSONObject(turns.length()-1).getString("content").equals(q),"current question retained");
            JSONObject history=turns.getJSONObject(turns.length()-2);
            check("user".equals(history.getString("role"))&&history.getString("content").contains("prior_dialogue")&&history.getString("content").contains("先去哪")&&history.getString("content").contains("先看海"),"old pairs become user context");
            JSONObject step=follow.getJSONArray("messages").getJSONObject(turns.length());
            check(step.has("tool_calls")&&"HIDDEN_TOOL".equals(step.getString("reasoning_content")),"same-turn continuation only");
            check(!first.toString().contains("reasoning_content")&&!String.valueOf(chat.searchReport()).contains("HIDDEN"),"no reasoning in history or sources");

            DeepSeekTransport plain=new DeepSeekTransport(true);
            if(shared)check(plain.viaService(origin,bearer),"thinking simple relay");
            response=fragments+answer;shown.setLength(0);
            check(plain.assistant(key,pro,prompt,shown::append,null,null,null).ok&&shown.toString().equals("南澳🏝️"),"no function continuation without tool");
            JSONObject simple=new JSONObject(stub.sent.toString("UTF-8"));
            check(simple.getJSONObject("thinking").getString("type").equals("enabled")&&simple.getJSONArray("messages").toString().equals(original),"non-tool history unchanged");
        }
        for(String unsafe:new String[]{KEY,"a".repeat(80001)}){
            int n=calls;response=privateDelta(unsafe)+toolCall;
            DeepSeekTransport.Result failed=new DeepSeekTransport(true).assistant(KEY,model,prompt,x->{},tools,null,null);
            check(!failed.ok&&calls==n+1&&failed.content.isEmpty()&&!failed.message.contains(unsafe),"reject unsafe tool continuation");
        }
        response=toolCall;
        check(new DeepSeekTransport(true).assistant(KEY,model,prompt,x->{},tools,null,null).ok,"empty tool continuation supported");
        JSONArray messages=new JSONObject(stub.sent.toString("UTF-8")).getJSONArray("messages");
        check(messages.getJSONObject(messages.length()-2).getString("reasoning_content").isEmpty(),"empty continuation in tool turn");
        int n=calls;code=400;
        DeepSeekTransport stale=new DeepSeekTransport(true);
        check(stale.viaService(origin,bearer),"old service setup");
        fail(stale.plan(null,model,SYS,USER,8192,false,false),"Windows");
        check(calls==n+1,"unsupported thinking mode must not silently downgrade or switch payer");
        code=200;
    }
    public static void main(String[] args)throws Exception{
        URL.setURLStreamHandlerFactory(protocol->{
            if(!protocol.equals("http")&&!protocol.equals("https"))return null;
            return new URLStreamHandler(){
                protected URLConnection openConnection(URL u){
                    if(!"https".equals(u.getProtocol())||!"api.deepseek.com".equals(u.getHost())&&!"account.invalid".equals(u.getHost()))
                        throw new AssertionError("unknown host");
                    previous=stub;calls++;
                    return stub=new Stub(u);
                }
            };
        });
        String chunk="data: {\"choices\":[{\"delta\":{\"content\":\"南澳🏝️\"}}]}\n\n";
        String end="data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n";
        response=": keepalive\n\n"+chunk+chunk+end;
        JSONArray history=new JSONArray("[{\"role\":\"user\",\"content\":\"行程\"}]");
        StringBuilder updates=new StringBuilder();
        DeepSeekTransport.Result stream=new DeepSeekTransport().chat(KEY,model,history,updates::append);
        check(stream.ok&&stream.content.equals("南澳🏝️南澳🏝️")&&updates.length()>0,"SSE UTF-8 and deltas");
        JSONObject post=new JSONObject(stub.sent.toString("UTF-8"));
        check(post.getBoolean("stream")&&!post.has("response_format")&&post.getJSONArray("messages").toString().equals(history.toString()),"stream body");
        for(String invalid:new String[]{chunk,chunk+end.replace("stop","length"),chunk+"data: [DONE]\n",chunk.replace("南澳🏝️",KEY)+end}){
            response=invalid;check(!new DeepSeekTransport().chat(KEY,model,history,x->{}).ok,"reject incomplete or unsafe response");
        }
        JSONObject one=new JSONObject().put("index",0).put("id","abc").put("type","function").put("function",new JSONObject().put("name","amap_weather").put("arguments","{\"city\":"));
        JSONObject two=new JSONObject().put("index",0).put("function",new JSONObject().put("arguments","\"汕头\"}"));
        StringBuilder wire=new StringBuilder();
        for(JSONObject part:new JSONObject[]{one,two}){
            JSONObject delta=new JSONObject().put("tool_calls",new JSONArray().put(part));
            wire.append("data: ").append(new JSONObject().put("choices",new JSONArray().put(new JSONObject().put("delta",delta)))).append("\n\n");
        }
        response=wire.toString()+end.replace("stop","tool_calls");
        DeepSeekTransport.Tools tools=new DeepSeekTransport.Tools(){
            public JSONArray schemas(){return new JSONArray();}
            public String invoke(String name,JSONObject args)throws Exception{
                check(name.equals("amap_weather")&&args.getString("city").equals("汕头"),"fragmented function arguments");
                response=chunk+end;return "晴";
            }
        };
        JSONArray turns25=new JSONArray(history.toString());
        DeepSeekTransport.Result multi=new DeepSeekTransport().assist(KEY,model,turns25,x->{},tools);
        check(multi.ok&&turns25.length()==3&&turns25.getJSONObject(2).getString("tool_call_id").equals("abc"),"paired call id");
        check(new JSONObject(stub.sent.toString("UTF-8")).getJSONArray("messages").getJSONObject(2).getString("content").equals("晴"),"result sent");
        response=wire.toString();
        check(!new DeepSeekTransport().assist(KEY,model,history,x->{},tools).ok,"reject unfinished tools");
        check(DeepSeekTransport.valid(model,SYS,USER,65536),"max accepted");
        check(!DeepSeekTransport.valid(model,SYS,USER,65537),"excessive tokens");
        check(!DeepSeekTransport.valid(model,SYS,USER,0),"zero tokens");
        check(!DeepSeekTransport.valid("other",SYS,USER,500),"model allow-list");
        check(!DeepSeekTransport.valid(model,null,USER,500),"null system");
        check(!DeepSeekTransport.valid(model,SYS,"",500),"empty user");
        check(!DeepSeekTransport.valid(model,SYS,"t".repeat(100000),500),"excessive prompt");
        check(DeepSeekTransport.valid(model,"t","t".repeat(99999),500),"allowed prompt");
        DeepSeekTransport.Result test=run(true,"{\"data\":[{\"id\":\"deepseek-flash\"}]}");
        config(true);
        check(test.ok&&test.content.isEmpty(),"models list");
        fail(run(true,"{\"data\":[]}"),"没有可用模型");
        fail(run(true,"{\"data\":null}"),"格式异常");
        fail(run(true,"x".repeat(262145)),"过大");
        for(String selected:new String[]{"deepseek-flash","deepseek-v4-pro"}){
            model=selected;
            check(DeepSeekTransport.valid(model,SYS,USER,24576),"model allowed");
            DeepSeekTransport.Result result=run(false,"\n  "+reply("stop",REPLY,312));
            config(false);
            check(result.ok&&result.content.equals(REPLY)&&result.tokens==312,"complete Unicode answer");
            check(stub.getRequestProperty("Content-Type").startsWith("application/json"),"mime");
            String sent=stub.sent.toString("UTF-8");
            check(!sent.contains(KEY),"credentials outside request body");
            JSONObject payload=new JSONObject(sent);
            check(payload.getString("model").equals(model),"selected model");
            check(payload.getJSONObject("thinking").getString("type").equals("disabled"),"thinking off");
            check(payload.getJSONObject("response_format").getString("type").equals("json_object"),"json mode");
            check(payload.getInt("max_tokens")==24576&&!payload.getBoolean("stream"),"token cap/nonstream");
            JSONArray turns=payload.getJSONArray("messages");
            check(turns.length()==2&&turns.getJSONObject(0).getString("role").equals("system")&&
                    turns.getJSONObject(1).getString("role").equals("user"),"message roles");
            check(turns.getJSONObject(0).getString("content").equals(SYS)&&
                    turns.getJSONObject(1).getString("content").equals(USER),"roundtrip unicode and escaping");
        }
        check(run(false,reply("stop",REPLY,-10)).tokens==0,"negative usage");
        fail(run(false,reply("stop","  \n\t ",8)),"空结果");
        fail(run(false,reply("stop",JSONObject.NULL,8)),"空结果");
        fail(run(false,reply("stop",KEY,8)),"异常");
        fail(run(false,reply("stop","a".repeat(300001),8)),"过长");
        fail(run(false,"x".repeat(1048577)),"过大");
        fail(run(false,"html"),"格式异常");
        fail(run(false,"{\"choices\":[]}"),"格式异常");
        fail(run(false,"{\"choices\":[{\"finish_reason\":\"stop\"}]}"),"格式异常");
        fail(run(false,reply("content_filter",REPLY,24)),"调整需求");
        fail(run(false,reply("insufficient_system_resource",REPLY,24)),"中途停止");
        DeepSeekTransport.Result cut=run(false,reply("length",REPLY,24576));
        fail(cut,"达到长度上限");
        check(cut.tokens==24576,"usage on truncated answer");
        int[] status={302,307,400,401,402,403,404,408,413,422,429,500,503,504,418};
        String[] words={"重定向","重定向","参数","密钥验证","余额不足","拒绝访问","不可用","超时",
                "内容过长","参数","过于频繁","暂时不可用","暂时不可用","超时","失败"};
        for(int i=0;i<status.length;i++){
            code=status[i];fail(run(false,"private data"),words[i]);
        }
        code=200;
        failure=new HttpRetryException(KEY,401);fail(run(false,""),"密钥验证");
        failure=new SocketTimeoutException(KEY);fail(run(false,""),"超时");
        failure=new SSLException(KEY);fail(run(false,""),"安全连接");
        failure=new IOException(KEY);fail(run(false,""),"无法连接");
        failure=null;
        String origin="https://account.invalid:8089", bearer="a".repeat(43);
        DeepSeekTransport proxy=new DeepSeekTransport();
        for(String invalid:new String[]{"http://account.invalid","https://user@account.invalid","https://account.invalid/redirect","https://api.deepseek.com"})
            check(!proxy.viaService(invalid,bearer),"relay requires a distinct HTTPS account origin");
        check(!proxy.viaService(origin,KEY)&&proxy.viaService(origin,bearer),"only session credentials");
        int sentBefore=calls;
        check(!proxy.run(KEY,model,SYS,USER,1200,false).ok&&calls==sentBefore,"never forward personal credential to account server");
        response=reply("stop",REPLY,500);
        check(proxy.run(null,model,SYS,USER,1200,false).ok,"shared planning");
        check(stub.getURL().toString().equals(origin+"/v1/ai/chat"),"verified account origin");
        check(("Bearer "+bearer).equals(stub.getRequestProperty("Authorization"))&&!stub.sent.toString("UTF-8").contains(bearer),"session in header only");
        response="{\"data\":[{\"id\":\"deepseek-flash\"}]}";
        check(proxy.run(null,model,"","",0,true).ok&&stub.getURL().toString().equals(origin+"/v1/ai/models"),"shared probe");
        check(stub.getRequestMethod().equals("POST")&&stub.sent.toString("UTF-8").equals("{}"),"empty shared probe");
        response=chunk+end;
        check(proxy.chat(null,model,history,t->{}).ok,"shared streaming");
        response=wire.toString()+end.replace("stop","tool_calls");
        JSONArray relayTurns=new JSONArray(history.toString());
        DeepSeekTransport toolRelay=new DeepSeekTransport();
        check(toolRelay.viaService(origin,bearer),"share tool request");
        sentBefore=calls;
        check(toolRelay.assist(null,model,relayTurns,t->{},tools).ok&&calls==sentBefore+2,"shared tool round trip");
        check(stub.getURL().toString().equals(origin+"/v1/ai/chat")&&relayTurns.getJSONObject(2).getString("content").equals("晴"),"shared tool result and continuation");
        check(!stub.sent.toString("UTF-8").contains(bearer),"no session inside tool response");
        code=429;response="{\"error\":\"quota_exceeded\",\"message\":\"PRIVATE\"}";
        fail(proxy.run(null,model,SYS,USER,1200,false),"额度已用完");
        response="{\"error\":\"rate_limited\"}";
        fail(proxy.run(null,model,SYS,USER,1200,false),"调用过于频繁");
        code=403;sentBefore=calls;
        check(!proxy.run(null,model,SYS,USER,1200,false).ok&&calls==sentBefore+1&&stub.getURL().getHost().equals("account.invalid"),"no fallback after revoke");
        code=200;
        webSearch(origin,bearer,chunk+end);
        weatherSources(origin,bearer,chunk+end);
        thinking(origin,bearer,wire.toString()+end.replace("stop","tool_calls"),chunk+end,tools);
        DeepSeekTransport stopped=new DeepSeekTransport();
        int before=calls;
        stopped.cancel();
        check(!stopped.run(KEY,model,SYS,USER,400,false).ok&&before==calls,"pre-cancel no request");
        DeepSeekTransport busy=new DeepSeekTransport();
        block=true;
        response=reply("stop",REPLY,500);
        FutureTask<DeepSeekTransport.Result> job=new FutureTask<>(()->busy.run(KEY,model,SYS,USER,400,false));
        new Thread(job).start();
        check(waiting.await(5,TimeUnit.SECONDS),"worker reading");
        busy.cancel();
        check(!job.get(5,TimeUnit.SECONDS).ok&&busy.cancelled()&&stub.ended,"cancel blocked exchange");
        System.out.println("PASS: "+assertions+" checks, "+calls+" in-memory HTTP exchanges, no network");
    }
}
