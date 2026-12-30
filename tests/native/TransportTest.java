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
        public InputStream getInputStream()throws IOException{
            if(code!=200)throw new AssertionError("Error body should not be read or shown");
            if(block){
                waiting.countDown();
                try{if(!disconnected.await(5,TimeUnit.SECONDS))throw new AssertionError("No cancel");}
                catch(InterruptedException e){throw new IOException(e);}
            }
            // Split UTF-8 bytes across arbitrary read boundaries.
            return new ByteArrayInputStream(response.getBytes(StandardCharsets.UTF_8)){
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
    public static void main(String[] args)throws Exception{
        URL.setURLStreamHandlerFactory(protocol->{
            if(!protocol.equals("http")&&!protocol.equals("https"))return null;
            return new URLStreamHandler(){
                protected URLConnection openConnection(URL u){
                    if(!"https".equals(u.getProtocol())||!"api.deepseek.com".equals(u.getHost())&&!"account.invalid".equals(u.getHost()))
                        throw new AssertionError("unknown host");
                    calls++;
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
        code=403;sentBefore=calls;
        check(!proxy.run(null,model,SYS,USER,1200,false).ok&&calls==sentBefore+1&&stub.getURL().getHost().equals("account.invalid"),"no fallback after revoke");
        code=200;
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
