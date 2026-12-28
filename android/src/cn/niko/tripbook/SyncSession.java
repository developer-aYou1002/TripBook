package cn.niko.tripbook;

import org.json.JSONObject;
import java.io.IOException;

/** One shared travel on this device. All methods run on a single worker. */
final class SyncSession {
    interface Engine {
        // Calls the offline engine. Only travel fields cross this boundary.
        String call(String method, Object... args) throws Exception;
        void check() throws Exception;
    }
    static final class Conflict extends IOException {
        final String id, local, remote;
        final long revision;
        Conflict(String id,String local,String remote,long revision,String summary){
            super(summary); this.id=id; this.local=local; this.remote=remote; this.revision=revision;
        }
    }
    final SyncTransport api;
    final String token,id;
    final Engine engine;
    private final JSONObject state;
    SyncSession(JSONObject data,String deviceToken,Engine js)throws Exception{
        state=data; id=data.getString("id"); token=deviceToken;
        api=new SyncTransport(data.getString("origin"));engine=js;
    }
    private static void revision(long n)throws Exception{
        if(n<1)throw new SyncTransport.Failure(0,"服务器返回了无效版本号。");
    }
    private static String projection(JSONObject result)throws Exception{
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
            long rev=reply.getLong("revision");revision(rev);
            if(reply.getBoolean("owner")!=owner||!validToken(token))throw new IOException();
            if(!owner){
                JSONObject result=new JSONObject(js.call("apply","","",projection(reply),false));
                localId=result.getString("id");value=result.getString("snapshot");
            }
            return new JSONObject().put("id",localId).put("title",new JSONObject(value).getString("title"))
                    .put("origin",api.origin).put("room",reply.getString("room")).put("owner",owner)
                    .put("device",device).put("revision",rev).put("base",value)
                    .put("time",System.currentTimeMillis()).put("token",token);
        }catch(Exception failure){
            // A failed join must not leave a usable guest credential on the server.
            if(!owner&&validToken(token))try{api.manage(token,"leave",null);}catch(Exception ignored){}
            throw failure;
        }
    }
    private static boolean validToken(String t){return t.matches("[a-zA-Z0-9_-]{32,128}");}
    private void accept(long revision,String text)throws Exception{
        state.put("base",text).put("title",new JSONObject(text).getString("title"))
            .put("revision",revision).put("time",System.currentTimeMillis());
    }
    String sync()throws Exception{
        engine.check();
        long revision=state.getLong("revision");
        JSONObject remote=api.fetch(token,revision);
        String base=state.getString("base");
        if(remote==null){
            String local=engine.call("snapshot",id);
            if(local.equals(base))return "双方已同步";
            engine.check();
            accept(api.push(token,revision,local),local);
            return "已上传本机修改";
        }
        long latest=remote.getLong("revision");revision(latest);
        if(latest<=revision)throw new SyncTransport.Failure(0,"服务器版本回退，已停止覆盖。请核对备份。");
        String incoming=projection(remote);
        JSONObject plan=new JSONObject(engine.call("plan",id,base,incoming));
        String status=plan.getString("status"),local=plan.getString("local");
        if(status.equals("conflict"))
            throw new Conflict(id,local,incoming,latest,plan.optString("summary","同一处内容出现不同修改"));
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
    void resolve(Conflict c,boolean useLocal)throws Exception{
        if(!id.equals(c.id)||!c.local.equals(engine.call("snapshot",id)))
            throw new SyncTransport.Failure(0,"本机内容已变化，请重新同步后选择。");
        if(api.fetch(token,c.revision)!=null)throw SyncTransport.error(409,"trip");
        if(useLocal){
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
