package cn.niko.tripbook;

import android.content.Context;
import java.util.ArrayList;
import java.util.HashSet;
import org.json.JSONArray;
import org.json.JSONObject;

/** Two independent, session-bound grants. Never cache credentials, raw reply
 * fields, a roster, user totals or untrusted text in SharedPreferences. */
final class AiPolicy {
    static final class Usage {
        final long todayDeepseek,todayAmap,deepseek,amap,weather,places,lbs,tokens;
        final int dailyDeepseek,dailyAmap,threshold,monthlyDeepseek,weatherLimit,placesLimit,lbsLimit;
        final String day,month,warnings;
        Usage(JSONObject data){
            JSONObject counts=data.optJSONObject("usage"),limits=data.optJSONObject("limits");
            if(counts==null)counts=new JSONObject();
            if(limits==null)limits=new JSONObject();
            day=counts.optString("day","");month=counts.optString("month","");
            todayDeepseek=counts.optLong("todayDeepseek");todayAmap=counts.optLong("todayAmap");
            deepseek=counts.optLong("deepseek");amap=counts.optLong("amap");
            weather=counts.optLong("weather");places=counts.optLong("places");
            lbs=counts.optLong("lbs");tokens=counts.optLong("tokens");
            dailyDeepseek=limits.optInt("deepseek");dailyAmap=limits.optInt("amap");threshold=limits.optInt("threshold",80);
            monthlyDeepseek=limits.optInt("monthlyDeepseek");weatherLimit=limits.optInt("weather");
            placesLimit=limits.optInt("places");lbsLimit=limits.optInt("lbs");
            StringBuilder alerts=new StringBuilder();
            JSONArray list=data.optJSONArray("warnings");
            if(list!=null)for(int i=0;i<list.length()&&i<8;i++){
                String line=list.optString(i,"").trim();
                if(line.isEmpty()||line.length()>160||line.matches("(?s).*[a-zA-Z0-9_-]{28,}.*"))continue;
                if(alerts.length()>0)alerts.append('\n');
                alerts.append(line);
            }
            warnings=alerts.toString();
        }
    }
    static final class State {
        final boolean known,shared,ready,legacy,unified,mapShared,mapReady;
        final String revision;
        final Usage usage;
        private State(boolean known,boolean shared,boolean ready,boolean legacy,String revision,
                      boolean unified,boolean mapShared,boolean mapReady,Usage usage){
            this.known=known;this.shared=shared;this.ready=ready;this.legacy=legacy;this.revision=revision;
            this.unified=unified;this.mapShared=mapShared;this.mapReady=mapReady;this.usage=usage;
        }
        boolean sameMapSource(State other){return mapShared==other.mapShared&&mapReady==other.mapReady;}
        String mapLabel(){return mapShared?(mapReady?"管理员提供":"共享未就绪"):"自行配置";}
    }
    static final class Route {
        final State state;
        final String origin,bearer;
        private Route(State state,String origin,String bearer){
            this.state=state;this.origin=origin;this.bearer=bearer;
        }
    }
    static final class User {
        final String profileId,username,nickname;
        final boolean shared,mapShared;
        final Usage usage;
        private User(JSONObject row,boolean unified)throws Exception{
            profileId=row.getString("profileId");
            if(!profileId.matches("[1-9][0-9]{0,18}"))throw malformed();
            username=row.optString("username","");
            nickname=row.optString("nickname","");
            shared=shared(row,"mode");
            mapShared=unified&&shared(row,"mapMode");
            usage=unified?new Usage(row):null;
        }
    }
    static final class Users {
        final String revision;
        final boolean configured,unified,mapConfigured;
        final Usage usage;
        final ArrayList<User> list=new ArrayList<>();
        private Users(JSONObject data)throws Exception{
            revision=revision(data);
            configured=flag(data,"configured");
            unified=data.has("mapConfigured");
            mapConfigured=unified&&flag(data,"mapConfigured");
            usage=unified?new Usage(data):null;
            JSONArray items=data.getJSONArray("users");
            HashSet<String> seen=new HashSet<>();
            for(int i=0;i<items.length();i++){
                User user=new User(items.getJSONObject(i),unified);
                if(!seen.add(user.profileId))throw malformed();
                list.add(user);
            }
        }
    }

