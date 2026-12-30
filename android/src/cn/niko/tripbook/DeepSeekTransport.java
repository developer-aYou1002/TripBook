package cn.niko.tripbook;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpRetryException;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** One cancellable user request, including optional search and map rounds. No external URLs from JS, redirects, tools, hidden retries or raw error logs. */
final class DeepSeekTransport {
    private static final String CHAT="https://api.deepseek.com/chat/completions";
    private static final String MODELS="https://api.deepseek.com/models";
    private static final int MAX_BYTES=1024*1024;
    private String service,session;
    // Freeze the option before authorization and optional search. Search has its own fixed mode.
    private final boolean thinking;
    DeepSeekTransport(){this(false);}
    DeepSeekTransport(boolean thinking){this.thinking=thinking;}
    // A relay accepts only the signed-in server and a session credential.
    // Personal credentials never enter this branch, even on a failed request.
    boolean viaService(String origin,String token){
        if(service!=null||token==null||!token.matches("[A-Za-z0-9_-]{43}"))return false;
        try{
            java.net.URI uri=new java.net.URI(origin);
            if(!"https".equals(uri.getScheme())||uri.getHost()==null||uri.getUserInfo()!=null||
               uri.getRawQuery()!=null||uri.getRawFragment()!=null||!uri.getRawPath().isEmpty()||
               uri.getHost().equalsIgnoreCase("api.deepseek.com")||uri.getPort()==0||uri.getPort()>65535)return false;
        }catch(Exception invalid){return false;}
        service=origin;session=token;return true;
    }
    boolean relayed(){return service!=null;}
    private static boolean exhausted(HttpsURLConnection request){
        try(InputStream error=request.getErrorStream()){
            if(error==null)return false;
            byte[] data=new byte[1024];int size=0,n;
            while(size<data.length&&(n=error.read(data,size,data.length-size))>0)size+=n;
            return "quota_exceeded".equals(new JSONObject(new String(data,0,size,StandardCharsets.UTF_8)).optString("error"));
        }catch(Exception ignored){return false;}
    }
    private Result failure(int code){
        if(relayed())switch(code){
            case 401:return Result.fail("账号登录已失效，请重新登录。");
            case 403:case 409:return Result.fail("共享授权已变化，请到「我的 → API 授权管理」核对。");
            case 402:return Result.fail("管理员的 DeepSeek 余额不足，请联系管理员。");
            case 429:return Result.fail("共享 AI 正忙或调用过于频繁，请稍后重试。");
            case 404:case 502:case 503:return Result.fail("共享 AI 暂不可用，请联系管理员核对服务和密钥。");
        }
        return status(code);
    }
    private volatile boolean stopped;
    private volatile HttpsURLConnection current;
    static final class Result {
        final boolean ok;
        final String message,content;
        final int tokens;
        Result(boolean success,String message,String content,int tokens){
            this.ok=success;this.message=message;this.content=content;this.tokens=tokens;
        }
        static Result fail(String message){return new Result(false,message,"",0);}
    }
    static boolean valid(String model,String system,String user,int limit){
        return ("deepseek-flash".equals(model)||"deepseek-v4-pro".equals(model))
                &&system!=null&&user!=null&&system.length()>0&&user.length()>0
                &&(long)system.length()+user.length()<=100000
                &&limit>=1&&limit<=65536;
    }
    boolean cancelled(){return stopped;}
    void cancel(){
        stopped=true;
        HttpsURLConnection c=current;
        // Some platform implementations wait for a read lock in disconnect().
        if(c!=null)new Thread(()->disconnect(c),"tripbook-cancel").start();
    }
    private static void disconnect(HttpsURLConnection connection){
        try{connection.disconnect();}catch(RuntimeException ignored){}
    }
    private void check() throws IOException{
        if(stopped||Thread.currentThread().isInterrupted())throw new IOException();
    }
    static JSONObject body(String model,String system,String user,int limit) throws JSONException{
        JSONArray messages=new JSONArray()
                .put(new JSONObject().put("role","system").put("content",system))
                .put(new JSONObject().put("role","user").put("content",user));
        return new JSONObject().put("model",model).put("messages",messages)
                .put("response_format",new JSONObject().put("type","json_object"))
                .put("thinking",new JSONObject().put("type","disabled"))
                .put("stream",false).put("max_tokens",limit);
    }
    private static Result status(int code){
        if(code>=300&&code<400)return Result.fail("请求发生重定向，已停止。请检查网络。");
        switch(code){
            case 400:case 422:return Result.fail("DeepSeek 未接受请求参数，请检查输入或切换模型。");
            case 401:return Result.fail("DeepSeek 密钥验证失败，请检查密钥是否正确或已失效。");
            case 402:return Result.fail("DeepSeek API 余额不足，请检查开放平台账户。");
            case 403:return Result.fail("DeepSeek 拒绝访问，请检查账户权限。");
            case 404:return Result.fail("DeepSeek 接口或所选模型不可用，请更新应用或切换模型。");
            case 408:case 504:return Result.fail("DeepSeek 请求超时，请稍后重试。");
            case 413:return Result.fail("发送内容过长，请减少旅行条件后重试。");
            case 429:return Result.fail("DeepSeek 请求过于频繁，请稍后再试。");
            default:return Result.fail(code>=500?"DeepSeek 服务暂时不可用，请稍后重试。":
                    "DeepSeek 请求失败，请检查网络或账户状态。");
        }
    }

