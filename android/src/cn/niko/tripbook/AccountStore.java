package cn.niko.tripbook;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.IOException;
import java.util.UUID;
import org.json.JSONObject;

/** Only used by SyncManager's serial worker. The account credential is
 * isolated from guest grants, device grants, backup files and web content. */
final class AccountStore {
    private final Context context;
    private final SharedPreferences profile;
    private final SyncLinks links;
    private String ownerSession;
    AccountStore(Context activity,SyncLinks links){
        this.context=activity.getApplicationContext();
        profile=context.getSharedPreferences("account.profile",Context.MODE_PRIVATE);
        this.links=links;
        ownerSession=session();
    }
    private SyncTransport api()throws Exception{return new SyncTransport(TripInvite.ORIGIN);}
    String name(){return profile.getString("username","原有账号");}
    boolean needsSetup(){return active()&&profile.getString("username","").isEmpty();}
    String device(){return profile.getString("device",links==null?"我的手机":links.deviceName());}
    String identity(){return profile.getString("account","");}
    String nickname(){return profile.getString("nickname",name());}
    String avatar(){return profile.getString("avatar","sea");}
    String profileId(){return profile.getString("profileId","");}
    boolean admin(){return "1".equals(profile.getString("admin","0"));}
    boolean expired(){
        try{return System.currentTimeMillis()>=Long.parseLong(profile.getString("expires",Long.toString(Long.MAX_VALUE)));}
        catch(NumberFormatException e){return true;}
    }
    boolean available(){
        return active()&&!identity().isEmpty()&&session().equals(ownerSession)&&!expired();
    }
    void verifyLocal()throws Exception{
        if(!active())return;
        String id=session();
        try{
            if(!available()||vault(id).read()==null)throw invalid();
        }catch(Exception bad){clear(id);throw invalid();}
    }
    private void updateProfile(JSONObject value)throws IOException{
        if(!active()||!session().equals(ownerSession))throw invalid();
        if(!value.has("profileId"))return;
        String nickname=value.optString("nickname",name()),avatar=value.optString("avatar","sea");
        if(!profile.edit().putString("profileId",value.optString("profileId",""))
            .putString("nickname",nickname).putString("avatar",avatar)
            .putString("admin",value.optBoolean("isAdmin")?"1":"0").commit())throw new IOException();
    }
    String saveProfile(String nickname,String avatar)throws Exception{
        updateProfile(request("auth/profile",new JSONObject().put("nickname",nickname).put("avatar",avatar)));
        return "个人资料已更新。";
    }
    JSONObject invite(String days,String uses)throws Exception{
        return request("auth/invite",new JSONObject().put("days",days).put("uses",uses));
    }
    JSONObject codes()throws Exception{return request("auth/invites",null);}
    JSONObject cancelCode(String id)throws Exception{return request("auth/cancel",new JSONObject().put("id",id));}
    String session(){return profile.getString("session","");}
    boolean active(){return !session().isEmpty();}
    void guard(JSONObject state)throws SyncTransport.Failure{
        if(!available())throw invalid();
        if(TripInvite.ORIGIN.equals(state.optString("origin"))&&!state.has("session"))
            throw new SyncTransport.Failure(0,"请将升级前的共享绑定当前账号后再同步。");
        if(state.has("session")&&(!session().equals(state.optString("session"))||!active()||
                !TripInvite.ORIGIN.equals(state.optString("origin"))))throw invalid();
    }
    private DeepSeekVault vault(String id){return new DeepSeekVault(context,id);}
    private SyncTransport.Failure invalid(){return new SyncTransport.Failure(401,"账号登录已失效，请重新登录。");}

