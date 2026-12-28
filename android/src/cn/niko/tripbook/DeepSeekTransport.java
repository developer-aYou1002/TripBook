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

/** One HTTPS exchange. No external URLs from JS, redirects, tools, hidden retries or raw error logs. */
final class DeepSeekTransport {
    private static final String CHAT="https://api.deepseek.com/chat/completions";
    private static final String MODELS="https://api.deepseek.com/models";
    private static final int MAX_BYTES=1024*1024;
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

    Result run(String key,String model,String system,String user,int limit,boolean test){
        HttpsURLConnection connection=null;
        try{
            check();
            byte[] bytes=test?null:body(model,system,user,limit).toString().getBytes(StandardCharsets.UTF_8);
            connection=(HttpsURLConnection)new URL(test?MODELS:CHAT).openConnection();
            current=connection;
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(test?20000:480000);
            connection.setRequestMethod(test?"GET":"POST");
            connection.setRequestProperty("Accept","application/json");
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
            if(status!=200)return status(status);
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
            Result result=parse(new JSONObject(buffer.toString("UTF-8")),test);
            if(result.content.contains(key))return Result.fail("返回内容异常，已丢弃。");
            return result;
        }catch(HttpRetryException e){
            return status(e.responseCode());
        }catch(SocketTimeoutException e){
            return Result.fail("连接超时，请检查网络或稍后再试。");
        }catch(SSLException e){
            return Result.fail("无法建立安全连接，请检查系统时间和网络。");
        }catch(JSONException e){
            return Result.fail("DeepSeek 返回格式异常，未写入行程。请稍后再试。");
        }catch(IOException|RuntimeException e){
            return Result.fail("无法连接 DeepSeek，请检查手机网络后重试。");
        }finally{
            current=null;
            if(connection!=null)disconnect(connection);
        }
    }
}