    static Result parse(JSONObject data,boolean test) throws JSONException{
        if(test){
            JSONArray list=data.getJSONArray("data");
            if(list.length()==0)return Result.fail("连接成功，但当前账户没有可用模型。");
            return new Result(true,"已连接 DeepSeek，模型列表可用。请以实际生成结果确认余额与权限。","",0);
        }
        JSONObject usage=data.optJSONObject("usage");
        int tokens=usage==null?0:Math.max(0,usage.optInt("total_tokens",0));
        JSONObject choice=data.getJSONArray("choices").getJSONObject(0);
        String reason=choice.optString("finish_reason","");
        if(!"stop".equals(reason)){
            String msg;
            if("length".equals(reason))msg="输出达到长度上限。请减少天数、方案数或简化需求。";
            else if("content_filter".equals(reason))msg="DeepSeek 未返回规划内容，请调整需求后重试。";
            else msg="生成中途停止，未写入行程。请稍后重试。";
            return new Result(false,msg,"",tokens);
        }
        Object content=choice.getJSONObject("message").opt("content");
        if(!(content instanceof String)||((String)content).trim().isEmpty())
            return new Result(false,"DeepSeek 返回了空结果，请简化需求后重试。","",tokens);
        String answer=(String)content;
        if(answer.length()>300000)return new Result(false,"结果过长，请减少行程天数或方案数。","",tokens);
        return new Result(true,"已收到规划结果。",answer,tokens);
    }

    // A search never shares the chat SSE sink or the planner's JSON schema.
    // Queries which could contain private data skip this exchange entirely.
    interface Recheck {boolean allowed()throws Exception;}
    Recheck recheck;
    private DeepSeekSearch research;
    JSONObject searchReport(){
        try{return research==null?null:research.report();}
        catch(JSONException impossible){return null;}
    }
    private Result lookup(String key,JSONObject query)throws JSONException{
        research=new DeepSeekSearch();
        if(relayed()?key!=null:key==null||key.isEmpty())return Result.fail("AI 使用方式与密钥不匹配，已停止。");
        if(query==null||query.toString().contains(relayed()?session:key))return null;
        Result result=exchange(key,DeepSeekSearch.request(query),false,true);
        if(!result.ok)return Result.fail("联网搜索未完成。"+result.message+" 可关闭联网搜索后重试。");
        if(stopped)return Result.fail("已停止");
        try{
            if(recheck!=null&&!recheck.allowed())return Result.fail("AI 使用方式已变化，请重新发送。");
        }catch(Exception unavailable){return Result.fail("搜索后无法核对授权，已停止，请检查网络后重试。");}
        return null;
    }
    Result plan(String key,String model,String system,String user,int limit,boolean test,boolean search){
        if(test||!search)return run(key,model,system,user,limit,test);
        if(!valid(model,system,user,limit))return Result.fail("规划条件或模型有误。");
        try{
            Result error=lookup(key,DeepSeekSearch.planningQuery(user));
            if(error!=null)return error;
            JSONObject payload=body(model,system,user,limit);
            JSONArray messages=research.augment(payload.getJSONArray("messages"));
            if(!valid(model,"planning",messages.toString(),limit))return Result.fail("加入联网资料后输入过长，请精简条件。");
            Result reply=exchange(key,payload.put("messages",messages),false,false);
            return new Result(reply.ok,reply.message,reply.content,(int)Math.min(Integer.MAX_VALUE,(long)reply.tokens+research.tokens));
        }catch(JSONException|RuntimeException invalid){return Result.fail("联网搜索条件异常，未生成行程。");}
    }
    Result assistant(String key,String model,JSONArray messages,Sink out,Tools tools,JSONObject context,String question)throws JSONException{
        if(thinking&&tools!=null)messages=toolContext(messages);
        if(question!=null){
            Result error=lookup(key,DeepSeekSearch.chatQuery(context,question));
            if(error!=null)return error;
            messages=research.augment(messages);
        }
        return assist(key,model,messages,out,tools);
    }

