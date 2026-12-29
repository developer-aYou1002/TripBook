package cn.niko.tripbook;

import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;

/** Native HTTPS only. Never follow redirects with a device or administrator credential. */
final class SyncTransport {
    static final int MAX_TRIP = 5 * 1024 * 1024;
    private static final int MAX_WIRE = 6 * 1024 * 1024;
    final String origin;

    static final class Failure extends IOException {
        final int status;
        Failure(int code, String message) { super(message); status=code; }
    }
    static String origin(String input) throws Failure {
        String s=input.trim();
        if(!s.contains("://")) s="https://"+s;
        try {
            URI u=new URI(s);
            String host=u.getHost();
            int port=u.getPort();
            if("https".equalsIgnoreCase(u.getScheme()) && host!=null && !host.contains("%")
                    && u.getRawUserInfo()==null && u.getRawQuery()==null && u.getRawFragment()==null
                    && (u.getRawPath().isEmpty()||"/".equals(u.getRawPath()))
                    && port!=0 && port<=65535 && u.getRawAuthority().equalsIgnoreCase(host+(port==-1?"":":"+port))) {
                return "https://"+host.toLowerCase(Locale.ROOT)+(port==-1||port==443?"":":"+port);
            }
        } catch (URISyntaxException ignored) {}
        throw new Failure(0,"请填 HTTPS 域名或公网 IP，可带端口，不含路径、账号或参数。");
    }
    SyncTransport(String address) throws Failure {origin=origin(address);}
    void health() throws Exception {
        JSONObject info=request("GET","health",null,null);
        if(info==null || !"tripbook".equals(info.optString("service")) || info.optInt("protocol")!=1)
            throw new Failure(0,"未找到兼容的 TripBook 同步服务。");
    }
    // Explicit opt-in probe only. No room, token or invitation ever goes to the web root.
    String webAddress() throws Exception {webManifest();return origin+"/";}
    boolean supportsInvites() throws Exception {return webManifest().optInt("tripbook_invites")==1;}
    private JSONObject webManifest() throws Exception {
        JSONObject info;
        try {
            info=request("GET","manifest.webmanifest",null,null);
        } catch(org.json.JSONException invalid){
            throw noWeb();
        } catch(Failure failure){
            if(failure.status==404||failure.status==405)throw noWeb();
            throw failure;
        }
        if(info==null||info.optInt("tripbook_protocol")!=1)throw noWeb();
        return info;
    }
    private static Failure noWeb(){
        return new Failure(0,"此地址尚未提供兼容的网页版。请在同一域名部署 TripBook 网页版，原安卓同步仍可用。");
    }
    JSONObject create(String admin,String device,String projection) throws Exception {
        if(!admin.matches("[a-zA-Z0-9_-]{32,256}"))throw new Failure(0,"管理密钥格式不正确。");
        return request("POST","create",admin,withTrip("device",JSONObject.quote(device),projection));
    }
    JSONObject join(String invite,String device) throws Exception {
        if(!invite.matches("[a-zA-Z0-9_-]{22}"))throw new Failure(0,"请粘贴完整的 22 位邀请码。");
        return request("POST","join",null,new JSONObject().put("invite",invite).put("device",device).toString());
    }
    JSONObject fetch(String token,long revision) throws Exception {
        return request("GET","trip?since="+revision,token,null);
    }
    long push(String token,long revision,String projection) throws Exception {
        long next=request("PUT","trip",token,withTrip("revision",Long.toString(revision),projection)).getLong("revision");
        if(next!=revision+1)throw new Failure(0,"服务器版本号异常，未改变本机同步基准。");
        return next;
    }
    private String withTrip(String field,String value,String trip) throws Failure {
        if(trip.getBytes(StandardCharsets.UTF_8).length>MAX_TRIP)throw error(413,"trip");
        return "{"+JSONObject.quote(field)+":"+value+",\"trip\":"+trip+"}";
    }
    JSONObject manage(String token,String action,JSONObject data) throws Exception {
        if(!action.matches("invite|devices|leave|revoke"))throw new IllegalArgumentException();
        return request("devices".equals(action)?"GET":"POST",action,token,
                "devices".equals(action)?null:(data==null?"{}":data.toString()));
    }
    static Failure error(int code,String route) {
        String hint;
        switch(code) {
            case 401: hint=route.equals("join")?"邀请码已过期、已使用或不正确。":route.equals("create")?"管理密钥不正确。":"设备授权已失效，请重新加入。"; break;
            case 403: hint="此操作需要发起人权限。";break;
            case 409: hint="同行人刚刚更新了旅行，请重新同步。";break;
            case 413: hint="共享数据超出单趟 5 MiB 限制，请精简后重试。";break;
            case 429: hint="操作过于频繁，请稍后重试。";break;
            default: hint="同步服务返回异常（"+code+"），请核对地址与服务器配置。";
        }
        return new Failure(code,hint);
    }
    private JSONObject request(String method,String route,String token,String body) throws Exception {
        String path=route.equals("manifest.webmanifest")?"/manifest.webmanifest":"/v1/"+route;
        HttpsURLConnection c=(HttpsURLConnection)new URL(origin+path).openConnection();
        try {
            c.setConnectTimeout(10000);c.setReadTimeout(20000);
            c.setInstanceFollowRedirects(false);c.setUseCaches(false);c.setRequestMethod(method);
            c.setRequestProperty("Accept","application/json");
            c.setRequestProperty("Cache-Control","no-store");
            if(token!=null){
                if(!token.matches("[A-Za-z0-9_-]{12,512}"))throw new Failure(0,"设备凭证格式异常。");
                c.setRequestProperty("Authorization","Bearer "+token);
            }
            if(body!=null){
                byte[] bytes=body.getBytes(StandardCharsets.UTF_8);
                if(bytes.length>MAX_WIRE)throw error(413,route);
                c.setDoOutput(true);c.setFixedLengthStreamingMode(bytes.length);
                c.setRequestProperty("Content-Type","application/json; charset=utf-8");
                try(OutputStream out=c.getOutputStream()){out.write(bytes);}
            }
            int status=c.getResponseCode();
            if(status==204&&route.startsWith("trip?"))return null;
            if(status!=200&&status!=201)throw error(status,route);
            int limit=(route.equals("join")||route.startsWith("trip?"))?MAX_WIRE:128*1024;
            if(c.getContentLengthLong()>limit)throw error(413,route);
            try(InputStream in=c.getInputStream();ByteArrayOutputStream data=new ByteArrayOutputStream()){
                byte[] buf=new byte[16384];
                for(int n;(n=in.read(buf))!=-1;){
                    if(data.size()+n>limit)throw error(413,route);
                    data.write(buf,0,n);
                }
                return new JSONObject(data.toString("UTF-8"));
            }
        } finally { c.disconnect(); }
    }
}
