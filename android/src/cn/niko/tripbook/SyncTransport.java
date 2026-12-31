package cn.niko.tripbook;

import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;

/** Native HTTPS only. Never follow redirects with a device or administrator credential. */
final class SyncTransport {
    static final String DEFAULT="https://br-spring-resonance-br6asvmx-tripbook.compute.c-6.ap-southeast-1.aws.neon.tech";
    static final int MAX_TRIP = 5 * 1024 * 1024;
    private static final int MAX_WIRE = 6 * 1024 * 1024;
    final String origin;
    private final boolean accountService;

    static final class Failure extends IOException {
        final int status;
        final boolean invalidAccount;
        Failure(int code, String message) {this(code,message,false);}
        Failure(int code,String message,boolean account) {super(message);status=code;invalidAccount=account;}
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
    SyncTransport(String address) throws Failure {this(address,false);}
    private SyncTransport(String address,boolean selected) throws Failure {
        origin=origin(address);
        accountService=DEFAULT.equals(origin)||selected;
    }
    // Only AccountStore supplies its captured, explicitly confirmed service.
    // Neither legacy sharing nor a QR reader can sign in through a generic transport.
    static SyncTransport forAccount(String selected)throws Failure{return new SyncTransport(selected,true);}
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
    JSONObject fetch(String token,long revision,String role) throws Exception {
        if(!accountService||"owner".equals(role))return fetch(token,revision);
        if(!"editor".equals(role)&&!"viewer".equals(role))throw new IllegalArgumentException();
        return request("GET","trip?since="+revision+"&role="+role,token,null);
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
        if(!action.matches("invite|devices|leave|revoke|role"))throw new IllegalArgumentException();
        if(!accountService&&(action.equals("role")||(action.equals("invite")&&data!=null)))
            throw new Failure(0,"自建服务不支持权限变更。");
        return request("devices".equals(action)?"GET":"POST",action,token,
                "devices".equals(action)?null:(data==null?"{}":data.toString()));
    }
    // The account credential can only be used at its selected service. Do not
    // expose a method taking a URL, arbitrary method, or a caller-supplied path.
    JSONObject account(String route,String token,JSONObject data)throws Exception{
        if(!accountService)throw new Failure(0,"请先在「账号服务器」中确认这个地址。");
        if(!route.matches("join|auth/(register|login|reset|change|recovery|setup|logout|revoke|me|profile|invite|invites|cancel)|cloud/(list|create|bind|detach|restore|backup|read|delete)|ai/(policy|users|assign)"))
            throw new IllegalArgumentException();
        boolean anonymous=route.equals("auth/register")||route.equals("auth/login")||route.equals("auth/reset");
        if(anonymous?token!=null:token==null||!token.matches("[a-zA-Z0-9_-]{43}"))
            throw new Failure(401,"账号登录已失效，请重新登录。");
        boolean get=route.equals("auth/me")||route.equals("auth/invites")||route.equals("cloud/list");
        return request(get?"GET":"POST",route,token,get?null:data==null?"{}":data.toString());
    }
    // Same host, HTTP method and path as registration. This call accepts no
    // form data, does not attach a session, and must never retry a signup.
    void checkRegistration()throws Exception{
        JSONObject result=request("POST","auth/register",null,new JSONObject().put("probe","connection").toString());
        if(!"tripbook".equals(result.optString("service"))||!"invite".equals(result.optString("registration")))
            throw new Failure(0,"注册服务返回异常，请切换网络后再试。");
    }
    static Failure error(int code,String route) {return error(code,route,"");}
    private static Failure error(int code,String route,String reason) {
        if(route.equals("ai/amap")){
            switch(code){
                case 400:return new Failure(code,"高德查询参数不完整，请核对地点和交通方式。");
                case 401:return new Failure(code,"登录已失效，请重新登录。");
                case 403:case 409:return new Failure(code,"高德共享授权已变化，请到「API 授权管理」刷新。");
                case 429:return new Failure(code,"quota_exceeded".equals(reason)?"高德共享额度已用完，请在「API 授权管理」查看用量。":"高德调用过于频繁，请稍后重试。");
                default:return new Failure(code,"高德共享暂不可用，请联系管理员核对密钥、权限和服务版本。");
            }
        }
        if(route.startsWith("ai/")){
            switch(code){
                case 400:return new Failure(code,"请刷新 API 授权后再试。");
                case 401:return new Failure(code,"登录已失效，请重新登录。");
                case 403:return new Failure(code,"当前账号无权管理 API 授权。");
                case 404:return new Failure(code,"请更新 Windows 服务或刷新账号列表。");
                case 409:return new Failure(code,"设置已变化，请刷新并核对后再操作。");
                case 413:return new Failure(code,"账号列表过大，请联系管理员。");
                case 429:return new Failure(code,"操作过于频繁，请稍后重试。");
                default:return new Failure(code,"暂时无法确认 API 授权，请稍后再试。");
            }
        }
        if(route.startsWith("auth/")){
            if("invalid_invite_code".equals(reason))return new Failure(code,"注册邀请码不正确、已用完或已过期。请复制完整的 20 位注册码，或向管理员确认。");
            if(route.equals("auth/register")&&code==403)
                return new Failure(code,"注册请求被拒绝（403），无法确认邀请码状态。请切换 Wi-Fi 或移动数据，再点「检查注册连接」。");
            if((route.equals("auth/login")||route.equals("auth/reset"))&&code==403)
                return new Failure(code,"账号服务拒绝了请求（403）。请切换 Wi-Fi 或移动数据后重试。");
            if("invalid_profile".equals(reason))return new Failure(code,"请核对头像和昵称，昵称需为 1–24 个字。");
            if(route.matches("auth/(invite|invites|cancel)")&&code==403)return new Failure(code,"只有管理员可以管理注册邀请码。");
            switch(code){
                case 400:
                    if("invalid_username".equals(reason))return new Failure(code,"用户名需为 3–24 个字，可用汉字、字母、数字、短横线和下划线。");
                    if("invalid_password".equals(reason))return new Failure(code,"密码需为 10–128 个字符，不能全是空白。");
                    if("same_password".equals(reason))return new Failure(code,"请使用不同的新密码。");
                    return new Failure(code,"请检查账号信息后重试。");
                case 401:
                    if(route.equals("auth/login"))return new Failure(code,"用户名或密码不正确。");
                    if(route.equals("auth/reset"))return new Failure(code,"用户名或恢复码不正确，或恢复码已失效。");
                    break;
                case 403:
                    if("setup_required".equals(reason))return new Failure(code,"请先为旧账号设置用户名和密码。");
                    if(route.equals("auth/change")||route.equals("auth/recovery"))return new Failure(code,"当前密码不正确。");
                    break;
                case 409:
                    if("already_setup".equals(reason))return new Failure(code,"该账号已设置登录信息，请刷新账号状态。");
                    return new Failure(code,"这个用户名已被使用，请换一个。");
                case 429:return new Failure(code,"尝试次数过多，请稍后再试。");
            }
        }
        if(route.equals("join")&&code==401&&"unauthorized".equals(reason))return new Failure(code,"账号登录已失效，请重新登录。",true);
        if(route.equals("join")&&code==409)return new Failure(code,"此账号已加入旅行，请从「我的 → 账号与云端」恢复。");
        boolean cloud=route.startsWith("auth/")||route.startsWith("cloud/");
        String hint;
        if(cloud)switch(code){
            case 400:return new Failure(code,"请检查提交的信息。");
            case 401:return new Failure(code,"账号登录已失效，请重新登录。");
            case 403:return new Failure(code,"当前账号或设备没有权限，请核对旅行和账号。");
            case 404:return new Failure(code,"该记录不存在或已被删除，请刷新。");
            case 409:return new Failure(code,"该共享已绑定账号，请刷新云端旅行。");
            case 422:return new Failure(code,"云端空间或旅行数量已达上限。");
            case 503:return new Failure(code,"账号服务当前不可用，请稍后重试。");
        }
        switch(code) {
            case 401: hint=route.equals("join")?"邀请码已过期、已使用或不正确。":route.equals("create")?"管理密钥不正确。":"设备授权已失效，请重新加入。"; break;
            case 403: hint=route.equals("trip")?"当前为只读权限，本机修改已保留。":"此操作需要发起人权限。";break;
            case 409: hint="同行人刚刚更新了旅行，请重新同步。";break;
            case 413: hint="共享数据超出单趟 5 MiB 限制，请精简后重试。";break;
            case 429: hint="操作过于频繁，请稍后重试。";break;
            default: hint="同步服务返回异常（"+code+"），请核对地址与服务器配置。";
        }
        return new Failure(code,hint);
    }
    // Map only recognized error identifiers. Never surface a response body
    // that might contain a credential or third-party service error.
    private static String reason(HttpsURLConnection connection){
        try(InputStream in=connection.getErrorStream()){
            if(in==null)return "";
            byte[] data=new byte[1024];int size=0,n;
            while(size<data.length&&(n=in.read(data,size,data.length-size))>0)size+=n;
            return new JSONObject(new String(data,0,size,StandardCharsets.UTF_8)).optString("error","");
        }catch(Exception ignored){return "";}
    }
    // Only allow the native map client to send a fixed API path and public
    // query parameters to the selected account service. Never send its Key.
    byte[] map(String token,String operation,JSONObject params)throws Exception{
        if(!accountService||origin.matches("https://(?:restapi[.]amap[.]com|api[.]deepseek[.]com)(?::[0-9]+)?"))
            throw new Failure(0,"请核对账号服务器。");
        if(token==null||!token.matches("[a-zA-Z0-9_-]{43}"))throw error(401,"ai/amap");
        if(!operation.matches("v3/(geocode/geo|weather/weatherInfo|place/text|staticmap)|v5/direction/(driving|walking|transit/integrated|bicycling|electrobike)")
            ||params==null||params.has("key")||params.toString().contains(token))throw error(400,"ai/amap");
        String body=new JSONObject().put("path",operation).put("params",params).toString();
        if(body.length()>4096)throw error(400,"ai/amap");
        return raw("POST","ai/amap",token,body,operation.equals("v3/staticmap"));
    }
    private JSONObject request(String method,String route,String token,String body) throws Exception {
        byte[] bytes=raw(method,route,token,body,false);
        return bytes==null?null:new JSONObject(new String(bytes,StandardCharsets.UTF_8));
    }
    private byte[] raw(String method,String route,String token,String body,boolean image) throws Exception {
        String path=route.equals("manifest.webmanifest")?"/manifest.webmanifest":"/v1/"+route;
        HttpsURLConnection c=(HttpsURLConnection)new URL(origin+path).openConnection();
        try {
            boolean checking=route.equals("auth/me")||route.equals("ai/policy");
            c.setConnectTimeout(checking?2800:10000);c.setReadTimeout(checking?4000:20000);
            c.setInstanceFollowRedirects(false);c.setUseCaches(false);c.setRequestMethod(method);
            c.setRequestProperty("Accept",image?"image/png,image/jpeg":"application/json");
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
            if(status!=200&&status!=201){
                String detail=(route.startsWith("auth/")||route.equals("join")||route.equals("ai/amap"))?reason(c):"";
                if(status==403&&route.equals("auth/register")&&DEFAULT.equals(origin)&&!"invalid_invite_code".equals(detail))
                    throw new Failure(403,"注册请求被拒绝（403）。当前连接默认服务。使用私人服务请粘贴管理员的注册链接，或点齿轮核对地址后再检查注册连接。");
                throw error(status,route,detail);
            }
            int limit=route.equals("ai/amap")?2*1024*1024:(route.equals("join")||route.startsWith("trip?")||route.equals("cloud/read")
                    ||route.equals("cloud/restore"))?MAX_WIRE:route.startsWith("ai/")?1024*1024:128*1024;
            if(c.getContentLengthLong()>limit)throw error(413,route);
            try(InputStream in=c.getInputStream();ByteArrayOutputStream data=new ByteArrayOutputStream()){
                byte[] buf=new byte[16384];
                for(int n;(n=in.read(buf))!=-1;){
                    if(data.size()+n>limit)throw error(413,route);
                    data.write(buf,0,n);
                }
                return data.toByteArray();
            }
        } finally { c.disconnect(); }
    }
}