    private static String issued(JSONObject result)throws Exception{
        String code=result.optString("recoveryCode","");
        if(!AccountInput.issued(code))throw new SyncTransport.Failure(0,"未收到完整恢复码。请核对登录状态，登录后可重新生成。");
        return code;
    }
    /** Persist only a vault reference and profile labels. The password and
     * recovery code never enter SharedPreferences or library backups. */
    String signIn(String username,String password,String device,String inviteCode)throws Exception{
        boolean create=inviteCode!=null;
        if(create&&!inviteCode.matches("[A-Z0-9]{20}"))throw new SyncTransport.Failure(400,"请填写 20 位注册邀请码。");
        if(active())throw new SyncTransport.Failure(0,"请先退出当前账号。");
        JSONObject response=api().account(create?"auth/register":"auth/login",null,
            new JSONObject().put("username",username).put("password",password).put("device",device).put("inviteCode",inviteCode));
        String token=response.getString("token"),name=response.getString("username");
        String id=UUID.randomUUID().toString(),code="";
        try{
            if(!AccountInput.username(name)||!name.equalsIgnoreCase(username)||!token.matches("[a-zA-Z0-9_-]{43}")||
                response.getString("account").isEmpty()||response.getLong("expires")<=0)throw new IOException();
            if(create)code=issued(response);
            vault(id).put(token);
            ownerSession=id;
            if(!profile.edit().clear().putString("session",id).putString("expires",response.getString("expires")).putString("username",name)
                    .putString("device",device).putString("account",response.getString("account")).commit())
                throw new IOException();
            updateProfile(response);
        }catch(Exception failure){
            profile.edit().clear().apply();
            try{vault(id).erase();}catch(Exception ignored){}
            try{api().account("auth/logout",token,null);}catch(Exception ignored){}
            throw failure;
        }
        return code;
    }
    String reset(String username,String recovery,String password)throws Exception{
        if(active())throw new SyncTransport.Failure(0,"请先退出当前账号。");
        return issued(api().account("auth/reset",null,new JSONObject().put("username",username)
            .put("recoveryCode",recovery).put("newPassword",password)));
    }
    String change(String current,String password)throws Exception{
        return issued(request("auth/change",new JSONObject().put("currentPassword",current).put("newPassword",password)));
    }
    String rotate(String current)throws Exception{
        return issued(request("auth/recovery",new JSONObject().put("currentPassword",current)));
    }
    String setup(String username,String password)throws Exception{
        if(!needsSetup())throw new SyncTransport.Failure(0,"请先核对原有账号的登录状态。");
        JSONObject result=request("auth/setup",new JSONObject().put("username",username).put("password",password));
        String name=result.getString("username");
        if(!name.equalsIgnoreCase(username)||!AccountInput.username(name))throw new IOException();
        if(!profile.edit().remove("email").putString("username",name).commit())throw new IOException();
        return issued(result);
    }
    private JSONObject request(String route,JSONObject data)throws Exception{
        String id=session();
        if(!available())throw invalid();
        try{
            return api().account(route,vault(id).read(),data);
        }catch(SyncTransport.Failure failure){
            if(failure.status==401&&(!route.equals("join")||failure.invalidAccount))clear(id);
            throw failure;
        }
    }
    // Remove credentials, not the last common snapshot. It is needed for a
    // three-way merge when this account subsequently signs in again.
    private void clear(String id)throws Exception{
        if(id.isEmpty()||!id.equals(ownerSession)||!id.equals(session()))return;
        if(!profile.edit().clear().commit())throw new IOException();
        try{vault(id).erase();}finally{
            if(links!=null)for(JSONObject m:links.list())if(id.equals(m.optString("session")))links.retire(m.getString("uid"));
        }
    }
    String logout(boolean localOnly)throws Exception{
        String id=session();
        if(!localOnly)request("auth/logout",null);
        clear(id);
        return localOnly?"本机登录和账号授权已清除，请用其他设备撤销该会话。":"已退出账号，本机旅行已保留。";
    }
    JSONObject me()throws Exception{
        JSONObject result=request("auth/me",null);
        if(!identity().equals(result.getString("account"))){clear(ownerSession);throw invalid();}
        updateProfile(result);
        if(result.has("expires"))profile.edit().putString("expires",result.getString("expires")).apply();
        if(needsSetup()&&!result.optBoolean("needsSetup")&&!result.isNull("username")){
            String user=result.getString("username");
            if(!AccountInput.username(user)||!profile.edit().remove("email").putString("username",user).commit())
                throw new IOException();
        }
        return result;
    }
    JSONObject revoke(String id)throws Exception{return request("auth/revoke",new JSONObject().put("id",id));}
    JSONObject list()throws Exception{return request("cloud/list",null);}
    JSONObject delete(String id)throws Exception{return request("cloud/delete",new JSONObject().put("id",id));}
    String read(String id,SyncSession.Engine engine)throws Exception{
        JSONObject result=request("cloud/read",new JSONObject().put("id",id));
        engine.call("apply","","",SyncSession.projection(result),false);
        return "已恢复为独立副本。原旅行及同步状态保持不变。";
    }
    private static String snapshot(SyncSession.Engine engine,String id)throws Exception{
        String trip=engine.call("snapshot",id);
        if(trip.getBytes("UTF-8").length>SyncTransport.MAX_TRIP)throw SyncTransport.error(413,"trip");
        engine.check();
        return trip;
    }
    String backup(String local,SyncSession.Engine engine)throws Exception{
        String raw=snapshot(engine,local);
        request("cloud/backup",new JSONObject().put("trip",new JSONObject(raw)));
        return "已手动备份当前版本。";
    }
    static boolean allowed(JSONObject m){
        return TripInvite.ORIGIN.equals(m.optString("origin"))&&m.optBoolean("valid")&&!m.optBoolean("revoked");
    }
    String bind(String uid)throws Exception{
        JSONObject m=links.load(uid);
        if(!allowed(m)||m.has("session"))throw new SyncTransport.Failure(0,"请先核对这趟旅行的账号关联。");
        String token=links.token(uid);
        JSONObject result=request("cloud/bind",new JSONObject().put("token",token));
        if(!m.getString("room").equals(result.getString("room"))||m.getBoolean("owner")!=result.getBoolean("owner"))
            throw new IOException();
        // Keep the last *synced* role until the next pull. If the owner
        // promoted a viewer just before binding, that pull must archive
        // any pending viewer-only edits instead of silently uploading them.
        SyncSession.role(result);
        m.put("session",session());
        links.save(m,false);
        return "已绑定当前账号，可在其他设备恢复。";
    }
    String detach(JSONObject m)throws Exception{
        if(!available()||!m.has("session")||!TripInvite.ORIGIN.equals(m.optString("origin")))throw invalid();
        String uid=m.getString("uid");
        if(!session().equals(m.optString("session"))){
            links.forget(uid);
            return "已解除原登录的同步，本机副本保留。";
        }
        try{request("cloud/detach",new JSONObject().put("token",links.token(uid)));}
        catch(SyncTransport.Failure failure){if(failure.status!=403)throw failure;}
        links.forget(uid);
        return "已解除这台设备的同步，云端旅行与本机副本均已保留。";
    }
    JSONObject create(String local,String device,SyncSession.Engine engine)throws Exception{
        for(JSONObject m:links.list())if(local.equals(m.optString("id"))&&m.optBoolean("valid"))
            throw new SyncTransport.Failure(0,"这趟旅行正在共享，请选择绑定已有共享。");
        String raw=snapshot(engine,local);
        JSONObject result=request("cloud/create",new JSONObject().put("device",device).put("trip",new JSONObject(raw)));
        return adopt(result,device,local,raw,engine);
    }
    JSONObject join(String invite,String device,SyncSession.Engine engine)throws Exception{
        if(!invite.matches("[a-zA-Z0-9_-]{22}"))throw new SyncTransport.Failure(0,"请核对一次性旅行邀请码。");
        engine.check();
        JSONObject result=request("join",new JSONObject().put("invite",invite).put("device",device));
        return adopt(result,device,"","",engine);
    }
    // A new session needs a new device token. Never adopt the server snapshot
    // here: it would overwrite offline edits or create a duplicate trip.
    void renew(JSONObject m)throws Exception{
        if(!m.has("session")||session().equals(m.optString("session"))||!allowed(m))return;
        JSONObject result;
        try{result=request("cloud/restore",new JSONObject().put("room",m.getString("room")).put("device",device()));}
        catch(SyncTransport.Failure unavailable){
            if(unavailable.status==404)links.hold(m.getString("uid"),true);
            throw unavailable;
        }
        String token=result.getString("token");
        if(!m.getString("room").equals(result.getString("room"))||m.getBoolean("owner")!=result.getBoolean("owner")||
           !token.matches("[a-zA-Z0-9_-]{32,128}"))throw new IOException();
        SyncSession.role(result);
        String uid=m.getString("uid");
        JSONObject saved=links.load(uid);
        links.reauthorize(uid,token);
        links.save(saved.put("session",session()),false);
        m.put("session",session());
    }
    String restore(String room,SyncSession.Engine engine)throws Exception{
        for(JSONObject m:links.list())if(allowed(m)&&room.equals(m.optString("room")))
            throw new SyncTransport.Failure(0,"这趟旅行已在本机同步，不用重复恢复。");
        engine.check();
        String device=device();
        JSONObject result=request("cloud/restore",new JSONObject().put("room",room).put("device",device));
        if(!room.equals(result.getString("room")))throw new IOException();
        adopt(result,device,"","",engine);
        return "已恢复到旅行库，后续将在前台自动同步。";
    }
    private JSONObject adopt(JSONObject reply,String device,String local,String raw,SyncSession.Engine engine)throws Exception{
        try{
            JSONObject state=SyncSession.adopt(api(),device,local,raw,reply,engine);
            state.put("session",session());
            links.register(state);
            return state;
        }catch(Exception failure){
            // Detach only this new device. /leave would destroy an owner's room.
            try{request("cloud/detach",new JSONObject().put("token",reply.getString("token")));}
            catch(Exception ignored){}
            throw failure;
        }
    }
}
