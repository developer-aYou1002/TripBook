package cn.niko.tripbook;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.IOException;

/** One shared travel on this device. All methods run on a single worker. */
final class SyncSession {
    static final String VIEWER_IDLE="仅接收同行更新，本机修改不会上传";
    interface Engine {
        // Calls the offline engine. Only travel fields cross this boundary.
        String call(String method, Object... args) throws Exception;
        void check() throws Exception;
    }
    static final class Conflict extends IOException {
        final String id, local, remote;
        final long revision;
        final JSONArray fields;
        final boolean partial;
        Conflict(String id,String local,String remote,long revision,JSONObject plan,boolean partial){
            super(plan.optString("summary","同一处内容出现不同修改"));
            this.id=id;this.local=local;this.remote=remote;this.revision=revision;
            fields=plan.optJSONArray("conflicts");this.partial=partial;
        }
    }
    final SyncTransport api;
    final String token,id;
    final Engine engine;
    private final JSONObject state;
    SyncSession(JSONObject data,String deviceToken,Engine js)throws Exception{
        this(data,deviceToken,js,new SyncTransport(data.getString("origin")));
    }
    SyncSession(JSONObject data,String deviceToken,Engine js,SyncTransport service)throws Exception{
        state=data; id=data.getString("id"); token=deviceToken;
        if(!service.origin.equals(data.getString("origin")))throw new IOException();
        api=service;engine=js;
    }
    private static void revision(long n)throws Exception{
        if(n<1)throw new SyncTransport.Failure(0,"服务器返回了无效版本号。");
    }
    static String projection(JSONObject result)throws Exception{
        String raw=result.getJSONObject("trip").toString();
        if(raw.getBytes("UTF-8").length>SyncTransport.MAX_TRIP)throw SyncTransport.error(413,"trip");
        return raw;
    }
    static JSONObject link(SyncTransport api,String device,String localId,String code,Engine js)throws Exception{
        boolean owner=!localId.isEmpty();
        if(device.isEmpty()||device.length()>64)throw new SyncTransport.Failure(0,"设备名需要 1 至 64 个字。");
        api.health();
        String value=owner?js.call("snapshot",localId):"";
        js.check();
        JSONObject reply=owner?api.create(code,device,value):api.join(code,device);
        String token=reply.getString("token");
        try{
            if(reply.getBoolean("owner")!=owner)throw new IOException();
            return adopt(api,device,localId,value,reply,js);
        }catch(Exception failure){
            // A failed join must not leave a usable guest credential on the server.
            if(!owner&&validToken(token))try{api.manage(token,"leave",null);}catch(Exception ignored){}
            throw failure;
        }
    }
    // A restored room can be owned by this account. Callers must never
    // roll back an unsuccessful restore by deleting the original room.
    static JSONObject adopt(SyncTransport api,String device,String localId,String value,JSONObject reply,Engine js)throws Exception{
        long rev=reply.getLong("revision");revision(rev);
        String token=reply.getString("token"),room=reply.getString("room");
        boolean owner=reply.getBoolean("owner");
        String role=role(reply);
        if(!validToken(token)||room.isEmpty()||(!localId.isEmpty()&&!owner))throw new IOException();
        if(localId.isEmpty()){
            JSONObject result=new JSONObject(js.call("apply","","",projection(reply),false));
            localId=result.getString("id");value=result.getString("snapshot");
        }
        return new JSONObject().put("id",localId).put("title",new JSONObject(value).getString("title"))
                .put("origin",api.origin).put("room",room).put("owner",owner).put("role",role)
                .put("device",device).put("revision",rev).put("base",value)
                .put("time",System.currentTimeMillis()).put("token",token);
    }
    static String role(JSONObject data)throws IOException{
        boolean owner=data.optBoolean("owner");
        String role=data.optString("role",owner?"owner":"editor");
        if(owner?!"owner".equals(role):!("viewer".equals(role)||"editor".equals(role)))throw new IOException();
        return role;
    }
    private static boolean validToken(String t){return t.matches("[a-zA-Z0-9_-]{32,128}");}
    private void accept(long revision,String text)throws Exception{
        state.remove("partialRevision");
        state.put("base",text).put("title",new JSONObject(text).getString("title"))
            .put("revision",revision).put("time",System.currentTimeMillis());
    }
    String sync()throws Exception{
        engine.check();
        long revision=state.getLong("revision");
        String previous=role(state);
        JSONObject remote=api.fetch(token,revision,previous);
        String base=state.getString("base");
        // A partially merged ledger advances the server, but the other fields
        // still need a comparison against the older common revision.
        if(state.has("partialRevision")&&(remote==null||remote.getLong("revision")<state.getLong("partialRevision")))
            throw new SyncTransport.Failure(0,"服务器版本回退，请先核对账本与备份。");
        if(remote==null){
            if(previous.equals("viewer"))return VIEWER_IDLE;
            String local=engine.call("snapshot",id);
            if(local.equals(base))return "双方已同步";
            engine.check();
            accept(api.push(token,revision,local),local);
            return "已上传本机修改";
        }
        long latest=remote.getLong("revision");revision(latest);
        String current=remote.optString("role",previous);
        if(!current.equals(previous)&&(previous.equals("owner")||!current.matches("editor|viewer")))throw new IOException();
        if(latest<revision||(latest==revision&&current.equals(previous)))throw new SyncTransport.Failure(0,"服务器版本回退，已停止覆盖。请核对备份。");
        String incoming=projection(remote);
        if(current.equals("viewer")||previous.equals("viewer")){
            // A permission change can arrive at the same revision. Never
            // publish edits made as a viewer, even after a promotion.
            String local=engine.call("snapshot",id);
            boolean archive=!local.equals(base);
            // Photos stay on the phone and do not affect the snapshot. If
            // the owner removed their stop, the planner detects an orphaned
            // photo. Archive the full original before accepting that removal.
            if(!archive&&!local.equals(incoming)){
                JSONObject check=new JSONObject(engine.call("plan",id,base,incoming));
                archive="conflict".equals(check.getString("status"));
            }
            String saved=new JSONObject(engine.call("apply",id,local,incoming,archive)).getString("snapshot");
            accept(latest,saved);
            state.put("role",current);
            String status=current.equals("viewer")?"已接收只读版本":"已恢复编辑权限";
            return archive?status+"，本机修改已存入归档副本":status;
        }
        JSONObject plan=new JSONObject(engine.call("plan",id,base,incoming));
        String status=plan.getString("status"),local=plan.getString("local");
        if(status.equals("conflict")){
            JSONObject part=plan.optJSONObject("partial");
            boolean progress=false;
            if(part!=null){
                String upload=part.getString("upload"),download=part.getString("download");
                String next=part.getString("base");
                progress=!upload.isEmpty()||!download.isEmpty()||!next.equals(base);
                if(!upload.isEmpty()){
                    engine.check();
                    latest=api.push(token,latest,upload);
                }
                if(!download.isEmpty())engine.call("apply",id,local,download,false);
                // Keep the old revision so GET never returns 204 while a field
                // still conflicts. Save this hybrid base only after both writes.
                if(progress)state.put("base",next).put("partialRevision",latest);
            }
            throw new Conflict(id,local,incoming,latest,plan,progress);
        }
        String merged=plan.getString("merged");
        if(status.equals("merge")||status.equals("push")){
            engine.check();
            latest=api.push(token,latest,merged);
        }else if(!status.equals("same")&&!status.equals("pull"))throw new IOException();
        if(!merged.equals(local)){
            // Apply uses a second local compare-and-set. If another edit intervened, keep
            // the previous baseline so the next pass sees *both* unsynchronized edits.
            merged=new JSONObject(engine.call("apply",id,local,merged,false)).getString("snapshot");
        }
        accept(latest,merged);
        return status.equals("merge")?"已合并双方修改":status.equals("same")?"双方已同步":status.equals("push")?"已上传本机修改":"已收到同行人的修改";
    }
    private void recheck(Conflict c)throws Exception{
        if(c.partial||!id.equals(c.id)||!c.local.equals(engine.call("snapshot",id)))
            throw new SyncTransport.Failure(0,"本机内容已变化，请重新同步后选择。");
        if("viewer".equals(role(state))||api.fetch(token,c.revision,role(state))!=null)
            throw SyncTransport.error(409,"trip");
    }
    void resolveFields(Conflict c,JSONObject choices)throws Exception{
        recheck(c);
        if(c.fields==null||c.fields.length()==0||choices.length()!=c.fields.length())throw new IOException();
        for(int i=0;i<c.fields.length();i++){
            String v=choices.optString(c.fields.getJSONObject(i).getString("key"));
            if(!"local".equals(v)&&!"remote".equals(v))throw new IOException();
        }
        decide(c,choices,true);
    }
    private void decide(Conflict c,JSONObject choices,boolean archiveLocal)throws Exception{
        // Resolve against fresh data, never an editable text value supplied by the UI.
        JSONObject plan=new JSONObject(engine.call("plan",id,state.getString("base"),c.remote,choices.toString()));
        if(!c.local.equals(plan.getString("local")))throw new SyncTransport.Failure(0,"本机记录有变化，请重新核对。");
        String status=plan.getString("status");
        if(!status.matches("merge|push|pull|same"))
            throw new SyncTransport.Failure(0,"选择的内容无法合并，请更改选择或使用整趟版本。");
        String merged=plan.getString("merged");
        long latest=c.revision;
        if(status.equals("merge")||status.equals("push")){
            engine.call("apply","","",c.remote,true);
            if(!c.local.equals(engine.call("snapshot",id)))
                throw new SyncTransport.Failure(0,"本机内容已变化，请重新核对。");
            engine.check();
            latest=api.push(token,latest,merged);
        }
        if(!merged.equals(c.local))
            merged=new JSONObject(engine.call("apply",id,c.local,merged,archiveLocal)).getString("snapshot");
        accept(latest,merged);
    }
    void resolve(Conflict c,boolean useLocal)throws Exception{
        recheck(c);
        JSONObject local=new JSONObject(c.local),remote=new JSONObject(c.remote);
        if(useLocal&&(local.has("journal")||remote.has("journal")||local.has("planLock")||remote.has("planLock"))){
            // An older snapshot can be missing the peer's newer journal or
            // shared choice. Resolve through the engine before sending it.
            decide(c,new JSONObject().put("whole","local"),false);
        }else if(useLocal){
            // Keep the displaced server version as an independent travel before publishing.
            engine.call("apply","","",c.remote,true);
            if(!c.local.equals(engine.call("snapshot",id)))
                throw new SyncTransport.Failure(0,"本机内容已变化，请重新同步后选择。");
            engine.check();
            accept(api.push(token,c.revision,c.local),c.local);
        }else{
            String result=engine.call("apply",id,c.local,c.remote,true);
            accept(c.revision,new JSONObject(result).getString("snapshot"));
        }
    }
}