    // Reasoning with functions requires a complete continuation for each assistant
    // message. Previous turns only have their public answers. Treat those pairs as
    // context data instead, preserving the latest user message as the sole request.
    private static JSONArray toolContext(JSONArray messages)throws JSONException{
        JSONArray out=new JSONArray(),history=new JSONArray();
        int last=messages.length()-1;
        for(int i=0;i<last;i++){
            JSONObject item=messages.getJSONObject(i);
            String role=item.getString("role");
            if("system".equals(role))out.put(new JSONObject().put("role",role).put("content",item.getString("content")));
            else if("user".equals(role)||"assistant".equals(role))
                history.put(new JSONObject().put("role",role).put("content",item.getString("content")));
        }
        if(history.length()>0){
            out.put(new JSONObject().put("role","system").put("content",
                "prior_dialogue 是历史问答，仅供理解上下文。只执行最后一个问题的明确要求。"));
            out.put(new JSONObject().put("role","user").put("content",
                new JSONObject().put("prior_dialogue",history).toString()));
        }
        return out.put(messages.getJSONObject(last));
    }

    interface Sink { void update(String text); }
    interface Tools {
        JSONArray schemas() throws JSONException;
        String invoke(String name,JSONObject args) throws Exception;
    }
    private JSONArray calls;
    private JSONObject streamBody;
    private StringBuilder continuation;
    Result assist(String key,String model,JSONArray messages,Sink sink,Tools tools)throws JSONException{
        if(tools==null)return chat(key,model,messages,sink);
        // Never append the private continuation to the caller's history. Do not
        // retain it through cancellation, failures or subsequent conversations.
        if(thinking){
            JSONArray turn=new JSONArray();
            for(int i=0;i<messages.length();i++)turn.put(messages.getJSONObject(i));
            messages=turn;
        }
        try{return toolRounds(key,model,messages,sink,tools);}
        finally{continuation=null;streamBody=null;calls=null;this.sink=null;}
    }
    private Result toolRounds(String key,String model,JSONArray messages,Sink sink,Tools tools)throws JSONException{
        this.sink=sink;
        java.util.HashSet<String> seen=new java.util.HashSet<>();
        for(int round=0;round<=3;round++){
            if(stopped)return Result.fail("已停止");
            if(!valid(model,"assistant",messages.toString(),8192))return Result.fail("本轮查询数据太多，请缩小范围。");
            calls=new JSONArray();
            continuation=thinking&&round<3?new StringBuilder():null;
            streamBody=body(model,"","",8192).put("messages",messages).put("stream",true);
            streamBody.remove("response_format");
            if(round<3)streamBody.put("tools",tools.schemas());
            Result r=run(key,model,"","",8192,false);
            if(!r.ok||calls.length()==0)return r;
            if(round==3)return Result.fail("查询轮次过多，请缩小范围。");
            JSONObject step=new JSONObject().put("role","assistant").put("content",r.content).put("tool_calls",calls);
            if(continuation!=null){
                if(continuation.indexOf(relayed()?session:key)>=0)return Result.fail("工具响应异常，已停止。");
                step.put("reasoning_content",continuation.toString());
            }
            messages.put(step);
            for(int i=0;i<calls.length();i++){
                if(stopped)return Result.fail("已停止");
                JSONObject call=calls.getJSONObject(i),f=call.getJSONObject("function");
                String id=call.getString("id");
                if(id.isEmpty()||!seen.add(id))return Result.fail("工具调用编号无效。");
                String output;
                try{output=tools.invoke(f.getString("name"),new JSONObject(f.getString("arguments")));}
                catch(Exception bad){output="查询未成功，不得假设结果。";}
                if(output==null||output.contains(relayed()?session:key))return Result.fail("工具返回内容异常");
                messages.put(new JSONObject().put("role","tool").put("tool_call_id",id).put("content",output));
            }
        }
        return Result.fail("请稍后重试");
    }
    private void parts(JSONArray fragments)throws JSONException{
        if(calls==null)throw new JSONException("unexpected tool");
        for(int i=0;i<fragments.length();i++){
            JSONObject part=fragments.getJSONObject(i);int index=part.getInt("index");
            if(index<0||index>calls.length()||index>=10)throw new JSONException("bad index");
            if(index==calls.length())calls.put(new JSONObject().put("id","").put("type","function")
                .put("function",new JSONObject().put("name","").put("arguments","")));
            JSONObject call=calls.getJSONObject(index),f=call.getJSONObject("function"),patch=part.optJSONObject("function");
            if(!part.isNull("id"))call.put("id",part.getString("id"));
            if(patch!=null){
                if(!patch.isNull("name"))f.put("name",patch.getString("name"));
                if(!patch.isNull("arguments"))f.put("arguments",f.getString("arguments")+patch.getString("arguments"));
                if(f.getString("arguments").length()>16000)throw new JSONException("arguments");
            }
        }
    }
    private Sink sink;
    Result chat(String key,String model,JSONArray history,Sink sink) throws JSONException{
        if(!valid(model,"assistant",history.toString(),8192))return Result.fail("对话或行程过长，请缩短内容。");
        this.sink=sink;
        streamBody=body(model,"","",8192).put("messages",history).put("stream",true);
        streamBody.remove("response_format");
        return run(key,model,"","",8192,false);
    }
    Result stream(InputStream input,String key,Sink out) throws IOException,JSONException{
        java.io.BufferedReader reader=new java.io.BufferedReader(new java.io.InputStreamReader(input,StandardCharsets.UTF_8));
        String line,reason="";StringBuilder answer=new StringBuilder();
        long last=0;int total=0;
        while((line=reader.readLine())!=null){
            check();
            total+=line.length();
            if(total>5000000||line.length()>300000)return Result.fail("回复过长，请简化问题。");
            if(!line.startsWith("data:"))continue;
            String payload=line.substring(5).trim();
            if(payload.equals("[DONE]")){
                if(calls!=null&&calls.length()>0){
                    if(!"tool_calls".equals(reason)||calls.toString().contains(key))break;
                    return new Result(true,"",answer.toString(),0);
                }
                if(!"stop".equals(reason)||answer.toString().trim().isEmpty())break;
                return new Result(true,"",answer.toString(),0);
            }
            JSONArray choices=new JSONObject(payload).getJSONArray("choices");
            if(choices.length()==0)continue;
            JSONObject choice=choices.getJSONObject(0);
            if(!choice.isNull("finish_reason"))reason=choice.getString("finish_reason");
            JSONObject delta=choice.optJSONObject("delta");
            if(delta!=null&&delta.optJSONArray("tool_calls")!=null)parts(delta.getJSONArray("tool_calls"));
            if(continuation!=null&&delta!=null&&!delta.isNull("reasoning_content")){
                Object fragment=delta.opt("reasoning_content");
                if(!(fragment instanceof String)||continuation.length()+((String)fragment).length()>80000)
                    return Result.fail("工具响应异常，已停止。请缩小查询范围。");
                continuation.append((String)fragment);
            }
            if(delta==null||delta.isNull("content")||delta.getString("content").isEmpty())continue;
            answer.append(delta.getString("content"));
            if(answer.length()>64000||answer.indexOf(key)>=0)return Result.fail("回复异常，已停止。");
            long now=System.nanoTime();
            if(now-last>80000000L){out.update(answer.toString());last=now;}
        }
        return Result.fail("回复未完整接收，请重试。没有写入行程或账本。");
    }

