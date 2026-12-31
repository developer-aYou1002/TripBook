package cn.niko.tripbook;

import android.app.AlertDialog;
import android.app.Dialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.view.*;
import android.view.inputmethod.InputMethodManager;
import android.widget.*;
import org.json.*;
import java.util.*;
import java.util.function.Consumer;
import java.text.SimpleDateFormat;
import static cn.niko.tripbook.Kit.*;

/** Native, opt-in sharing. Secret inputs never enter the planner, backup, or normal view state. */
final class SyncPanel {
    private final SyncManager sync;
    private final MainActivity ctx;
    final Kit k;
    private Dialog dialog;
    private LinearLayout body,bar,footer;
    private FrameLayout up;
    private LinearLayout endTool;
    private ProgressBar progress;
    private TextView status,title,close;
    private ScrollView scroll;
    private JSONArray rows;
    private final Set<String> linked=new HashSet<>();
    private boolean busy;
    private ShareTarget focused;
    Runnable back;

    SyncPanel(MainActivity a,SyncManager s){ctx=a;sync=s;k=new Kit(ctx,null);}
    private boolean embedded;
    private volatile boolean opened;
    private String reviewing;
    boolean opened(){return opened;}
    boolean reviewing(String id){return showing()&&id.equals(reviewing);}
    boolean showing(){return embedded||dialog!=null&&dialog.isShowing();}
    boolean gateBack(){if(!embedded)return false;nav();return true;}
    private void compose(LinearLayout frame){
        bar=k.row();k.pad(bar,12,4);
        up=k.tool("back","返回",null);hit(up,this::nav);k.add(bar,up);
        title=k.text("",19,INK,true);k.flex(bar,title);
        endTool=k.row();k.add(bar,endTool);
        close=k.text("完成",15,BLUE,true);k.pad(close,12,12);close.setMinHeight(k.dp(48));
        close.setGravity(Gravity.CENTER);hit(close,this::nav);k.add(bar,close);k.add(frame,bar);
        progress=new ProgressBar(ctx,null,android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true);
        progress.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(BLUE));
        progress.setVisibility(View.GONE);frame.addView(progress,MATCH,k.dp(4));
        status=k.text("",14,GREEN,true);k.pad(status,17,9);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);k.add(frame,status);
        body=k.col();k.pad(body,embedded?16:13,10);
        scroll=new ScrollView(ctx);scroll.setVerticalScrollBarEnabled(false);scroll.addView(body,MATCH,WRAP);
        frame.addView(scroll,new LinearLayout.LayoutParams(MATCH,0,1));
        footer=k.col();footer.setVisibility(View.GONE);footer.setBackgroundColor(WHITE);
        k.pad(footer,16,10);k.add(frame,footer);
    }
    // Full-screen native gate. No dismissable dialog or trip underneath.
    void gate(FrameLayout target,String registration){
        embedded=true;
        LinearLayout frame=k.col();frame.setBackgroundColor(BG);compose(frame);
        int width=Math.min(k.dp(540),ctx.getResources().getDisplayMetrics().widthPixels);
        target.addView(frame,new FrameLayout.LayoutParams(width,MATCH,Gravity.CENTER_HORIZONTAL));
        AccountPanel page=new AccountPanel(this,sync,body,ctx);
        if(registration.isEmpty()||sync.account.active())page.welcome();
        else page.registerWithCode(registration);
    }
    void offerRegistration(TripInvite.Registration invite){
        if(!embedded||busy||sync.account.active()){
            Toast.makeText(ctx,"请在未登录时打开注册链接。当前账号和资料未变更。",Toast.LENGTH_LONG).show();
            return;
        }
        new AccountPanel(this,sync,body,ctx).confirmRegistration(invite);
    }
    void landing(){if(embedded)bar.setVisibility(View.GONE);}
    void topAction(View action){endTool.addView(action,k.dp(48),k.dp(48));}
    void pinAction(LinearLayout fallback,TextView action){
        // Long sign-up forms should still offer a reachable action above the keyboard.
        if(ctx.getResources().getConfiguration().screenHeightDp<500){
            k.add(fallback,action,16);return;
        }
        k.add(footer,action);footer.setVisibility(View.VISIBLE);
    }
    void close(){embedded=false;if(dialog!=null)dialog.dismiss();dialog=null;busy=false;}
    void openAccount(JSONArray trips,String target){
        if(showing()||busy||trips==null)return;
        launch(trips);
        new AccountPanel(this,sync,body,ctx).openTarget(target);
    }
    void openReview(ShareTarget target,int tab){
        if(showing()||busy||!ctx.readyForSharing(true))return;
        launch(new JSONArray().put(target.row));
        reviewing=target.id;
        new LedgerReview.Panel(target,sync,this,body).start(tab);
    }
    private void nav(){if(!busy)back.run();}
    void open(JSONArray trips){
        if(showing()||busy||trips==null)return;
        launch(trips);home("");
    }
    // Called on the main thread after the Activity has cleared the incoming Intent.
    // No request or clipboard operation occurs until the recipient confirms.
    boolean openManual(JSONArray trips){
        if(showing()||busy||trips==null)return false;
        launch(trips);form(false,sync.links.address(false),"");
        return true;
    }
    boolean openInvite(JSONArray trips,String code){
        if(showing()||busy||trips==null||code==null||!code.matches("[A-Za-z0-9_-]{22}"))return false;
        launch(trips);form(false,sync.account.origin,code);return true;
    }
    void openTrip(ShareTarget item,ShareTarget.Action requested){
        if(showing()||busy||item==null||!ctx.readyForSharing(true))return;
        launch(new JSONArray().put(item.row));
        focused=item;
        focusedHome("",requested);
    }
    // Re-check membership on the worker before issuing an invitation. A stale
    // button must not create another trip or accidentally rotate an invite.
    private void focusedHome(String banner,ShareTarget.Action requested){
        ShareTarget item=focused;
        section("管理共享",true);
        task("正在读取这趟旅行…",()->item.match(sync.links.list()),m->{
            byId.clear();linked.clear();
            if(m==null){
                if(requested==ShareTarget.Action.CREATE)form(true,sync.links.address(true),"");
                else{
                    close();
                    Toast.makeText(ctx,banner.isEmpty()?"这趟旅行尚未共享":banner,Toast.LENGTH_SHORT).show();
                }
                return;
            }
            linked.add(item.id);byId.put(item.id,m);
            card(m);
            if(sync.account.foreign(m)||sync.account.unbound(m))return;
            ShareTarget.Action active=ShareTarget.action(m);
            if(active==ShareTarget.Action.INVITE&&requested==active)invite(m);
            else if(active==ShareTarget.Action.CONFLICT&&requested==active)runSync(m.optString("uid"),null,false);
            else if(!banner.isEmpty())message(banner,false);
        });
    }
    private void launch(JSONArray trips){
        focused=null;reviewing=null;byId.clear();linked.clear();
        rows=trips;
        dialog=new Dialog(ctx,android.R.style.Theme_Material_Light_Dialog_NoActionBar);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        dialog.setCanceledOnTouchOutside(false);
        dialog.setOnDismissListener(d->{
            if(dialog==null||dialog==d){opened=false;reviewing=null;sync.detailChanged();}
        });
        dialog.setOnKeyListener((d,code,e)->{
            if(code!=KeyEvent.KEYCODE_BACK)return false;
            if(e.getAction()==KeyEvent.ACTION_UP)nav();
            return true;
        });
        LinearLayout frame=k.col();k.bg(frame,BG,24);frame.setClipToOutline(true);
        compose(frame);
        dialog.setContentView(frame);
        Window w=dialog.getWindow();w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        w.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        w.setGravity(Gravity.BOTTOM|Gravity.CENTER_HORIZONTAL);
        w.getAttributes().y=k.dp(8);
        dialog.show();opened=true;
        w.setLayout(Math.min(k.dp(510),ctx.getResources().getDisplayMetrics().widthPixels-k.dp(16)),
            (int)(ctx.getResources().getDisplayMetrics().heightPixels*.91));
    }
    void hit(View v,Runnable r){k.touch(v);v.setOnClickListener(x->{if(!busy)r.run();});}
    TextView button(String name,boolean primary,Runnable r){
        TextView b=k.btn(name,null,primary);hit(b,r);return b;
    }
    void line(LinearLayout group,View left,View right){
        android.content.res.Configuration config=ctx.getResources().getConfiguration();
        if(config.fontScale>=1.35f||config.screenWidthDp<350&&config.fontScale>1.12f){
            k.add(group,left,10);k.add(group,right,7);return;
        }
        LinearLayout row=k.row();k.flex(row,left);k.gap(row,8);k.flex(row,right);k.add(group,row,11);
    }
    private LinearLayout optionRow(LinearLayout parent,String icon,String title,String detail,String badge){
        if(parent.getChildCount()>0){
            View rule=k.divider();k.add(parent,rule);
            ((LinearLayout.LayoutParams)rule.getLayoutParams()).setMarginStart(k.dp(44));
        }
        LinearLayout row=k.row();row.setMinimumHeight(k.dp(50));k.pad(row,0,8);
        row.addView(k.tintIcon(icon,LINK,SKY),k.dp(32),k.dp(32));k.gap(row,12);
        LinearLayout labels=k.col();
        k.add(labels,k.text(title,15,INK,true));
        if(!detail.isEmpty())k.add(labels,k.text(detail,13,MUTED,false),3);
        k.flex(row,labels);k.gap(row,5);
        if(!badge.isEmpty()){
            android.content.res.Configuration config=ctx.getResources().getConfiguration();
            if(badge.length()>=4&&(config.screenWidthDp<340||config.fontScale>1.25f)){
                k.add(labels,k.text(badge,13,LINK,true),3);
            }else{
                k.add(row,k.text(badge,13,MUTED,false));k.gap(row,6);
            }
        }
        return row;
    }
    void option(LinearLayout parent,String icon,String title,String detail,Runnable action){
        option(parent,icon,title,detail,"",action);
    }
    void option(LinearLayout parent,String icon,String title,String detail,String badge,Runnable action){
        LinearLayout row=optionRow(parent,icon,title,detail,badge);
        if(action!=null){
            row.addView(k.icon("next",17,MUTED),k.dp(17),k.dp(17));
            hit(row,action);
        }
        k.add(parent,row);
    }
    LinearLayout details(LinearLayout parent,String icon,String title){
        return details(parent,icon,title,"");
    }
    LinearLayout details(LinearLayout parent,String icon,String title,String detail){
        LinearLayout toggle=optionRow(parent,icon,title,detail,"");
        ImageView arrow=k.icon("chevrondown",18,MUTED);
        toggle.addView(arrow,k.dp(18),k.dp(18));k.add(parent,toggle);
        LinearLayout more=k.col();more.setVisibility(View.GONE);k.add(parent,more);
        String accessible=title+(detail.isEmpty()?"":"，"+detail);
        toggle.setContentDescription("展开"+accessible);
        hit(toggle,()->{
            boolean expand=more.getVisibility()!=View.VISIBLE;
            more.setVisibility(expand?View.VISIBLE:View.GONE);
            arrow.setRotation(expand?180:0);
            toggle.setContentDescription((expand?"收起":"展开")+accessible);
            if(expand)more.post(()->{
                if(!more.isShown())return;
                int height=Math.max(0,scroll.getHeight()-toggle.getHeight());
                more.requestRectangleOnScreen(new android.graphics.Rect(0,0,more.getWidth(),Math.min(height,more.getHeight())),false);
            });
        });
        return more;
    }
    void note(LinearLayout group,String text){k.add(group,k.text(text,13,MUTED,false),7);}
    void message(String text,boolean error){
        status.setVisibility(text.isEmpty()?View.GONE:View.VISIBLE);status.setText(text);
        status.setTextColor(error?RED:GREEN);status.setBackgroundColor(error?0xfffdefe8:0xffe1f3eb);
    }
    void requireSaved(){
        up.setVisibility(View.GONE);close.setVisibility(View.GONE);if(dialog!=null)dialog.setCancelable(false);
        back=()->message("请保存恢复码后点「我已保存」。",false);
    }
    void section(String name,boolean top){
        if(dialog!=null)dialog.setCancelable(true);
        View focus=embedded?ctx.getCurrentFocus():dialog.getCurrentFocus();
        if(focus instanceof EditText){
            ctx.getSystemService(InputMethodManager.class).hideSoftInputFromWindow(focus.getWindowToken(),0);
            focus.clearFocus();
        }
        endTool.removeAllViews();
        footer.removeAllViews();footer.setVisibility(View.GONE);
        body.removeAllViews();scroll.scrollTo(0,0);
        bar.setVisibility(View.VISIBLE);
        title.setText(name);close.setText("完成");
        up.setVisibility(top?View.GONE:View.VISIBLE);
        close.setVisibility(top&&!embedded?View.VISIBLE:View.GONE);
        if(embedded)back=ctx::finish;
        else back=top?this::close:()->home("");
        message("",false);
    }
    void confirm(String name,String detail,String action,Runnable r){
        AlertDialog a=new AlertDialog.Builder(ctx).setTitle(name).setMessage(detail)
                .setNegativeButton("取消",null).setPositiveButton(action,(d,i)->r.run()).create();
        a.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);a.show();
    }
    private void working(boolean value){
        busy=value;
        if(dialog!=null)dialog.setCancelable(!value);
        for(View v:new View[]{up,close}){v.setEnabled(!value);v.setAlpha(value?.4f:1f);}
        progress.setVisibility(value?View.VISIBLE:View.GONE);
    }
    <T> void task(String label,SyncManager.Task<T> fn,Consumer<T> done){
        task(label,fn,done,null);
    }
    <T> void task(String label,SyncManager.Task<T> fn,Consumer<T> done,Consumer<Exception> fail){
        if(busy||!showing())return;
        View focus=embedded?ctx.getCurrentFocus():dialog.getCurrentFocus();
        if(focus!=null)((InputMethodManager)ctx.getSystemService(Context.INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(focus.getWindowToken(),0);
        working(true);message(label,false);
        Dialog current=dialog;
        // The ledger panel only invokes local review and confirmed recovery.
        // Account and sharing operations always stay on the network queue.
        sync.dispatch(reviewing!=null,fn,x->{
            if(current!=dialog||!showing())return;working(false);message("",false);done.accept(x);
        },e->{
            if(current!=dialog||!showing())return;working(false);
            if(e instanceof SyncSession.Conflict)conflict((SyncSession.Conflict)e);
            else{
                if(fail!=null)fail.accept(e);
                message(SyncManager.reason(e),true);
            }
        });
    }
    private final Map<String,JSONObject> byId=new HashMap<>();
    private void home(String banner){
        if(focused!=null){focusedHome(banner,ShareTarget.Action.MANAGE);return;}
        section("同行同步",true);
        task("读取本机设置…",()->sync.links.list(),list->{
            linked.clear();byId.clear();
            LinearLayout intro=k.card();k.pad(intro,15,6);
            option(intro,"companions","发起共享","",()->form(true,sync.links.address(true),""));
            option(intro,"ticket","凭码加入","",()->form(false,sync.links.address(false),""));
            k.add(body,intro);
            for(JSONObject m:list){
                if(m.optBoolean("valid")){linked.add(m.optString("id"));byId.put(m.optString("id"),m);}
                card(m);
            }
            LinearLayout other=k.card();k.pad(other,15,5);k.add(body,other,11);
            for(String origin:sync.links.creators()){
                LinearLayout vault=details(other,"lock","已保存的创建密钥",origin);
                k.add(vault,button("清除创建密钥",false,()->forget(origin)),7);
            }
            LinearLayout help=details(other,"info","同步说明");
            note(help,"关闭面板后，前台约每 10 秒自动同步。编辑或切到后台时暂停。");
            note(help,"共享行程、清单、同行人称呼和账目。聊天、照片、接口密钥和其他旅行留在本机。");
            note(body,"管理员可查看共享内容，请使用可信服务。");
            if(!banner.isEmpty())message(banner,false);
        });
    }
    private void card(JSONObject m){
        String uid=m.optString("uid");
        boolean valid=m.optBoolean("valid"),auto=m.optBoolean("auto"),owner=m.optBoolean("owner");
        LinearLayout c=k.card();k.add(body,c,body.getChildCount()==0?0:11);
        boolean account=m.has("session"),viewer="viewer".equals(m.optString("role"));
        LinearLayout heading=k.row();
        k.add(heading,k.tintIcon("trips",BLUE,SKY));k.gap(heading,11);
        LinearLayout trip=k.col();
        k.add(trip,k.text(m.optString("title"),17,INK,true));
        String role=owner?"管理员":viewer?"只读成员":"可编辑成员";
        k.add(trip,k.text(role+" · "+m.optString("device")+(account?" · 已绑定账号":""),13,MUTED,false),3);
        k.flex(heading,trip);k.add(c,heading);
        boolean showOrigin=!TripInvite.ORIGIN.equals(m.optString("origin"))||sync.account.foreign(m)
                ||sync.account.unbound(m)||m.optBoolean("revoked");
        if(showOrigin)note(c,m.optString("origin"));
        if(sync.account.foreign(m)){
            note(c,"原服务器的共享已暂停。可切回原服务，或在迁移后接续。");
            if(sync.account.eligible(m))k.add(c,button("接续原共享",true,()->reconnect(m,()->home("已接续原共享，本机修改已保留。"))),10);
            return;
        }
        if(sync.account.unbound(m)){
            note(c,"请先在原服务器绑定账号。行程和未同步的修改仍在本机。");
            if(sync.account.allowed(m))k.add(c,button("绑定当前账号",true,()->bind(m)),10);
            k.add(c,button("仅本机解绑",false,()->leave(m,true)),9);
            return;
        }
        if(viewer)note(c,"只读模式不上传本机修改。收到新版本时，本机改动会另存到归档。");
        boolean revoked=m.optBoolean("revoked");
        if(revoked)note(c,"该设备已失去授权。本机数据仍保留，请仅本机解绑后使用新邀请码加入。");
        else if(valid){
            long time=m.optLong("time");
            String date=new SimpleDateFormat("MM-dd HH:mm",Locale.CHINA).format(new Date(time));
            LinearLayout state=k.col();k.bg(state,BG,13);k.pad(state,12,11);
            String mode=auto?"自动同步":"手动同步";
            k.add(state,k.text(mode+" · 版本 "+m.optLong("revision")+" · "+date,13,INK,true));
            if(m.has("partialRevision"))note(state,"账本已先核对到版本 "+m.optLong("partialRevision"));
            TextView summary=k.text("正在核对待上传账目…",13,MUTED,true);
            k.add(state,summary,6);k.add(c,state,11);
            sync.dispatch(true,()->sync.review(new ShareTarget(m)),report->{
                summary.setText(report.optString("status"));
                summary.setTextColor(report.optBoolean("attention")?RED:GREEN);
            },error->summary.setText("暂时无法核对本机账目，可返回旅行账本查看。"));
            String issue=sync.notice(uid);
            boolean conflict=m.optBoolean("conflict");
            if(conflict)note(c,auto?"有冲突待核对。无冲突的账目继续同步。":"有冲突待核对，当前为手动同步。");
            if(issue!=null&&!conflict)k.add(c,k.text(issue,13,RED,true),8);
            line(c,button(conflict?"处理冲突":"立即同步",true,()->runSync(uid,null,false)),button(auto?"暂停自动同步":"启用自动同步",false,()->
                task("保存同步偏好…",()->{sync.links.setAuto(uid,!auto);return true;},ok->home(auto?"已暂停，仍可手动同步。":"已开启前台自动同步。"))));
        }else note(c,"原旅行已删除或本机已恢复备份，自动同步已停用。可以先结束旧共享，再重新关联。");
        if(revoked){
            k.add(c,button("仅本机解绑",false,()->leave(m,true)),9);
            return;
        }
        k.gap(c,11);
        if(owner){
            if(valid)option(c,"companions","邀请同行人","",()->invite(m));
            option(c,"devices","管理设备","",()->devices(m));
        }
        LinearLayout actions=details(c,"logout",owner?"结束共享或解绑":"退出共享或解绑");
        if(!showOrigin)note(actions,m.optString("origin"));
        note(actions,"两种方式均保留本机旅行。");
        option(actions,"devices","仅本机解绑","停止这台设备的同步",()->leave(m,true));
        option(actions,"logout",owner?"结束共享":"退出共享",owner?"删除云端共享，所有成员停止同步":
                m.has("session")?"此账号的全部设备都将退出":"再次加入需新的邀请码",()->leave(m,false));
    }
    void reconnect(JSONObject m,Runnable done){
        confirm("接续「"+m.optString("title")+"」？",
            "原服务  "+m.optString("origin")+"\n当前服务  "+sync.account.origin+
            "\n\n确认已迁移同一数据库。将用当前账号和房间编号重新取得设备授权，不会发送原凭据。"+
            "接续后保留本机修改和同步设置。"+(m.optBoolean("auto")?"恢复自动同步后，本机修改可能上传。":""),
            "确认接续",()->task("正在核对房间和权限…",()->sync.account.reconnect(m.getString("uid")),ok->done.run()));
    }
    private void bind(JSONObject m){
        boolean owner=m.optBoolean("owner");
        confirm("绑定当前账号？","将「"+m.optString("title")+"」的"+(owner?"管理员":"同行人")+
            "权限绑定到 "+sync.account.name()+"。换机可恢复，无法改绑到其他账号。"+
            (owner?"绑定后自动备份该云端旅行。":""),"确认绑定",()->
            task("正在绑定…",()->sync.account.bind(m.getString("uid")),this::home));
    }
    EditText field(LinearLayout group,String name,String value,String hint,int length,boolean secret){
        return AccountFields.add(this,group,name,value,hint,length,secret);
    }
    private void forget(String origin){
        confirm("清除创建密钥？",origin+"\n\n下次发起时需重新填写，现有共享及设备授权不变。","清除",()->
            task("正在清除…",()->{sync.links.forgetCreator(origin);return true;},ok->home("已从这台手机清除创建密钥。")));
    }
    private void changeServer(boolean owner,String origin){
        section("选择同步服务",false);
        back=()->form(owner,origin,"");
        LinearLayout c=k.card();k.add(body,c);
        k.pad(c,15,5);
        option(c,"server","使用账号服务器",sync.account.origin,()->form(owner,sync.account.origin,""));
        for(String known:sync.links.creators())if(owner&&!known.equals(sync.account.origin)){
            option(c,"clock","使用已记住的服务",known,()->form(true,known,""));
        }
        LinearLayout custom=k.card();k.add(body,custom,12);
        k.add(custom,k.text("其他共享服务",16,INK,true));
        note(custom,"仅更换本次共享服务，需重填邀请。只填可信 HTTPS 地址，勿填连接串、密钥或 /v1。");
        EditText host=field(custom,"服务器地址",sync.account.origin.equals(origin)?"":origin,"https:// 或公网 IP",0,false);
        Runnable check=()->{
            String input=host.getText().toString();
            task("正在检查服务和证书…",()->{SyncTransport t=new SyncTransport(input);t.health();return t.origin;},url->{
                form(owner,url,"");message("连接成功，已切换至此服务。",false);
            });
        };
        AccountFields.actions(check,host);k.add(custom,button("测试并使用",false,check),12);
        note(custom,"连接测试不会发送旅行、邀请码或创建密钥。");
    }
    private void form(boolean owner,String origin,String invitation){
        boolean pinned=!invitation.isEmpty();
        section(owner?"发起共享":pinned?"确认邀请":"凭码加入",false);
        LinearLayout c=k.card();k.add(body,c);
        ArrayList<String> ids=new ArrayList<>(),titles=new ArrayList<>();
        Spinner spinner=new Spinner(ctx);
        if(owner){
            for(int i=0;i<rows.length();i++){
                JSONObject row=rows.optJSONObject(i);
                if(row==null||linked.contains(row.optString("id")))continue;
                ids.add(row.optString("id"));
                String date=row.optString("date");
                titles.add(row.optString("title")+(date.isEmpty()?"":" · "+date)+(row.optBoolean("archived")?"（已归档）":""));
            }
            if(ids.isEmpty()){note(c,"暂无可共享旅行，请先新建旅行或管理已有共享。");return;}
            if(focused!=null){
                back=this::close;
                k.add(c,k.text(focused.row.optString("title"),20,INK,true));
                String date=focused.row.optString("date");
                if(!date.isEmpty())note(c,date);
            }else{
                k.add(c,k.text("选择一趟旅行",17,INK,true));
                ArrayAdapter<String> a=new ArrayAdapter<>(ctx,android.R.layout.simple_spinner_item,titles);
                a.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
                spinner.setAdapter(a);spinner.setMinimumHeight(k.dp(47));k.add(c,spinner,4);
            }
        }else{
            note(c,"加入后新增独立副本，编辑权限由发起人设置。");
        }
        boolean signed=sync.account.origin.equals(origin)&&sync.account.active();
        EditText label=field(c,"设备名称",signed?sync.account.device():sync.links.deviceName(),"例如  小林的手机",64,false);
        if(signed)note(c,"关联账号  "+sync.account.name());
        boolean saved=!signed&&owner&&sync.links.hasCreator(origin);
        LinearLayout kept=k.col();k.add(c,kept);
        LinearLayout entry=k.col();k.add(c,entry);
        EditText secret=field(entry,owner?"创建密钥":"一次性邀请码或邀请链接",invitation,
            owner?"服务器 TRIPBOOK_ADMIN":"粘贴链接或 22 位一次性码",0,true);
        CheckBox remember=new CheckBox(ctx);
        if(owner){
            remember.setText("在本机加密记住创建密钥");remember.setChecked(true);
            remember.setTextColor(INK);remember.setTextSize(14);k.add(entry,remember,4);
            note(entry,"成功后仅在本机为此服务保存，不随旅行备份。请勿转发。");
        }else if(pinned){
            note(entry,"已填入邀请码，请核实邀请来源。");
        }
        Runnable replace=()->{
            kept.setVisibility(View.GONE);entry.setVisibility(View.VISIBLE);
            secret.setText("");secret.requestFocus();
        };
        if(saved){
            entry.setVisibility(View.GONE);
            k.add(kept,k.text("已在本机加密保存创建密钥",14,GREEN,true),13);
            line(kept,button("更换密钥",false,replace),button("清除密钥",false,()->forget(origin)));
        }
        if(signed&&owner)entry.setVisibility(View.GONE);
        Runnable connect=()->{
            String name=label.getText().toString().trim();
            if(name.isEmpty()){AccountFields.problem(label,"请填写设备名称。");return;}
            String value=secret.getText().toString().trim();
            boolean useAccount=signed;
            boolean reuse=saved&&entry.getVisibility()==View.GONE;
            if(owner&&!useAccount&&!reuse&&!value.matches("[a-zA-Z0-9_-]{32,256}")){
                AccountFields.problem(secret,"请填写正确的服务器创建密钥。");return;
            }
            String key=owner?(reuse?null:value):TripInvite.code(origin,value);
            if(!owner&&key.isEmpty()){
                AccountFields.problem(secret,"请检查邀请码格式，确认邀请链接与当前服务器匹配。");return;
            }
            int i=focused!=null?0:spinner.getSelectedItemPosition();
            String local=owner?(focused!=null?focused.id:ids.get(i)):"";
            boolean keep=owner&&remember.isChecked();
            Runnable send=()->task("正在安全连接…",()->useAccount?
                (owner?sync.account.create(local,name,sync.engine("",false)):sync.account.join(key,name,sync.engine("",false))):
                    sync.connect(origin,name,local,key,keep),m->{
                secret.setText("");
                home(!owner?"已加入「"+m.optString("title")+"」 · "+("viewer".equals(m.optString("role"))?"只读":"可编辑")+"。可回旅行库查看。":
                    m.optBoolean("profileWarning")?"共享已创建，但本机密钥设置未能更新，请检查保存状态。":
                    "已创建共享，点「邀请同行人」发送邀请。");
            },err->{if(err instanceof SyncManager.CreatorFailure)replace.run();});
            String detail=origin+"\n\n"+(useAccount?"将绑定到 "+sync.account.name()+" 并启用云端自动备份。\n":"")+(owner?titles.get(i)+"\n将上传所有方案、行程备注、清单、同行人称呼和账单。照片、聊天和接口密钥留在手机。":
                "将从这个地址下载共享副本。编辑权限由发起人设置。")+"\n\n加入后启用前台自动同步，可随时暂停。请仅连接受信任的服务器。";
            if(pinned)send.run();
            else confirm(owner?"共享这趟旅行？":"加入这趟旅行？",detail,owner?"开始共享":"确认加入",send);
        };
        if(!pinned){
            if(!owner||!saved&&!signed)AccountFields.actions(connect,label,secret);
            else AccountFields.actions(connect,label);
        }
        if(pinned||!TripInvite.ORIGIN.equals(origin))note(c,origin);
        if(pinned)note(c,"加入后自动同步，可随时暂停或退出。");
        k.add(c,button(owner?"确认共享内容":pinned?"确认加入":"加入旅行",true,connect),14);
        if(!pinned){
            LinearLayout panel=k.card();k.pad(panel,15,5);k.add(body,panel,11);
            LinearLayout service=details(panel,"server","同步服务");
            if(TripInvite.ORIGIN.equals(origin))note(service,origin);
            line(service,button("更换服务",false,()->changeServer(owner,origin)),button("测试连接",false,()->
                task("正在检查服务和证书…",()->{new SyncTransport(origin).health();return true;},ok->message("已连接 TripBook 服务。",false))));
        }else k.add(c,button("暂不加入",false,this::close),10);
        k.gap(body,14);
    }
    private void runSync(String uid,SyncSession.Conflict c,boolean mine){
        task("正在核对双方版本…",()->sync.sync(uid,false,c,mine),this::home);
    }
    private void conflict(SyncSession.Conflict c){
        JSONObject m=byId.get(c.id);
        if(m==null){home("请重新选择旅行。");return;}
        Runnable later=()->home("保留未决修改，可稍后继续核对。");
        if(c.fields!=null&&c.fields.length()>0){
            new SyncChoices(this,body,m.optString("title"),c.fields,
                picks->task("正在核对并合并…",()->sync.sync(m.getString("uid"),false,c,false,picks),this::home),
                later,()->wholeVersion(c,m,later)).show(0);
        }else wholeVersion(c,m,later);
    }
    private void wholeVersion(SyncSession.Conflict c,JSONObject m,Runnable later){
        section("使用整趟版本",false);
        LinearLayout card=k.card();k.add(body,card);
        k.add(card,k.text(m.optString("title"),18,INK,true));
        note(card,c.getMessage());
        note(card,"请先核对账本和行程。此操作会用整趟版本替换另一版，另一版仅保存在这台手机的「已归档」。");
        String uid=m.optString("uid");
        k.add(card,button("使用同行人版本",true,()->
            confirm("替换本机这趟旅行？","本机原版将另存为同步前副本。","保留副本并接收",()->runSync(uid,c,false))),18);
        k.add(card,button("使用本机版本",false,()->
            confirm("替换共享版本？","同行人的版本会在本机存成副本。其他成员下次同步时会收到你的版本。","保留副本并上传",()->runSync(uid,c,true))),10);
        k.add(card,button("暂时不改",false,later),10);
        if(c.fields!=null&&c.fields.length()>0)k.add(card,button("返回逐项处理",false,()->conflict(c)),10);
    }
    private static final class Invitation {
        final String code,link;
        final android.graphics.Bitmap qr;
        Invitation(String value,String url,android.graphics.Bitmap image){code=value;link=url;qr=image;}
    }
    private void share(String text){
        // Only send a freshly composed link or the public origin, never the incoming Intent or credentials.
        Intent send=new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,text);
        try{ctx.startActivity(Intent.createChooser(send,"私下分享给同行人"));}
        catch(android.content.ActivityNotFoundException e){message("未找到分享应用，请使用复制。",true);}
    }
    private void invite(JSONObject m){
        if(!sync.account.origin.equals(m.optString("origin"))){invite(m,false);return;}
        AlertDialog dialog=new AlertDialog.Builder(ctx).setTitle("设置邀请权限")
                .setItems(new String[]{"可编辑 · 一起排行程、记账","只读 · 只接收共享更新"},(d,index)->invite(m,index==1))
                .setNegativeButton("取消",null).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
    }
    private void invite(JSONObject m,boolean viewer){
        String origin=m.optString("origin");
        int size=Math.min(1024,Math.min(k.dp(212),ctx.getResources().getDisplayMetrics().widthPixels-k.dp(88)));
        task("正在生成一次性邀请…",()->{
            boolean web=sync.account.origin.equals(origin);
            if(!web){
                try{web=new SyncTransport(origin).supportsInvites();}
                catch(Exception legacy){/* Original Go servers support manual invitations only. */}
            }
            String code=sync.manage(m,"invite",null,viewer?"viewer":null).optString("invite");
            if(!code.matches("[A-Za-z0-9_-]{22}"))throw new SyncTransport.Failure(0,"邀请码格式异常，请检查服务。");
            String link=web?TripInvite.link(origin,code):"";
            android.graphics.Bitmap qr=null;
            if(web)try{qr=InviteQr.bitmap(link,size);}
            catch(IllegalArgumentException unavailable){/* The link and code are still usable. */}
            return new Invitation(code,link,qr);
        },inv->{
            section("邀请同行人",false);
            LinearLayout c=k.card();k.add(body,c);
            k.add(c,k.text(m.optString("title"),18,INK,true));
            note(c,(viewer?"只读":"可编辑")+" · 15 分钟内限用一次。新邀请会使上次邀请失效。");
            boolean web=!inv.link.isEmpty();
            if(web){
                if(inv.qr!=null){
                    ImageView qr=new ImageView(ctx);
                    qr.setImageBitmap(inv.qr);
                    qr.setContentDescription("这趟旅行的一次性邀请二维码");
                    qr.setScaleType(ImageView.ScaleType.CENTER);
                    c.addView(qr,new LinearLayout.LayoutParams(MATCH,size));
                }
                line(c,button("复制链接",false,()->copy("邀请链接",inv.link,true)),button("分享链接",true,()->share(inv.link)));
                note(c,"请私下发送，并确认双方服务器一致。");
                note(details(c,"info","同行人如何加入？"),"安卓用应用内扫一扫，或在「凭码加入」粘贴链接。iPhone 可在 Safari 打开。");
            }else note(c,"此服务未确认支持邀请链接。请同行人在「我的 → 同行同步 → 凭码加入」中选择同一服务，再填写邀请码。");
            LinearLayout manual=k.col();
            if(web){
                TextView more=k.btn("查看单码和服务器地址",null,false);
                hit(more,()->{
                    boolean expand=manual.getVisibility()!=View.VISIBLE;
                    manual.setVisibility(expand?View.VISIBLE:View.GONE);
                    more.setText(expand?"收起单码和服务器地址":"查看单码和服务器地址");
                    if(expand)scroll.post(()->scroll.fullScroll(View.FOCUS_DOWN));
                });
                k.add(c,more,9);manual.setVisibility(View.GONE);
            }
            k.add(c,manual);
            copyField(manual,"一次性邀请码",inv.code,true);
            copyField(manual,"服务器地址",origin,false);
            k.add(manual,button("仅分享服务器地址",false,()->share(origin+"/")),8);
            k.add(c,button("完成",false,()->{if(focused==null)home("");else close();}),12);
        });
    }
    private void copyField(LinearLayout c,String name,String value,boolean sensitive){
        k.add(c,k.text(name,13,MUTED,false),18);
        TextView text=k.text(value,16,INK,true);text.setTextIsSelectable(false);k.add(c,text,4);
        k.add(c,button("复制"+name,false,()->copy(name,value,sensitive)),8);
    }
    void copy(String name,String value,boolean sensitive){
        ClipboardManager cb=(ClipboardManager)ctx.getSystemService(Context.CLIPBOARD_SERVICE);
        ClipData data=ClipData.newPlainText(name,value);
        if(sensitive){
            android.os.PersistableBundle flags=new android.os.PersistableBundle();
            flags.putBoolean("android.content.extra.IS_SENSITIVE",true);
            data.getDescription().setExtras(flags);
        }
        cb.setPrimaryClip(data);message("已复制"+name,false);
    }
    private void devices(JSONObject m){
        task("正在获取有权限的设备…",()->sync.manage(m,"devices",null).getJSONArray("devices"),list->{
            section("管理设备",false);
            LinearLayout c=k.card();k.add(body,c);
            k.add(c,k.text(m.optString("title"),18,INK,true));
            note(c,"已绑定成员的变更对所有设备生效，其他成员按设备管理。已下载的本机数据保留。");
            for(int i=0;i<list.length();i++){
                JSONObject row=list.optJSONObject(i);if(row==null)continue;
                String id=row.optString("id"),name=row.optString("device");
                boolean owner=row.optBoolean("owner"),viewer="viewer".equals(row.optString("role"));
                String detail=(owner?"管理员":viewer?"只读成员":"可编辑成员")+" · "+id.substring(0,Math.min(id.length(),6));
                if(owner)option(c,"devices",name,detail,null);
                else{
                    LinearLayout permissions=details(c,"devices",name,detail);
                    TextView remove=button("移除",false,()->confirm("移除「"+name+"」？","该成员的授权与当前未使用的邀请码将失效。","移除",()->
                        task("正在撤销授权…",()->sync.manage(m,"revoke",id),ignored->devices(m))));
                    remove.setTextColor(RED);k.bg(remove,0xffffede3,14);
                    if(sync.account.origin.equals(m.optString("origin"))){
                        String action=viewer?"允许编辑":"设为只读";
                        line(permissions,button(action,false,()->confirm(action+"？",name+(viewer?" 将可修改共享行程和账本。":" 将只能接收更新，本地修改不会上传。"),action,()->
                            task("正在更新权限…",()->sync.manage(m,"role",id,viewer?"editor":"viewer"),ignored->devices(m)))),remove);
                    }else k.add(permissions,remove,8);
                }
            }
        });
    }
    private void leave(JSONObject m,boolean local){
        boolean owner=m.optBoolean("owner");
        String action=local?"仅本机解绑":owner?"结束共享":"退出共享";
        boolean bound=m.has("session");
        String warn=local?(bound?"仅解除这台设备的关联，可在账号中恢复。":"只删除本机设备凭证，服务器上的数据和其他设备权限都会保留。"+(owner?"你将失去此共享的管理权限，能连接时建议先结束共享。":"再次加入需新邀请码。")):
            owner?"将删除服务器上的这趟旅行和全部设备授权，其他人的未同步修改不会上传。独立云端备份仍保留。":
            (bound?"该账号全部设备将退出这趟共享。":"本机将停止同步。")+"再次加入需要新的邀请码。";
        confirm(action+"？",m.optString("title")+"\n\n"+warn+"本机旅行将保留。",action,()->
            task("正在处理…",()->{
                if(local&&bound&&!m.optBoolean("revoked"))sync.account.detach(m);
                else if(local)sync.links.forget(m.getString("uid"));
                else sync.manage(m,"leave",null);
                return true;
            },ok->home("已"+action+"，本机旅行仍然保留。")));
    }
}
