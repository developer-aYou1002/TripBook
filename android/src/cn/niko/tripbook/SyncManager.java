package cn.niko.tripbook;

import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;
import org.json.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Consumer;
import javax.net.ssl.SSLException;

/** One foreground scheduler for the app. Android owns transport, authorization and retry state. */
final class SyncManager {
    interface Task<T>{T run() throws Exception;}
    static final class Deferred extends Exception {}
    final SyncLinks links;
    final AccountStore account;
    private final MainActivity activity;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final SyncWorkers worker=new SyncWorkers();
    private final Map<String,String> notices=new ConcurrentHashMap<>();
    private boolean polling;
    private volatile long checked;
    private void checkLogin()throws Exception{
        if(!account.active())return;
        account.verifyLocal();
        if(activity.online()){
            try{account.me();}
            catch(java.io.IOException unavailable){/* Keep a valid offline session. A 401 clears it. */}
            if(account.active())checked=android.os.SystemClock.elapsedRealtime();
        }
    }
    void bootstrap(Runnable ready){
        worker.execute(()->{
            try{checkLogin();}
            catch(Exception ignored){/* The gate renders from the validated local account. */}
            main.post(()->{if(!closed)ready.run();});
        });
    }
    private boolean expired(){
        if(closed)return true;
        if(links==null||account.available())return false;
        main.post(()->{if(!closed)activity.relock("登录已失效，请重新登录。本机资料已保留。");});
        return true;
    }
    void queueNew(String local){
        if(closed||links==null)return;
        worker.execute(()->{
            if(closed)return;
            try{
                links.queue(local);
                if(!activity.online())tell("已存本机，联网后将自动同步新旅行。");
                main.post(this::detailChanged);
                main.post(()->{if(active&&!closed){main.removeCallbacks(poll);main.postDelayed(poll,300);}});
            }catch(Exception e){tell("已保存本机，可在「我的」手动开启云同步。");}
        });
    }
    private void publishNew()throws Exception{
        if(!activity.online())return;
        for(String local:links.pending()){
            if(!active||closed||panel.opened())break;
            boolean bound=false;
            for(JSONObject m:links.list())if(local.equals(m.optString("id"))&&m.optBoolean("valid"))bound=true;
            if(bound){links.drop(local);continue;}
            try{
                account.create(local,account.device(),engine("",true));
                links.drop(local);tell("新旅行已开启云同步。");main.post(this::detailChanged);
            }catch(Deferred later){break;}
            catch(Exception failure){
                // A lost reply may follow a successfully created room.
                // Never blindly create another one on the next poll.
                links.drop(local);
                tell("新旅行已保存在本机，请在「账号与云端」核对同步状态。");
            }
        }
    }
    private volatile boolean active,closed;
    SyncPanel panel;
    // The plan selector and existing ledger/share strip can be visible together.
    private final Set<Runnable> details=new LinkedHashSet<>();
    void watch(Runnable listener){details.add(listener);}
    void unwatch(Runnable listener){details.remove(listener);}
    void detailChanged(){if(active&&!closed)for(Runnable listener:new ArrayList<>(details))listener.run();}
    String planAccess(String id){
        if(closed||links==null||!account.available()||id==null||!id.matches("[a-zA-Z0-9_-]{1,64}"))return "viewer";
        try{
            JSONObject link=links.planLink(id);
            return ShareTarget.planAccess(link,link!=null&&(!account.eligible(link)||account.foreign(link)||account.unbound(link)));
        }catch(Exception unavailable){return "viewer";}
    }
    void planChanged(){
        // An earlier regular poll still respects manual mode, an open editor,
        // revocation, conflicts and offline operation.
        if(active&&!closed&&links!=null){
            main.removeCallbacks(poll);main.postDelayed(poll,450);
        }
    }
    private final Runnable poll=new Runnable(){
        @Override public void run(){
            if(closed||!active||links==null||expired())return;
            main.postDelayed(this,10000);
            if(polling)return;
            // An editor or an open account panel pauses trip writes, but
            // must not keep a remotely revoked login alive indefinitely.
            boolean verify=android.os.SystemClock.elapsedRealtime()-checked>120000||checked==0;
            boolean canSync=!panel.showing()&&activity.readyForSharing(true);
            if(!verify&&!canSync)return;
            polling=true;
            String island=activity.islandId();
            worker.execute(()->{
                try{
                    if(verify){
                        checkLogin();
                        if(expired())return;
                    }
                    if(!canSync||closed||!active||!activity.online())return;
                    if(island==null)publishNew();
                    for(JSONObject item:links.list()){
                        String uid=item.getString("uid");
                        if(!active||closed||expired()||panel.opened())break;
                        if(account.foreign(item)||account.unbound(item))continue;
                        if(!item.optBoolean("valid")||!item.optBoolean("auto")
                            ||(island!=null&&!island.equals(item.optString("id"))))continue;
                        try{
                            String outcome=sync(uid,true,null,false);
                            if(!outcome.equals("双方已同步")&&!outcome.equals(SyncSession.VIEWER_IDLE))tell(outcome+" · "+item.optString("title"));
                        }catch(Deferred e){break;}
                        catch(Exception e){
                            String before=notices.put(uid,reason(e));
                            if(e instanceof SyncSession.Conflict){
                                if(!item.optBoolean("conflict")){
                                    main.post(SyncManager.this::detailChanged);
                                    tell("「"+item.optString("title")+"」有冲突，可在旅行总览逐项处理。");
                                }
                            }else if(e instanceof SyncTransport.Failure && ((SyncTransport.Failure)e).status==401){
                                main.post(()->detailChanged());
                                tell("「"+item.optString("title")+"」授权失效，请在旅行总览核对。");
                            }else if(before==null||!before.equals(reason(e))){
                                main.post(()->detailChanged());
                                tell("同步未完成，保留本机修改，稍后自动重试。");
                            }
                        }
                    }
                }catch(Exception ignored){/* The manual panel reports local database errors. */}
                finally{expired();main.post(()->polling=false);}
            });
        }
    };
    SyncManager(MainActivity activity,TravelStore store){
        this.activity=activity;links=store==null?null:new SyncLinks(activity,store);
        checked=android.os.SystemClock.elapsedRealtime();
        account=new AccountStore(activity,links);
        panel=new SyncPanel(activity,this);
    }
    void foreground(boolean value){
        active=value;main.removeCallbacks(poll);
        if(value&&!closed&&links!=null){
            detailChanged();main.postDelayed(poll,1800);
            if(!activity.locked()&&android.os.SystemClock.elapsedRealtime()-checked>15000)checked=0;
        }
    }
    void close(){closed=true;foreground(false);panel.close();worker.shutdown();}
    private void tell(String text){main.post(()->{if(active&&!closed)Toast.makeText(activity,text,Toast.LENGTH_SHORT).show();});}
    static String reason(Exception e){
        if(e instanceof SyncSession.Conflict)return "有修改需要逐项核对，其他账目仍可同步。";
        if(e instanceof SyncTransport.Failure||e instanceof CreatorFailure)return e.getMessage();
        if(e instanceof Deferred)return "请完成编辑并返回旅行库，再重新同步。";
        if(e instanceof SSLException)return "HTTPS 证书校验或握手失败，请检查证书是否匹配域名或 IP。";
        if(e instanceof java.security.GeneralSecurityException)return "本机设备密钥不可用，请重新授权。";
        if(e instanceof java.io.IOException||e instanceof TimeoutException)return "无法连接或请求超时，请核对地址和网络。";
        if(e instanceof JSONException)return "收到的数据不符合协议，请检查服务版本。";
        return "未能完成同步，请检查设备存储或授权。";
    }
    String notice(String uid){return notices.get(uid);}
    // A ledger can be opened offline or before sharing. Read only the selected
    // trip's local baseline. Never renew credentials or fetch in this path.
    JSONObject review(ShareTarget target)throws Exception{
        JSONObject link=target.match(links.list());
        boolean queued=link==null&&links.pending().contains(target.id);
        boolean detached=link!=null&&(account.foreign(link)||account.unbound(link));
        String uid=link==null?"":link.getString("uid");
        String base=link==null||detached?"":links.load(uid).getString("base");
        JSONObject report=new JSONObject(engine("",false).call("review",target.id,base));
        boolean retry=link!=null&&!link.optBoolean("conflict")&&notices.containsKey(uid);
        return ShareTarget.status(report,link,queued,detached,activity.online(),retry);
    }
    <T> void submit(Task<T> task,Consumer<T> success,Consumer<Exception> fail){
        dispatch(false,task,success,fail);
    }
    <T> void dispatch(boolean ledger,Task<T> task,Consumer<T> success,Consumer<Exception> fail){
        if(closed)return;
        Runnable work=()->{
            try{
                if(!active||closed||expired())throw new Deferred();
                T result=task.run();
                main.post(()->{if(!closed)success.accept(result);});
            }catch(Exception e){if(!expired())main.post(()->{if(!closed)fail.accept(e);});}
        };
        if(ledger)worker.local(work);else worker.execute(work);
    }
    SyncSession.Engine engine(String uid,boolean auto){
        return new SyncSession.Engine(){
            public void check()throws Exception{
                if(!active||closed||(auto&&panel.opened())||(!uid.isEmpty()&&!links.valid(uid)))throw new Deferred();
            }
            public String call(String method,Object... args)throws Exception{
                String text=worker.bridge(()->{
                    check();
                    CompletableFuture<String> output=new CompletableFuture<>();
                    main.post(()->{
                        if(output.isDone())return;
                        if(closed||!active||!activity.readyForSharing(auto)||(auto&&panel.opened())||
                                ("recover".equals(method)&&!activity.canRecover(SyncManager.this,(String)args[0]))){
                            output.complete(null);return;
                        }
                        activity.evalSync(method,args,output::complete);
                    });
                    try{return output.get(20,TimeUnit.SECONDS);}
                    finally{output.cancel(false);}
                });
                if(text==null||text.isEmpty())throw new Deferred();
                if(text.startsWith("!"))throw new SyncTransport.Failure(0,text.substring(1));
                return text;
            }
        };
    }
    static final class CreatorFailure extends Exception {
        CreatorFailure(String hint){super(hint);}
    }
    // A null credential requests server-bound reuse. The saved key never enters an EditText.
    JSONObject connect(String addr,String device,String local,String credential,boolean remember)throws Exception{
        for(JSONObject m:links.list())if(!local.isEmpty()&&local.equals(m.getString("id"))&&m.optBoolean("valid"))
            throw new SyncTransport.Failure(0,"这趟旅行已共享。");
        SyncTransport api=new SyncTransport(addr);
        if(TripInvite.ORIGIN.equals(api.origin)||account.origin.equals(api.origin))
            throw new SyncTransport.Failure(0,"请切换到对应的账号服务器后共享。");
        boolean owner=!local.isEmpty(),reused=owner&&credential==null;
        if(reused){
            try{credential=links.creator(api.origin);}
            catch(Exception unavailable){
                throw new CreatorFailure("这台手机无法读取已保存的创建密钥，请重新填写或清除。");
            }
        }
        JSONObject state;
        try{state=SyncSession.link(api,device,local,credential,engine("",false));}
        catch(SyncTransport.Failure failure){
            if(reused&&failure.status==401)
                throw new CreatorFailure("已记住的创建密钥未获授权，请更换密钥。已有共享不受影响。");
            throw failure;
        }
        String token=state.getString("token");
        try{links.register(state);}
        catch(Exception e){
            // Roll back only the just-created link or membership, never an existing room.
            try{api.manage(token,"leave",null);}catch(Exception ignored){}
            throw e;
        }
        links.rememberProfile(owner,api.origin,device);
        if(owner&&!reused){
            try{
                if(remember)links.rememberCreator(api.origin,credential);
                else links.forgetCreator(api.origin);
            }catch(Exception failed){
                // The server and local membership already exist. Never retry creation for a preference error.
                state.put("profileWarning",true);
            }
        }
        return state;
    }
    String sync(String uid,boolean auto,SyncSession.Conflict resolution,boolean useLocal)throws Exception{
        return sync(uid,auto,resolution,useLocal,null);
    }
    String sync(String uid,boolean auto,SyncSession.Conflict resolution,boolean useLocal,JSONObject picks)throws Exception{
        JSONObject state=links.load(uid);
        account.renew(state);
        SyncTransport service=account.transport(state);
        long initial=state.getLong("revision");
        String role=SyncSession.role(state);
        SyncSession s=new SyncSession(state,links.token(AccountStore.grant(state)),engine(uid,auto),service);
        String result;
        try{
            if(picks!=null){
                s.resolveFields(resolution,picks);
                result="已按选择合并，替换前的版本已归档。";
            }else if(resolution!=null){
                s.resolve(resolution,useLocal);
                result="已同步所选版本，另一版已存入已归档旅行。";
            }else{
                for(int pass=0;;pass++){
                    try{result=s.sync();break;}
                    catch(SyncSession.Conflict conflict){
                        if(!state.optBoolean("conflict")){
                            links.hold(uid,false);
                            state.put("conflict",true);
                        }
                        if(!conflict.partial)throw conflict;
                        links.save(state,false);
                        main.post(this::detailChanged);
                        if(auto)throw conflict;
                        // Fetch once more to display choices against the latest bills.
                        // Bound retries if multiple companions are still editing.
                        if(pass>0)throw new SyncTransport.Failure(0,"账目已更新，同行仍在编辑，请再核对一次。");
                    }
                }
            }
        }catch(SyncTransport.Failure failure){
            if(failure.status==401){
                if(state.has("session"))account.me();
                links.hold(uid,true);
            }
            throw failure;
        }
        boolean changed=!role.equals(SyncSession.role(state))||initial!=state.getLong("revision");
        if(changed)links.save(state,false);
        if(state.optBoolean("conflict"))links.resumeAfterResolution(uid);
        if(notices.remove(uid)!=null||changed||state.optBoolean("conflict"))main.post(this::detailChanged);
        return result;
    }
    JSONObject manage(JSONObject m,String action,String id)throws Exception{
        return manage(m,action,id,null);
    }
    JSONObject manage(JSONObject m,String action,String id,String role)throws Exception{
        account.renew(m);
        String uid=m.getString("uid");
        SyncTransport api=account.transport(m);
        JSONObject data=id==null?null:new JSONObject().put("id",id);
        if(role!=null){
            if(data==null)data=new JSONObject();
            data.put("role",role);
        }
        JSONObject result=api.manage(links.token(AccountStore.grant(m)),action,data);
        if(action.equals("leave")&&result.getBoolean("ok"))links.forget(uid);
        return result;
    }
}
