package cn.niko.tripbook;

import android.content.Context;
import java.util.ArrayList;
import java.util.HashSet;
import org.json.JSONArray;
import org.json.JSONObject;

/** An AI source is an account setting, independent of trip sync or travel ownership.
 * Only the source, availability and revision can survive process recreation.
 * The relay session credential lives in a single native request, never in State. */
final class AiPolicy {
    static final class State {
        final boolean known,shared,ready,legacy;
        final String revision;
        private State(boolean known,boolean shared,boolean ready,boolean legacy,String revision){
            this.known=known;this.shared=shared;this.ready=ready;this.legacy=legacy;this.revision=revision;
        }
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
        final boolean shared;
        private User(JSONObject row)throws Exception{
            profileId=row.getString("profileId");
            if(!profileId.matches("[1-9][0-9]{0,18}"))throw malformed();
            username=row.optString("username","");
            nickname=row.optString("nickname","");
            shared=shared(row);
        }
    }
    static final class Users {
        final String revision;
        final boolean configured;
        final ArrayList<User> list=new ArrayList<>();
        private Users(JSONObject data)throws Exception{
            revision=revision(data);
            if(!(data.opt("configured") instanceof Boolean))throw malformed();
            configured=data.getBoolean("configured");
            JSONArray items=data.getJSONArray("users");
            HashSet<String> seen=new HashSet<>();
            for(int i=0;i<items.length();i++){
                User user=new User(items.getJSONObject(i));
                if(!seen.add(user.profileId))throw malformed();
                list.add(user);
            }
        }
    }

    private static final State UNKNOWN=new State(false,false,false,false,"");
    private static final State LEGACY=new State(true,false,false,true,"");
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
        return new SyncTransport.Failure(0,"AI 设置返回异常，请核对服务器版本。");
    }
    private static boolean shared(JSONObject data)throws Exception{
        String mode=data.getString("mode");
        if(!mode.equals("personal")&&!mode.equals("shared"))throw malformed();
        return mode.equals("shared");
    }
    private static String revision(JSONObject data)throws Exception{
        String version=data.getString("revision");
        if(!version.matches("[A-Za-z0-9_-]{22}"))throw malformed();
        return version;
    }
    private static State parse(JSONObject data)throws Exception{
        boolean shared=shared(data);
        if(!(data.opt("ready") instanceof Boolean))throw malformed();
        boolean ready=data.getBoolean("ready");
        if(!shared&&ready)throw malformed();
        return new State(true,shared,ready,false,revision(data));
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
        account.cacheAi(state.legacy?"legacy":new JSONObject()
            .put("mode",state.shared?"shared":"personal").put("ready",state.ready)
            .put("revision",state.revision).toString());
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
    Users users()throws Exception{return administer(null);}
    Users assign(String profileId,boolean shared,String revision)throws Exception{
        if(!profileId.matches("[1-9][0-9]{0,18}")||!revision.matches("[A-Za-z0-9_-]{22}"))throw malformed();
        return administer(new JSONObject().put("profileId",profileId)
            .put("mode",shared?"shared":"personal").put("revision",revision));
    }
    private Users administer(JSONObject assignment)throws Exception{
        synchronized(NETWORK){
            requireCurrent();
            if(!account.admin())throw SyncTransport.error(403,"ai/users");
            Users users=new Users(send(assignment==null?"ai/users":"ai/assign",account.aiToken(),assignment));
            if(assignment!=null){
                User applied=null;
                for(User user:users.list)if(user.profileId.equals(assignment.getString("profileId")))applied=user;
                if(applied==null||applied.shared!=shared(assignment))throw malformed();
            }
            for(User user:users.list)if(account.profileId().equals(user.profileId)){
                remember(new State(true,user.shared,user.shared&&users.configured,false,users.revision));
                return users;
            }
            throw malformed();
        }
    }
}
