package cn.niko.tripbook;
import android.net.Uri;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import org.json.*;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;

/** Native opt-in queries. Never put the key in a map intent, exception or travel file. */
final class AmapClient {
    static final class Problem extends Exception { Problem(String s){super(s);} }
    private final String key;
    private final AiPolicy policy;
    private final AiPolicy.State expected;
    private String stopReason="";
    String warning(){return stopReason;}
    // One source for the entire request, including subsequent route legs.
    // A revoked grant can never fall through to personal billing.
    AmapClient(AiPolicy policy,DeepSeekVault vault,AiPolicy.State expected)throws Exception{
        this.policy=policy;this.expected=expected;
        verify();
        if(expected.mapShared){
            if(!expected.mapReady)throw new Problem("管理员高德密钥未就绪。");
            key=null;
        }else{
            if(!vault.hasKey())throw new Problem("请在接口设置添加个人高德 Web 服务 Key。");
            key=vault.read();
        }
    }
    static AmapClient manual(AiPolicy policy,DeepSeekVault vault,AiPolicy.State displayed)throws Exception{
        AiPolicy.State latest;
        try{latest=policy.refresh();}
        catch(java.net.ConnectException|java.net.SocketTimeoutException|java.net.UnknownHostException down){
            if(displayed.mapShared||!displayed.known)throw new Problem("账号服务未连接，暂时无法核对高德授权。");
            latest=displayed;
        }
        if(!latest.sameMapSource(displayed))throw changed();
        return new AmapClient(policy,vault,latest);
    }
    boolean containsKey(String value){return key!=null&&value.contains(key);}
    private static Problem changed(){return new Problem("高德授权已变化，请核对使用方式后重试。");}
    private void verify()throws Problem{
        if(!policy.current()||!expected.sameMapSource(policy.cached()))throw changed();
    }
    interface Meter { void before() throws Exception; }
    Meter meter;
    private byte[] fetch(String path,String... params)throws Exception{
        verify();
        if(!stopReason.isEmpty())throw new Problem(stopReason);
        if(meter!=null)meter.before();
        String operation=(path.startsWith("direction/")?"v5/":"v3/")+path;
        if(expected.mapShared){
            JSONObject fields=new JSONObject();
            for(int i=0;i<params.length;i+=2)if(!params[i+1].isEmpty())fields.put(params[i],params[i+1]);
            try{return policy.map(operation,fields);}
            catch(SyncTransport.Failure f){
                if(f.status==401||f.status==403||f.status==409||f.status==429)stopReason=f.getMessage();
                throw new Problem(f.getMessage());
            }
        }
        Uri.Builder url=Uri.parse("https://restapi.amap.com/"+operation).buildUpon();
        for(int i=0;i<params.length;i+=2)if(!params[i+1].isEmpty())url.appendQueryParameter(params[i],params[i+1]);
        HttpsURLConnection connection=(HttpsURLConnection)new URL(url.appendQueryParameter("key",key).build().toString()).openConnection();
        connection.setConnectTimeout(8000);connection.setReadTimeout(12000);
        connection.setUseCaches(false);connection.setInstanceFollowRedirects(false);
        try{
            if(connection.getResponseCode()!=200)throw new Problem("高德服务暂不可用，请检查网络和接口权限。");
            try(InputStream in=connection.getInputStream();ByteArrayOutputStream b=new ByteArrayOutputStream()){
                TripFiles.copy(in,b,2*1024*1024);verify();return b.toByteArray();
            }
        }finally{connection.disconnect();}
    }
    static String field(JSONObject o,String k){
        Object v=o.opt(k);return v instanceof String||v instanceof Number?v.toString():"";
    }
    static JSONObject parse(String text)throws Exception{
        JSONObject json=new JSONObject(text);
        if(!"1".equals(json.optString("status"))){
            String code=json.optString("infocode","");
            if(!code.matches("[0-9]{5}"))code="未知";
            throw new Problem("高德未接受查询（"+code+"）。请核对 Web 服务 Key、接口权限与配额。");
        }
        return json;
    }
    private JSONObject get(String path,String... params)throws Exception{
        String raw=new String(fetch(path,params),StandardCharsets.UTF_8);
        if(containsKey(raw))throw new IOException();
        return parse(raw);
    }
    private static JSONObject first(JSONObject r,String field)throws Exception{
        JSONArray a=r.optJSONArray(field);
        if(a==null||a.length()==0)throw new Problem("没有匹配的地区或天气，请尝试省、市、区县全称。");
        return a.getJSONObject(0);
    }
    JSONObject[] weather(String city)throws Exception{
        String code=city;
        if(!code.matches("[0-9]{6}")){
            JSONObject region=first(get("geocode/geo","address",city),"geocodes");
            code=field(region,"adcode");
        }
        if(!code.matches("[0-9]{6}"))throw new Problem("无法识别该地区，请填写国内城市或区县全称。");
        JSONObject live=first(get("weather/weatherInfo","city",code,"extensions","base"),"lives");
        JSONObject forecast=null;
        try{forecast=first(get("weather/weatherInfo","city",code,"extensions","all"),"forecasts");}catch(Exception unavailable){}
        return new JSONObject[]{live,forecast};
    }
    JSONArray places(String city,String keyword)throws Exception{
        JSONArray rows=get("place/text","city",city,"keywords",keyword,"extensions","base","offset","5","page","1").optJSONArray("pois");
        if(rows==null||rows.length()==0)throw new Problem("没有匹配地点，请换一个关键词或补充城市。");
        return rows;
    }
    static String coordinates(String value){
        if(!value.matches("-?[0-9]{1,3}(\\.[0-9]+)?,-?[0-9]{1,2}(\\.[0-9]+)?"))return "";
        String[] xy=value.split(",");
        double x=Double.parseDouble(xy[0]),y=Double.parseDouble(xy[1]);
        return Math.abs(x)>180||Math.abs(y)>90?"":String.format(Locale.US,"%.6f,%.6f",x,y);
    }
    JSONObject route(String from,String to,String city1,String city2,String mode)throws Exception{
        boolean bus=mode.equals("transit");
        if(!mode.matches("transit|walking|driving|bicycling|electrobike"))throw new Problem("不支持该交通方式");
        if(bus&&(city1.isEmpty()||city2.isEmpty()))throw new Problem("缺少公交城市编码");
        JSONObject data=get("direction/"+(bus?"transit/integrated":mode),"origin",from,"destination",to,"show_fields","cost",
            "city1",bus?city1:"","city2",bus?city2:"");
        return metrics(data,bus);
    }
    static JSONObject metrics(JSONObject data,boolean bus)throws Exception{
        JSONObject route=data.getJSONObject("route"),path=firstRoute(route,bus);
        JSONObject costs=path.optJSONObject("cost");
        int seconds=costs==null?path.optInt("duration",-1):costs.optInt("duration",-1);
        int distance=path.optInt("distance",-1);
        if(seconds<=0||distance<=0)throw new Problem("缺少距离或时间");
        JSONObject result=new JSONObject().put("meters",distance).put("minutes",(seconds+59L)/60L);
        if(!bus&&route.optDouble("taxi_cost",0)>0)result.put("taxiEstimate",route.optDouble("taxi_cost"));
        return result;
    }
    private static JSONObject firstRoute(JSONObject route,boolean bus)throws Problem{
        JSONArray a=route.optJSONArray(bus?"transits":"paths");
        if(a==null||a.length()==0||a.optJSONObject(0)==null)throw new Problem("未找到路线");
        return a.optJSONObject(0);
    }
    Bitmap overview(String markers)throws Exception{
        return bitmap(fetch("staticmap","size","800*620","markers",markers));
    }
    Bitmap preview(String pos)throws Exception{
        byte[] img=fetch("staticmap","location",pos,"zoom","15","size","680*400","markers","mid,,A:"+pos);
        return bitmap(img);
    }
    private Bitmap bitmap(byte[] img)throws Exception{
        BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;
        BitmapFactory.decodeByteArray(img,0,img.length,o);
        if(o.outWidth<1||o.outHeight<1||o.outWidth>1500||o.outHeight>1500)throw new Problem("地图预览不可用，可直接打开高德查看。");
        return BitmapFactory.decodeByteArray(img,0,img.length);
    }
}
