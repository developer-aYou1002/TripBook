package cn.niko.tripbook;

import android.text.InputType;
import android.util.Patterns;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONObject;
import static cn.niko.tripbook.Kit.*;

/** Shares the protected native sheet and serialized worker with SyncPanel.
 * OTP and account operations never pass through the offline planner. */
final class AccountPanel {
    private static final String SCOPE="包含全部方案、行程、同行人称呼、清单和账本。照片、聊天和密钥留在本机。";
    private final SyncPanel p;
    private final SyncManager sync;
    private final AccountStore account;
    private final MainActivity ctx;
    private final LinearLayout body;
    private final Kit k;
    AccountPanel(SyncPanel panel,SyncManager manager,LinearLayout container,MainActivity activity){
        p=panel;sync=manager;account=sync.account;body=container;ctx=activity;k=p.k;
    }
    private LinearLayout card(String title){
        LinearLayout c=k.card();
        k.add(body,c,body.getChildCount()==0?0:11);
        k.add(c,k.text(title,17,INK,true));
        return c;
    }
    private void nested(String title){
        p.section(title,false);p.back=()->open("");
    }
    private <T> void run(String label,SyncManager.Task<T> task,Consumer<T> done){
        p.task(label,task,done,failure->{if(!account.active())login();});
    }
    private void submit(String label,SyncManager.Task<String> task){
        run(label,task,this::open);
    }
    private String date(long value){
        return new SimpleDateFormat("yyyy.MM.dd HH:mm",Locale.CHINA).format(new Date(value));
    }
    private static String role(JSONObject item){
        return item.optBoolean("owner")?"管理员":"viewer".equals(item.optString("role"))?"只读":"可编辑";
    }
    private void login(){
        p.section("账号与云端",true);
        LinearLayout c=card("用邮箱登录");
        p.note(c,"首次验证邮箱即注册。登录后可在其他手机恢复云端旅行。");
        EditText email=p.field(c,"邮箱地址","","输入常用邮箱",254,false);
        email.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        TextView send=p.button("发送验证码",true,()->{
            String address=email.getText().toString().trim();
            if(!Patterns.EMAIL_ADDRESS.matcher(address).matches()){p.message("请填写正确的邮箱地址。",true);return;}
            run("正在发送验证码…",()->account.send(address),sent->{
                if(sent)verify(address);else p.message("发送失败，请稍后再试。",true);
            });
        });
        k.add(c,send,16);
        LinearLayout tip=card("也可以继续使用本机旅行库");
        p.note(tip,"登录不会自动上传本机旅行。未登录时，行程、记账、文件夹备份和扫码加入仍可使用。");
        k.add(tip,p.button("继续使用本机旅行库",false,p::close),12);
    }
    private void verify(String address){
        p.section("验证邮箱",false);p.back=this::login;
        LinearLayout c=card("查看邮箱验证码");
        p.note(c,"已发送至 "+address+"。未收到时也请检查垃圾邮件。");
        EditText code=p.field(c,"六位验证码","","输入验证码",6,true);
        code.setInputType(InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        EditText device=p.field(c,"这台设备的名称",account.device(),"例如  我的手机",64,false);
        p.note(c,"这个名称会显示在登录设备和共享成员列表中。请勿使用邮箱等私人信息。");
        k.add(c,p.button("验证并登录",true,()->{
            String otp=code.getText().toString().trim(),name=device.getText().toString().trim();
            if(!otp.matches("[0-9]{6}")){p.message("请输入六位数字验证码。",true);return;}
            if(name.isEmpty()){p.message("请填写设备名称。",true);return;}
            p.task("正在验证…",()->account.verify(address,otp,name),result->{
                code.setText("");open("已登录。选择下方操作开始同步或恢复旅行。");
            });
        }),15);
        TextView resend=p.button("重新发送",false,()->p.task("正在发送…",()->account.send(address),
                sent->{if(sent)verify(address);else p.message("请稍后再试。",true);}));
        p.line(c,resend,p.button("更换邮箱",false,this::login));
        resend.setEnabled(false);resend.setAlpha(.6f);
        resend.post(new Runnable(){
            int seconds=60;
            public void run(){
                if(!resend.isAttachedToWindow())return;
                if(seconds<=0){resend.setText("重新发送");resend.setEnabled(true);resend.setAlpha(1);return;}
                resend.setText(seconds--+" 秒后重发");resend.postDelayed(this,1000);
            }
        });
        code.requestFocus();
    }
    void open(String banner){
        if(!account.active()){
            login();if(!banner.isEmpty())p.message(banner,false);return;
        }
        p.section("账号与云端",true);
        LinearLayout header=card(account.email());
        k.bg(header,SKY,20);
        k.add(header,k.text("当前设备  ·  "+account.device(),13,BLUE,true),8);
        p.line(header,p.button("登录设备",false,this::devices),p.button("退出登录",false,this::logout));
        LinearLayout cloud=card("我的云端旅行");
        p.note(cloud,"只同步选中的旅行。其他设备可在这里恢复，恢复后自动接收前台更新。");
        k.add(cloud,p.button("云端旅行与换机恢复",true,this::rooms),13);
        p.line(cloud,p.button("开启同步",false,()->picker(false)),p.button("绑定已有共享",false,this::bind));
        LinearLayout backups=card("云端备份");
        p.note(backups,"云端旅行更新时自动为管理员保留版本。每个账号合计保留最近 30 份自动和手动备份。");
        p.line(backups,p.button("手动备份",true,()->picker(true)),p.button("历史版本",false,this::history));
        p.note(body,SCOPE+" 完整资料请继续使用文件夹备份。");
        if(!banner.isEmpty())p.message(banner,false);
    }
    private void logout(){
        nested("退出登录");
        LinearLayout c=card("退出 "+account.email()+"？");
        p.note(c,"这台设备将停止账号同步，并移除本机登录凭证。未上传的修改仍在手机上，建议先完成同步。未绑定的游客共享不受影响。");
        p.note(c,"本机行程和账本仍可查看。若要把手机交给他人，请另行处理本机资料。");
        k.add(c,p.button("确认退出登录",true,()->submit("正在退出…",()->account.logout(false))),14);
        k.add(c,p.button("离线清除本机登录",false,()->p.confirm("仅清除本机登录？","服务器上的登录仍可能有效。请在其他设备的「登录设备」里远程退出本机。","仅本机退出",
                ()->submit("正在清除…",()->account.logout(true)))),10);
    }
    private void devices(){
        nested("登录设备");
        run("正在读取登录设备…",account::me,result->{
            JSONArray list=result.optJSONArray("sessions");
            if(list==null||list.length()==0){p.message("未获取到登录设备，请重新进入。",true);return;}
            p.note(body,"远程退出会停用该设备的账号同步。设备上已下载的旅行和独立的游客授权仍保留。");
            for(int i=0;i<list.length();i++){
                JSONObject row=list.optJSONObject(i);if(row==null)continue;
                String name=row.optString("device");
                boolean current=row.optBoolean("current");
                LinearLayout c=card(name+(current?" · 本机":""));
                p.note(c,"登录时间  "+date(row.optLong("added")));
                if(current)p.note(c,"本次登录有效至  "+date(result.optLong("expires")));
                else k.add(c,p.button("远程退出",false,()->p.confirm("退出「"+name+"」？","此设备需要重新验证邮箱才能登录。","远程退出",()->
                    run("正在撤销登录…",()->account.revoke(row.getString("id")),ok->devices()))),10);
            }
        });
    }
    private void rooms(){
        nested("我的云端旅行");
        run("正在获取云端旅行…",()->{
            JSONObject cloud=account.list();
            Map<String,JSONObject> bound=new HashMap<>();
            for(JSONObject m:sync.links.list())if(AccountStore.allowed(m))bound.put(m.getString("room"),m);
            JSONArray rooms=cloud.getJSONArray("rooms");
            for(int i=0;i<rooms.length();i++){
                JSONObject row=rooms.getJSONObject(i);
                row.put("local",bound.get(row.getString("room")));
            }
            return rooms;
        },list->{
            if(list.length()==0){
                LinearLayout c=card("暂时没有云端旅行");
                p.note(c,"在原设备上「开启同步」或「绑定已有共享」，再用同一个邮箱在这里恢复。");
                p.line(c,p.button("开启同步",true,()->picker(false)),p.button("绑定已有共享",false,this::bind));
            }
            for(int i=0;i<list.length();i++){
                JSONObject row=list.optJSONObject(i);if(row==null)continue;
                String title=row.optString("title");
                LinearLayout c=card(title);
                p.note(c,role(row)+" · 云端版本 "+row.optLong("revision"));
                JSONObject saved=row.optJSONObject("local");
                if(saved==null)k.add(c,p.button("恢复到这台设备",true,()->p.confirm("恢复「"+title+"」？",
                        "将在旅行库新增副本并开启前台同步。原有同名旅行保留。","恢复并同步",()->
                        submit("正在恢复…",()->account.restore(row.getString("room"),sync.engine("",false))))),11);
                else{
                    String state=saved.optBoolean("conflict")?"待处理冲突":saved.optBoolean("auto")?"已启用自动同步":"已暂停自动同步";
                    k.add(c,k.text("已在本机 · "+state,14,GREEN,true),10);
                    p.note(c,"在对应旅行总览中管理同行人和同步。");
                }
            }
        });
    }
    private void picker(boolean backup){
        nested(backup?"手动备份":"开启云端同步");
        run("正在核对本机旅行…",sync.links::list,list->{
            JSONArray rows=ctx.accountRows();
            if(rows==null){p.message("请先返回「我的」重试。",true);return;}
            Map<String,JSONObject> bound=new HashMap<>();
            for(JSONObject m:list)if(m.optBoolean("valid"))bound.put(m.optString("id"),m);
            p.note(body,(backup?"选择本机旅行，独立备份当前版本。":"选择未共享的旅行。已有共享请使用「绑定已有共享」。")+"\n"+SCOPE);
            int count=0;
            for(int i=0;i<rows.length();i++){
                JSONObject row=rows.optJSONObject(i);
                if(row==null||(!backup&&bound.containsKey(row.optString("id"))))continue;
                count++;
                String local=row.optString("id"),title=row.optString("title"),date=row.optString("date");
                LinearLayout c=card(title+(row.optBoolean("archived")?" · 已归档":""));
                if(!date.isEmpty())p.note(c,date);
                String label=backup?"备份当前版本":"开启同步";
                k.add(c,p.button(label,false,()->p.confirm(label+"？","「"+title+"」将上传至 "+account.email()+"。"+SCOPE+
                    (backup?"本次备份不会改变共享或同步设置。":"后续编辑会自动同步并保留云端备份。"),label,()->submit("正在上传…",()->{
                        if(backup)return account.backup(local,sync.engine("",false));
                        account.create(local,account.device(),sync.engine("",false));
                        return "已开启账号同步，可在旅行总览邀请同行人。";
                    }))),10);
            }
            if(count==0){
                LinearLayout c=card("暂无可选择的旅行");
                if(!backup)k.add(c,p.button("绑定已有共享",true,this::bind),10);
            }
        });
    }
    private void bind(){
        nested("绑定已有共享");
        run("正在核对设备授权…",sync.links::list,list->{
            p.note(body,"可绑定默认服务上的未关联共享。管理员绑定后会生成首份云端备份。成员权限由发起人管理。");
            int count=0;
            for(JSONObject m:list){
                if(!AccountStore.allowed(m)||m.has("session"))continue;
                count++;
                String title=m.optString("title");
                LinearLayout c=card(title);
                p.note(c,role(m)+" · "+m.optString("device")+" · 版本 "+m.optLong("revision"));
                k.add(c,p.button("绑定当前账号",false,()->p.confirm("绑定「"+title+"」？",
                    "将把当前授权绑定到 "+account.email()+"，可在新设备恢复。绑定后不能改绑其他账号。","确认绑定",()->
                    submit("正在绑定…",()->account.bind(m.getString("uid"))))),10);
            }
            if(count==0)p.note(card("没有待绑定的共享"),"已登录后使用账号创建的旅行已自动绑定。扫码加入的旅行可在这里绑定。");
        });
    }
    private void history(){
        nested("云端备份 · 历史版本");
        run("正在获取版本列表…",()->account.list().getJSONArray("backups"),list->{
            p.note(body,"恢复会新增独立的本机旅行，不覆盖原内容，也不会自动共享。");
            if(list.length()==0)k.add(card("暂无备份"),p.button("手动备份",true,()->picker(true)),12);
            for(int i=0;i<list.length();i++){
                JSONObject row=list.optJSONObject(i);if(row==null)continue;
                String title=row.optString("title"),time=date(row.optLong("created"));
                LinearLayout c=card(title);
                p.note(c,time+" · "+(row.isNull("revision")?"手动备份":"自动备份 · 版本 "+row.optLong("revision")));
                TextView remove=p.button("删除",false,()->p.confirm("删除这份备份？",title+"\n"+time+"\n删除后无法恢复。本机和共享旅行不会改变。","删除备份",
                    ()->run("正在删除…",()->account.delete(row.getString("id")),ok->history())));
                remove.setTextColor(RED);k.bg(remove,0xffffede3,14);
                p.line(c,p.button("恢复副本",true,()->p.confirm("恢复独立副本？",title+"\n"+time+"\n将作为新旅行保存在本机。","恢复",
                    ()->submit("正在恢复…",()->account.read(row.getString("id"),sync.engine("",false))))),remove);
            }
        });
    }
}
