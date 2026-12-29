package cn.niko.tripbook;

import android.app.AlertDialog;
import android.app.Dialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.text.InputFilter;
import android.text.InputType;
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
    private final Kit k;
    private Dialog dialog;
    private LinearLayout body;
    private TextView status,title,close;
    private ScrollView scroll;
    private JSONArray rows;
    private final Set<String> linked=new HashSet<>();
    private boolean busy;
    private String address="",device="我的手机";
    private Runnable back;

    SyncPanel(MainActivity a,SyncManager s){ctx=a;sync=s;k=new Kit(ctx,null);}
    boolean showing(){return dialog!=null&&dialog.isShowing();}
    void close(){if(dialog!=null)dialog.dismiss();dialog=null;}
    private void nav(){if(!busy)back.run();}
    void open(JSONArray trips){
        if(showing()||trips==null)return;
        rows=trips;
        dialog=new Dialog(ctx,android.R.style.Theme_Material_Light_Dialog_NoActionBar);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        dialog.setCanceledOnTouchOutside(false);
        dialog.setOnKeyListener((d,code,e)->{
            if(code!=KeyEvent.KEYCODE_BACK)return false;
            if(e.getAction()==KeyEvent.ACTION_UP)nav();
            return true;
        });
        LinearLayout frame=k.col();k.bg(frame,BG,22);
        LinearLayout bar=k.row();k.pad(bar,15,7);
        title=k.text("同行同步",19,INK,true);k.flex(bar,title);
        close=k.text("完成",15,BLUE,true);k.pad(close,10,12);hit(close,this::nav);k.add(bar,close);k.add(frame,bar);
        status=k.text("",13,GREEN,true);k.pad(status,16,8);k.add(frame,status);
        body=k.col();k.pad(body,13,9);
        scroll=new ScrollView(ctx);scroll.addView(body,MATCH,WRAP);
        frame.addView(scroll,new LinearLayout.LayoutParams(MATCH,0,1));
        dialog.setContentView(frame);
        Window w=dialog.getWindow();w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        w.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
        w.setLayout(Math.min(k.dp(510),ctx.getResources().getDisplayMetrics().widthPixels-k.dp(16)),
            (int)(ctx.getResources().getDisplayMetrics().heightPixels*.87));
        home("");
    }
    private void hit(View v,Runnable r){k.touch(v);v.setOnClickListener(x->{if(!busy)r.run();});}
    private TextView button(String name,boolean primary,Runnable r){
        TextView b=k.btn(name,null,primary);hit(b,r);return b;
    }
    private void line(LinearLayout group,View left,View right){
        LinearLayout row=k.row();k.flex(row,left);k.gap(row,8);k.flex(row,right);k.add(group,row,11);
    }
    private void note(LinearLayout group,String text){k.add(group,k.text(text,13,MUTED,false),7);}
    private void message(String text,boolean error){
        status.setVisibility(text.isEmpty()?View.GONE:View.VISIBLE);status.setText(text);
        status.setTextColor(error?RED:GREEN);status.setBackgroundColor(error?0xfffdefe8:0xffe1f3eb);
    }
    private void section(String name,boolean top){
        body.removeAllViews();scroll.scrollTo(0,0);
        title.setText(name);close.setText(top?"完成":"返回");
        back=top?this::close:()->home("");
        message("",false);
    }
    private void confirm(String name,String detail,String action,Runnable r){
        AlertDialog a=new AlertDialog.Builder(ctx).setTitle(name).setMessage(detail)
                .setNegativeButton("取消",null).setPositiveButton(action,(d,i)->r.run()).create();
        a.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);a.show();
    }
    private void idle(){busy=false;dialog.setCancelable(true);close.setEnabled(true);close.setAlpha(1);}
    private <T> void task(String label,SyncManager.Task<T> fn,Consumer<T> done){
        if(busy||!showing())return;
        View focus=dialog.getCurrentFocus();
        if(focus!=null)((InputMethodManager)ctx.getSystemService(Context.INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(focus.getWindowToken(),0);
        busy=true;dialog.setCancelable(false);close.setEnabled(false);close.setAlpha(.35f);message(label,false);
        Dialog current=dialog;
        sync.submit(fn,x->{
            if(current!=dialog||!showing())return;idle();message("",false);done.accept(x);
        },e->{
            if(current!=dialog||!showing())return;idle();
            if(e instanceof SyncSession.Conflict)conflict((SyncSession.Conflict)e);
            else message(SyncManager.reason(e),true);
        });
    }
    private final Map<String,JSONObject> byId=new HashMap<>();
    private void home(String banner){
        section("同行同步",true);
        task("读取本机设置…",()->sync.links.list(),list->{
            linked.clear();byId.clear();
            LinearLayout intro=k.card();
            k.add(intro,k.text(list.isEmpty()?"只保存在这台手机":"与同行人一起规划",19,INK,true));
            note(intro,list.isEmpty()?"选一趟旅行共享。安卓输入地址和邀请码，iPhone 用 Safari 打开配套网页后凭码加入。":"退出此面板后，前台约每 10 秒自动同步。编辑中和退到后台时暂停。");
            line(intro,button("发起共享",true,()->form(true)),button("凭码加入",false,()->form(false)));
            k.add(body,intro);
            for(JSONObject m:list){
                if(m.optBoolean("valid")){linked.add(m.optString("id"));byId.put(m.optString("id"),m);}
                card(m);
            }
            note(body,"共享行程、清单、同行人称呼与账目。聊天记录、照片、接口密钥和其他旅行留在本机。");
            note(body,"请使用自己或同行人部署的 TripBook 服务。管理员可以读取共享内容。");
            if(!banner.isEmpty())message(banner,false);
        });
    }
    private void card(JSONObject m){
        String uid=m.optString("uid");
        boolean valid=m.optBoolean("valid"),auto=m.optBoolean("auto"),owner=m.optBoolean("owner");
        LinearLayout c=k.card();k.add(body,c,11);
        k.add(c,k.text(m.optString("title"),17,INK,true));
        note(c,(owner?"发起人":"同行人")+" · "+m.optString("device")+"\n"+m.optString("origin"));
        boolean revoked=m.optBoolean("revoked");
        if(revoked)note(c,"该设备已失去授权。本机数据仍保留，请仅本机解绑后使用新邀请码加入。");
        else if(valid){
            long time=m.optLong("time");
            String date=new SimpleDateFormat("MM-dd HH:mm",Locale.CHINA).format(new Date(time));
            note(c,"最近同步版本  "+m.optLong("revision")+"  ·  "+date);
            String issue=sync.notice(uid);
            if(m.optBoolean("conflict"))issue="双方修改有冲突，自动同步已暂停。";
            if(issue!=null)k.add(c,k.text(issue,13,RED,true),8);
            if(m.optBoolean("conflict"))k.add(c,button("查看并处理冲突",true,()->runSync(uid,null,false)),10);
            else line(c,button("立即同步",true,()->runSync(uid,null,false)),button(auto?"暂停自动同步":"启用自动同步",false,()->
                task("保存同步偏好…",()->{sync.links.setAuto(uid,!auto);return true;},ok->home(auto?"已暂停，仍可手动同步。":"已开启前台自动同步。"))));
        }else note(c,"原旅行已删除或本机已恢复备份，自动同步已停用。可以先结束旧共享，再重新关联。");
        if(owner&&!revoked){
            if(valid){
                line(c,button("生成邀请码",false,()->invite(m)),button("管理设备",false,()->devices(m)));
                k.add(c,button("邀请 iPhone 同行人",false,()->webInvite(m)),8);
            }
            else k.add(c,button("管理设备",false,()->devices(m)),10);
        }
        TextView end=button(owner?"结束共享":"退出共享",false,()->leave(m,false));end.setTextColor(RED);k.bg(end,WHITE,10);
        TextView forget=button("仅本机解绑",false,()->leave(m,true));
        if(revoked)k.add(c,forget,9);else line(c,end,forget);
    }
    private EditText field(LinearLayout group,String name,String value,String hint,int length,boolean secret){
        k.add(group,k.text(name,14,INK,true),14);
        EditText v=new EditText(ctx);v.setTextColor(INK);v.setTextSize(15);v.setHintTextColor(MUTED);
        v.setSingleLine();v.setSaveEnabled(false);v.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        v.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS|(secret?InputType.TYPE_TEXT_VARIATION_PASSWORD:0));
        v.setFilters(new InputFilter[]{new InputFilter.LengthFilter(length)});
        v.setText(value);v.setHint(hint);v.setContentDescription(name);
        k.bg(v,BG,11);k.pad(v,11,13);k.add(group,v,6);return v;
    }
    private void form(boolean owner){
        section(owner?"发起共享":"凭码加入",false);
        LinearLayout c=k.card();k.add(body,c);
        k.add(c,k.text("连接 TripBook",17,INK,true));
        note(c,"支持自建 HTTPS 服务或 Neon Functions。填写应用根地址，不要填数据库连接串、密钥或 /v1 路径。测试连接不会发送行程和密钥。");
        EditText host=field(c,"服务器地址",address,"https:// 或直接填 IP",300,false);
        k.add(c,button("测试连接",false,()->{
            String input=host.getText().toString();
            task("检查协议和证书…",()->{SyncTransport t=new SyncTransport(input);t.health();return t.origin;},url->{
                address=url;host.setText(url);message("已连接 TripBook 服务 · 协议 1",false);
            });
        }),9);
        EditText label=field(c,"设备名称",device,"例如  小林的手机",64,false);
        ArrayList<String> ids=new ArrayList<>(),titles=new ArrayList<>();
        Spinner spinner=new Spinner(ctx);
        if(owner){
            for(int i=0;i<rows.length();i++){
                JSONObject row=rows.optJSONObject(i);
                if(row==null||linked.contains(row.optString("id")))continue;
                ids.add(row.optString("id"));
                titles.add(row.optString("title")+" · "+row.optString("date")+(row.optBoolean("archived")?"（已归档）":""));
            }
            if(ids.isEmpty()){note(c,"暂无可共享旅行，请先新建旅行或管理已有共享。");return;}
            k.add(c,k.text("选择一趟旅行",14,INK,true),14);
            ArrayAdapter<String> a=new ArrayAdapter<>(ctx,android.R.layout.simple_spinner_item,titles);
            a.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
            spinner.setAdapter(a);spinner.setMinimumHeight(k.dp(47));k.add(c,spinner,4);
        }
        EditText secret=field(c,owner?"创建密钥":"一次性邀请码","",owner?"服务器 TRIPBOOK_ADMIN":"同行人提供的 22 位邀请码",256,true);
        note(c,owner?"仅本次使用创建密钥，不保存在手机。请勿将密钥发给同行人。":"加入后新增一趟独立旅行，已有同名行程仍会保留。");
        k.add(c,button(owner?"确认共享内容":"加入旅行",true,()->{
            String url,name=label.getText().toString().trim(),key=secret.getText().toString().trim();
            try{url=SyncTransport.origin(host.getText().toString());}
            catch(Exception e){message(SyncManager.reason(e),true);return;}
            if(name.isEmpty()||!key.matches(owner?"[A-Za-z0-9_-]{32,256}":"[A-Za-z0-9_-]{22}")){
                message(owner?"请填写设备名称和正确的服务器创建密钥。":"请填写设备名称和完整的 22 位邀请码。",true);return;
            }
            int i=spinner.getSelectedItemPosition();
            String local=owner?ids.get(i):"";
            String detail=url+"\n\n"+(owner?titles.get(i)+"\n将上传所有方案、行程备注、清单、同行人称呼和账单。照片、聊天和接口密钥留在手机。":"将从这个地址下载共享副本，之后双方都能编辑。")+"\n\n加入后启用前台自动同步，可随时暂停。请仅连接受信任的服务器。";
            confirm(owner?"共享这趟旅行？":"加入这趟旅行？",detail,owner?"开始共享":"确认加入",()->
                task("正在安全连接…",()->sync.connect(url,name,local,key),m->{
                    secret.setText("");address=url;device=name;
                    home(owner?"已创建共享，点「生成邀请码」邀请同行人。":"已加入「"+m.optString("title")+"」，可回旅行库查看。");
                }));
        }),14);
        k.gap(body,14);
    }
    private void runSync(String uid,SyncSession.Conflict c,boolean mine){
        task("正在核对双方版本…",()->sync.sync(uid,false,c,mine),this::home);
    }
    private void conflict(SyncSession.Conflict c){
        JSONObject m=byId.get(c.id);
        if(m==null){home("请重新选择旅行。");return;}
        section("需要你选择版本",false);
        LinearLayout card=k.card();k.add(body,card);
        k.add(card,k.text(m.optString("title"),18,INK,true));
        note(card,c.getMessage());
        note(card,"本次决定会应用整趟旅行。另一版会在这台手机的「已归档」中保留为独立副本，可能计入总账。");
        String uid=m.optString("uid");
        k.add(card,button("使用同行人版本",true,()->
            confirm("替换本机这趟旅行？","本机原版将另存为同步前副本。","保留副本并接收",()->runSync(uid,c,false))),18);
        k.add(card,button("使用本机版本",false,()->
            confirm("替换共享版本？","同行人的版本会在本机存成副本。其他成员下次同步时会收到你的版本。","保留副本并上传",()->runSync(uid,c,true))),10);
        k.add(card,button("暂时不改",false,()->home("未覆盖任一端。处理冲突前暂停本趟自动同步。")),10);
    }
    private void webInvite(JSONObject m){
        task("正在检查同一地址的网页版…",()->new SyncTransport(m.getString("origin")).webAddress(),url->{
            section("邀请 iPhone 同行人",false);
            LinearLayout first=k.card();k.add(body,first);
            k.add(first,k.text("1   发送网页地址",17,INK,true));
            note(first,"同行人用 Safari 打开链接，点「共享」→「添加到主屏幕」，再从桌面打开旅行手记。");
            TextView host=k.text(url,14,INK,false);k.pad(host,12,10);k.bg(host,BG,10);k.add(first,host,12);
            line(first,button("复制地址",false,()->copy("网页地址",url,false)),button("分享地址",true,()->{
                // Only the verified public origin is shareable; keep names, codes and keys private.
                Intent send=new Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT,"请用 Safari 打开旅行手记，添加到主屏幕后从桌面打开，再凭码加入。\n"+url);
                try{ctx.startActivity(Intent.createChooser(send,"分享旅行手记网页地址"));}
                catch(android.content.ActivityNotFoundException e){message("未找到分享应用，可以复制地址。",true);}
            }));
            LinearLayout second=k.card();k.add(body,second,12);
            k.add(second,k.text("2   私下发送邀请码",17,INK,true));
            k.add(second,k.text(m.optString("title"),15,BLUE,true),10);
            note(second,"等对方准备好后再生成。对方可查看和编辑这趟旅行。邀请码 15 分钟内有效，仅可用一次，新码会替换旧码。");
            k.add(second,button("生成一次性邀请码",true,()->task("生成一次性邀请…",()->sync.manage(m,"invite",null),result->{
                String code=result.optString("invite");
                if(!code.matches("[A-Za-z0-9_-]{22}")){message("邀请码格式异常，请检查服务。",true);return;}
                second.removeAllViews();
                k.add(second,k.text("2   私下发送邀请码",17,INK,true));
                copyField(second,"一次性邀请码",code,true);
                note(second,"对方选择「凭码加入」。15 分钟内限用一次，请勿转发创建密钥。");
                k.add(second,button("完成",true,()->home("")),14);
                scroll.post(()->scroll.fullScroll(View.FOCUS_DOWN));
            })),14);
        });
    }
    private void invite(JSONObject m){
        task("生成一次性邀请…",()->sync.manage(m,"invite",null),result->{
            section("邀请同行人",false);
            LinearLayout c=k.card();k.add(body,c);
            k.add(c,k.text(m.optString("title"),18,INK,true));
            note(c,"请同行人在「我的 → 同行同步 → 凭码加入」中填写以下两项。获邀设备能查看并编辑这趟旅行。");
            String code=result.optString("invite");
            if(!code.matches("[A-Za-z0-9_-]{22}")){message("邀请码格式异常，请检查服务。",true);return;}
            copyField(c,"服务器地址",m.optString("origin"),false);
            copyField(c,"一次性邀请码",code,true);
            note(c,"15 分钟内有效，只能使用一次。再次生成会让旧码失效，请私下发送。");
            k.add(c,button("完成",true,()->home("")),15);
        });
    }
    private void copyField(LinearLayout c,String name,String value,boolean sensitive){
        k.add(c,k.text(name,13,MUTED,false),18);
        TextView text=k.text(value,16,INK,true);text.setTextIsSelectable(false);k.add(c,text,4);
        k.add(c,button("复制"+name,false,()->copy(name,value,sensitive)),8);
    }
    private void copy(String name,String value,boolean sensitive){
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
            k.add(c,k.text(m.optString("title"),18,INK,true));note(c,"移除后无法继续同步，已经下载的本机数据会保留。");
            for(int i=0;i<list.length();i++){
                JSONObject row=list.optJSONObject(i);if(row==null)continue;
                String id=row.optString("id"),name=row.optString("device");
                boolean owner=row.optBoolean("owner");
                LinearLayout line=k.row();
                k.flex(line,k.text(name+"\n"+(owner?"发起人":"同行人")+" · "+id.substring(0,Math.min(id.length(),6)),14,INK,true));
                if(!owner)k.add(line,button("移除",false,()->confirm("移除「"+name+"」？","其设备授权与当前未使用的邀请码将失效。","移除",()->
                    task("正在撤销授权…",()->sync.manage(m,"revoke",id),ignored->devices(m)))));
                k.add(c,k.divider(),13);k.add(c,line,12);
            }
        });
    }
    private void leave(JSONObject m,boolean local){
        boolean owner=m.optBoolean("owner");
        String action=local?"仅本机解绑":owner?"结束共享":"退出共享";
        String warn=local?"只删除本机设备凭证，服务器上的数据和其他设备权限都会保留。"+(owner?"你将失去此共享的管理权限，能连接时建议先结束共享。":"再次加入需新邀请码。"):
            owner?"将删除服务器上的这趟旅行和全部设备授权，其他人的未同步修改不会上传。":"本机将停止同步，再次加入需要新的邀请码。";
        confirm(action+"？",m.optString("title")+"\n\n"+warn+"本机旅行将保留。",action,()->
            task("正在处理…",()->{
                if(local)sync.links.forget(m.getString("uid"));
                else sync.manage(m,"leave",null);
                return true;
            },ok->home("已"+action+"，本机旅行仍然保留。")));
    }
}
