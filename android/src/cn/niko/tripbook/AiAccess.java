package cn.niko.tripbook;

import android.app.AlertDialog;
import android.os.Handler;
import android.os.Looper;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/** Session-bound UI and routing. A cached label alone never authorizes a billable call. */
final class AiAccess {
    private final MainActivity app;
    private final AiPolicy policy;
    private final android.content.SharedPreferences settings;
    private final DeepSeekVault vault;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final ExecutorService network=Executors.newSingleThreadExecutor();
    private final Runnable tick=this::poll;
    private boolean foreground,closed,pending,online;
    private long lastPoll;
    private AiPolicy.State shown;
    private Boolean consent;
    private boolean personalSwitch;
    private AlertDialog dialog;

    AiAccess(MainActivity activity){
        app=activity;
        policy=AiPolicy.forSession(activity);
        settings=UserSpace.of(activity).getSharedPreferences("smart.planner",0);
        vault=new DeepSeekVault(UserSpace.of(activity));
        shown=policy.cached();
    }
    boolean webSearch(){return settings.getBoolean("webSearch",false);}
    boolean setWebSearch(boolean on){
        return policy.current()&&settings.edit().putBoolean("webSearch",on).commit();
    }
    boolean thinking(){return settings.getBoolean("thinking",false);}
    boolean setThinking(boolean on){
        return policy.current()&&settings.edit().putBoolean("thinking",on).commit();
    }
    void observeModes(android.content.SharedPreferences.OnSharedPreferenceChangeListener observer,boolean attach){
        if(attach)settings.registerOnSharedPreferenceChangeListener(observer);
        else settings.unregisterOnSharedPreferenceChangeListener(observer);
    }
    boolean personalKey(){return vault.hasKey();}
    boolean shared(){return policy.cached().shared;}
    boolean available(){
        AiPolicy.State s=policy.cached();
        return s.shared?s.ready:personalKey();
    }
    String label(){
        AiPolicy.State s=policy.cached();
        return s.shared?(s.ready?"管理员提供":"共享暂停"):!s.known?"待核对":"个人密钥";
    }
    void publish(){
        if(closed||!policy.current())return;
        AiPolicy.State s=policy.cached();
        boolean changed=s.shared!=shown.shared||s.ready!=shown.ready||s.known!=shown.known;
        if(shown.shared!=s.shared){consent=null;personalSwitch=!s.shared;}
        shown=s;
        if(changed)app.aiSourceChanged();
    }
    void foreground(boolean active){
        foreground=active;
        ui.removeCallbacks(tick);
        if(active&&!closed){lastPoll=0;poll();}
    }
    private void poll(){
        if(closed||!foreground||!policy.current())return;
        ui.removeCallbacks(tick);
        ui.postDelayed(tick,3000L);
        boolean reconnected=!online;
        online=app.online();
        if(pending||!online)return;
        long now=android.os.SystemClock.elapsedRealtime();
        if(!reconnected&&lastPoll!=0&&now-lastPoll<30000)return;
        lastPoll=now;
        pending=true;
        network.execute(()->{
            try{policy.refresh();}catch(Exception ignored){/* A failed refresh cannot grant shared access. */}
            ui.post(()->{pending=false;publish();});
        });
    }
    void close(){
        closed=true;foreground(false);
        if(dialog!=null)dialog.dismiss();
        network.shutdownNow();
    }
    private boolean usable(DeepSeekTransport job){
        return !closed&&!job.cancelled()&&!app.isFinishing()&&!app.isDestroyed();
    }
    void authorize(DeepSeekTransport job,Runnable send,Consumer<String> fail){
        if(!usable(job))return;
        final boolean previousShared=shared();
        network.execute(()->{
            if(job.cancelled())return;
            try{
                AiPolicy.Route route=policy.route();
                ui.post(()->decide(job,route,previousShared,send,fail));
            }catch(Exception e){
                boolean unreachable=e instanceof ConnectException||e instanceof UnknownHostException||e instanceof SocketTimeoutException;
                ui.post(()->{
                    if(!usable(job))return;
                    publish();
                    if(unreachable&&!previousShared&&!shared()&&policy.current()&&personalKey())
                        decide(job,null,false,send,fail);
                    else fail.accept(e instanceof SyncTransport.Failure?e.getMessage():"无法核对 AI 使用方式。请检查账号服务器后重试，本次未发送。");
                });
            }
        });
    }
    private void decide(DeepSeekTransport job,AiPolicy.Route route,boolean wasShared,Runnable send,Consumer<String> fail){
        if(!usable(job))return;
        publish();
        boolean relay=route!=null&&route.state.shared;
        if(!policy.current()||shared()!=relay){fail.accept("账号或 AI 使用方式已变化，请重新发送。");return;}
        if(relay&&!route.state.ready){fail.accept("管理员暂未配置共享密钥。");return;}
        if(!relay&&!personalKey()){fail.accept("当前使用个人密钥，请在 DeepSeek 设置中添加。");return;}
        Runnable approved=()->{
            if(!usable(job))return;
            if(!policy.current()||shared()!=relay){fail.accept("账号或 AI 使用方式已变化，请重新发送。");return;}
            if(relay&&!job.viaService(route.origin,route.bearer)){fail.accept("无法验证共享服务地址。");return;}
            // Revalidate between billable calls, never silently change the payer.
            job.recheck=()->{
                if(job.cancelled()||!policy.current()||!webSearch())return false;
                if(route==null)return !shared(); // already consented to this one personal request
                AiPolicy.State latest=policy.refresh();
                return policy.current()&&latest.shared==relay&&(!relay||latest.ready);
            };
            if(route!=null)consent=relay;
            send.run();
        };
        if(route!=null&&consent!=null&&consent==relay){approved.run();return;}
        if(route!=null&&!relay&&!wasShared&&consent==null&&!personalSwitch){approved.run();return;}
        if(!foreground||dialog!=null){fail.accept("请回到应用确认 AI 使用方式，再试一次。");return;}
        String message=relay?
            "由管理员付费。发送时，问题、对话上下文和本次所需的行程或工具结果会经过账号服务器，再发给 DeepSeek。服务器运营者可接触这些内容。个人密钥不会上传。":
            (route==null?"暂时连不上账号服务器，无法确认最新授权。":"管理员已切换为个人密钥。")+"本次将用这台手机上的个人密钥直连 DeepSeek，可能从你的账户扣费。";
        dialog=new AlertDialog.Builder(app).setTitle(relay?"使用管理员提供的 AI？":"使用个人密钥？")
            .setMessage(message).setPositiveButton("同意并继续",(d,i)->{if(!relay)personalSwitch=false;approved.run();})
            .setNegativeButton("取消",(d,i)->fail.accept("已取消，本次未发送。"))
            .setOnCancelListener(d->fail.accept("已取消，本次未发送。")).create();
        dialog.setOnDismissListener(d->dialog=null);
        dialog.show();
    }
}
