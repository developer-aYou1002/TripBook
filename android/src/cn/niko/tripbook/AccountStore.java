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
    AccountStore(Context activity,SyncLinks links){
        this.context=activity.getApplicationContext();
        profile=context.getSharedPreferences("account.profile",Context.MODE_PRIVATE);
        this.links=links;
    }
    private SyncTransport api()throws Exception{return new SyncTransport(TripInvite.ORIGIN);}
    String email(){return profile.getString("email","");}
    String device(){return profile.getString("device",links.deviceName());}
    String session(){return profile.getString("session","");}
    boolean active(){return !session().isEmpty();}
    void guard(JSONObject state)throws SyncTransport.Failure{
        if(state.has("session")&&(!session().equals(state.optString("session"))||!active()||
                !TripInvite.ORIGIN.equals(state.optString("origin"))))throw invalid();
    }
    private DeepSeekVault vault(String id){return new DeepSeekVault(context,id);}
    private SyncTransport.Failure invalid(){return new SyncTransport.Failure(401,"账号登录已失效，请重新登录。");}

    boolean send(String email)throws Exception{
        if(active())throw new SyncTransport.Failure(0,"请先退出当前账号。");
        return api().account("auth/send",null,new JSONObject().put("email",email)).getBoolean("ok");
    }
    String verify(String email,String code,String device)throws Exception{
        if(active())throw new SyncTransport.Failure(0,"请先退出当前账号。");
        JSONObject response=api().account("auth/verify",null,
            new JSONObject().put("email",email).put("code",code).put("device",device));
        String token=response.getString("token"),address=response.getString("email");
        String id=UUID.randomUUID().toString();
        try{
            if(!address.equalsIgnoreCase(email)||!token.matches("[a-zA-Z0-9_-]{43}")||
                response.getString("account").isEmpty()||response.getLong("expires")<=0)throw new IOException();
            vault(id).put(token);
            if(!profile.edit().putString("session",id).putString("email",address)
                    .putString("device",device).putString("account",response.getString("account")).commit())
                throw new IOException();
        }catch(Exception failure){
            profile.edit().clear().apply();
            try{vault(id).erase();}catch(Exception ignored){}
            try{api().account("auth/logout",token,null);}catch(Exception ignored){}
            throw failure;
        }
        return address;
    }
    private JSONObject request(String route,JSONObject data)throws Exception{
        String id=session();
        if(id.isEmpty())throw invalid();
        try{
            return api().account(route,vault(id).read(),data);
        }catch(SyncTransport.Failure failure){
            if(failure.status==401)clear(id);
            throw failure;
        }
    }
    // Deleting only the account profile would leave the session's trip tokens
    // available after a user switch. Remove those links first, but never
    // touch the planner's local records, independent guest links or backups.
    private void clear(String id)throws Exception{
        if(id.isEmpty()||!id.equals(session()))return;
        for(JSONObject m:links.list())if(id.equals(m.optString("session")))links.forget(m.getString("uid"));
        vault(id).erase();
        if(!profile.edit().clear().commit())throw new IOException();
    }
    String logout(boolean localOnly)throws Exception{
        String id=session();
        if(!localOnly)request("auth/logout",null);
        clear(id);
        return localOnly?"本机登录和账号授权已清除，请用其他设备撤销该会话。":"已退出账号，本机旅行已保留。";
    }
    JSONObject me()throws Exception{
        JSONObject result=request("auth/me",null);
        if(!profile.getString("account","").equals(result.getString("account")))throw invalid();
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
        if(!active()||!session().equals(m.optString("session"))||!TripInvite.ORIGIN.equals(m.optString("origin")))
            throw invalid();
        String uid=m.getString("uid");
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