    private static final State UNKNOWN=new State(false,false,false,false,"",false,false,false,null);
    private static final State LEGACY=new State(true,false,false,true,"",false,false,false,null);
    // Serialize refreshes and administration on worker threads so an older
    // network response cannot replace a policy returned by a later change.
    private static final Object NETWORK=new Object();
    private final AccountStore account;
    private final String session,identity;
    private AiPolicy(Context context){
        account=new AccountStore(context,null);
        session=account.session();identity=account.identity();
    }
    static AiPolicy forSession(Context context){return new AiPolicy(context);}
    boolean current(){
        return account.available()&&account.approved()&&!account.needsSetup()
            &&session.equals(account.session())&&identity.equals(account.identity());
    }
    private void requireCurrent()throws SyncTransport.Failure{
        if(!current())throw new SyncTransport.Failure(401,"账号已切换或登录已失效，请重新打开。");
    }
    private static SyncTransport.Failure malformed(){
        return new SyncTransport.Failure(0,"API 设置返回异常，请核对服务器版本。");
    }
    private static boolean flag(JSONObject data,String field)throws Exception{
        if(!(data.opt(field) instanceof Boolean))throw malformed();
        return data.getBoolean(field);
    }
    private static boolean shared(JSONObject data,String field)throws Exception{
        String mode=data.optString(field,"");
        if(!mode.equals("personal")&&!mode.equals("shared"))throw malformed();
        return mode.equals("shared");
    }
    private static String revision(JSONObject data)throws Exception{
        String version=data.getString("revision");
        if(!version.matches("[A-Za-z0-9_-]{22}"))throw malformed();
        return version;
    }
    private static State parse(JSONObject data)throws Exception{
        boolean shared=shared(data,"mode"),ready=flag(data,"ready");
        boolean unified=data.has("mapMode"),mapShared=unified&&shared(data,"mapMode");
        boolean mapReady=unified&&flag(data,"mapReady");
        if((!shared&&ready)||(!mapShared&&mapReady)||(!unified&&data.has("mapReady")))throw malformed();
        return new State(true,shared,ready,false,revision(data),unified,mapShared,mapReady,
            unified&&data.has("usage")?new Usage(data):null);
    }
    State cached(){
        if(!current())return UNKNOWN;
        String label=account.aiCache();
        if("legacy".equals(label))return LEGACY;
        if(!label.isEmpty())try{return parse(new JSONObject(label));}catch(Exception ignored){}
        return UNKNOWN;
    }
    private void remember(State state)throws Exception{
        requireCurrent();
        JSONObject info=new JSONObject().put("mode",state.shared?"shared":"personal")
            .put("ready",state.ready).put("revision",state.revision);
        if(state.unified)info.put("mapMode",state.mapShared?"shared":"personal").put("mapReady",state.mapReady);
        account.cacheAi(state.legacy?"legacy":info.toString());
    }
    private JSONObject send(String action,String token,JSONObject data)throws Exception{
        requireCurrent();
        try{
            JSONObject result=SyncTransport.forAccount(account.origin).account(action,token,data);
            requireCurrent();
            return result;
        }catch(SyncTransport.Failure failure){
            if(failure.status==401&&current())account.cacheAi("");
            throw failure;
        }
    }
    private State load(String token)throws Exception{
        State state;
        try{state=parse(send("ai/policy",token,null));}
        catch(SyncTransport.Failure failure){
            if(failure.status!=404)throw failure;
            state=LEGACY;
        }
        remember(state);
        return state;
    }
    State refresh()throws Exception{
        synchronized(NETWORK){requireCurrent();return load(account.aiToken());}
    }
    Route route()throws Exception{
        synchronized(NETWORK){
            requireCurrent();
            String token=account.aiToken();
            State state=load(token);
            requireCurrent();
            boolean relay=state.shared&&state.ready;
            return new Route(state,relay?account.origin:"",relay?token:"");
        }
    }
    // Only the map transport may use this separate route. A shared DeepSeek
    // grant cannot authorize a map call (or vice versa).
    byte[] map(String path,JSONObject params)throws Exception{
        requireCurrent();
        State now=cached();
        if(!now.mapShared||!now.mapReady)throw SyncTransport.error(403,"ai/amap");
        String token=account.aiToken();
        requireCurrent();
        byte[] result=SyncTransport.forAccount(account.origin).map(token,path,params);
        requireCurrent();
        if(!cached().mapReady)throw SyncTransport.error(403,"ai/amap");
        if(!path.equals("v3/staticmap")&&new String(result,java.nio.charset.StandardCharsets.UTF_8).contains(token))
            throw malformed();
        return result;
    }
    Users users()throws Exception{return administer(null);}
    Users assign(String profileId,boolean shared,String revision)throws Exception{
        return update(profileId,revision,shared,null,null,null);
    }
    Users update(String profileId,String revision,Boolean ai,Boolean map,Integer aiDaily,Integer mapDaily)throws Exception{
        if(!profileId.matches("[1-9][0-9]{0,18}")||!revision.matches("[A-Za-z0-9_-]{22}"))throw malformed();
        JSONObject change=new JSONObject().put("profileId",profileId).put("revision",revision);
        if(ai!=null)change.put("mode",ai?"shared":"personal");
        if(map!=null)change.put("mapMode",map?"shared":"personal");
        if(aiDaily!=null||mapDaily!=null){
            if(aiDaily==null||mapDaily==null||aiDaily<0||mapDaily<0||aiDaily>1000000||mapDaily>1000000)throw malformed();
            change.put("limits",new JSONObject().put("deepseek",aiDaily).put("amap",mapDaily));
        }
        if(change.length()==2)throw malformed();
        return administer(change);
    }
    private Users administer(JSONObject assignment)throws Exception{
        synchronized(NETWORK){
            requireCurrent();
            if(!account.admin())throw SyncTransport.error(403,"ai/users");
            Users users=new Users(send(assignment==null?"ai/users":"ai/assign",account.aiToken(),assignment));
            if(assignment!=null){
                User applied=null;
                for(User user:users.list)if(user.profileId.equals(assignment.getString("profileId")))applied=user;
                if(applied==null||assignment.has("mode")&&applied.shared!=shared(assignment,"mode")
                    ||assignment.has("mapMode")&&(!users.unified||applied.mapShared!=shared(assignment,"mapMode")))throw malformed();
                JSONObject limits=assignment.optJSONObject("limits");
                if(limits!=null&&(applied.usage==null||applied.usage.dailyDeepseek!=limits.getInt("deepseek")
                    ||applied.usage.dailyAmap!=limits.getInt("amap")))throw malformed();
            }
            for(User user:users.list)if(account.profileId().equals(user.profileId)){
                remember(new State(true,user.shared,user.shared&&users.configured,false,users.revision,
                    users.unified,user.mapShared,user.mapShared&&users.mapConfigured,user.usage));
                return users;
            }
            throw malformed();
        }
    }
}