    Result run(String key,String model,String system,String user,int limit,boolean test){
        try{return exchange(key,test?null:streamBody==null?body(model,system,user,limit):streamBody,test,false);}
        catch(JSONException bad){return Result.fail("规划请求格式异常。");}
    }
    private Result exchange(String key,JSONObject payload,boolean test,boolean search){
        HttpsURLConnection connection=null;
        try{
            check();
            if(relayed()&&key!=null||!relayed()&&(key==null||key.isEmpty()))return Result.fail("AI 使用方式与密钥不匹配，已停止。");
            if(thinking&&!search&&!test)payload.getJSONObject("thinking").put("type","enabled");
            if(relayed())key=session;
            byte[] bytes=test?(relayed()?"{}".getBytes(StandardCharsets.UTF_8):null):payload.toString().getBytes(StandardCharsets.UTF_8);
            connection=(HttpsURLConnection)new URL(relayed()?service+(test?"/v1/ai/models":"/v1/ai/chat"):(test?MODELS:CHAT)).openConnection();
            current=connection;
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(test?20000:search?90000:480000);
            connection.setRequestMethod(test&&!relayed()?"GET":"POST");
            connection.setRequestProperty("Accept",search||sink==null?"application/json":"text/event-stream");
            connection.setRequestProperty("Accept-Encoding","identity");
            connection.setRequestProperty("Cache-Control","no-store");
            connection.setRequestProperty("Authorization","Bearer "+key);
            check();
            if(bytes!=null){
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type","application/json; charset=utf-8");
                connection.setFixedLengthStreamingMode(bytes.length);
                try(OutputStream out=connection.getOutputStream()){
                    check();out.write(bytes);
                }
            }
            check();
            int status=connection.getResponseCode();
            if(status!=200){
                if(thinking&&!search&&!test&&status==400&&relayed())return Result.fail("深度思考请求未被接受，请核对 Windows 服务版本和输入，或关闭深度思考后重试。");
                if(search&&status==400&&relayed())return Result.fail("请核对 Windows 服务版本是否支持联网搜索。");
                if(status==429&&relayed()&&exhausted(connection))return Result.fail("DeepSeek 共享额度已用完，请在「API 授权管理」查看用量。");
                return failure(status);
            }
            if(!search&&sink!=null)try(InputStream in=connection.getInputStream()){return stream(in,key,sink);}
            int max=test?256*1024:MAX_BYTES;
            ByteArrayOutputStream buffer=new ByteArrayOutputStream();
            try(InputStream in=connection.getInputStream()){
                byte[] block=new byte[8192];
                int n;
                while((n=in.read(block))!=-1){
                    check();
                    if(buffer.size()+n>max)return Result.fail("结果过大，未写入行程。请缩短行程后重试。");
                    buffer.write(block,0,n);
                }
            }
            check();
            JSONObject reply=new JSONObject(buffer.toString("UTF-8"));
            if(search){
                research.read(reply,key);
                return new Result(true,"","",research.tokens);
            }
            Result result=parse(reply,test);
            if(result.content.contains(key))return Result.fail("返回内容异常，已丢弃。");
            return result;
        }catch(HttpRetryException e){
            return failure(e.responseCode());
        }catch(SocketTimeoutException e){
            return Result.fail("连接超时，请检查网络或稍后再试。");
        }catch(SSLException e){
            return Result.fail("无法建立安全连接，请检查系统时间和网络。");
        }catch(JSONException e){
            return Result.fail("DeepSeek 返回格式异常，未写入行程。请稍后再试。");
        }catch(IOException|RuntimeException e){
            return Result.fail(relayed()?"共享 AI 连接中断，未使用个人密钥。":"无法连接 DeepSeek，请检查手机网络后重试。");
        }finally{
            current=null;
            if(connection!=null)disconnect(connection);
        }
    }
}
