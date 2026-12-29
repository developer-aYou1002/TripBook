package cn.niko.tripbook;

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
 * Login secrets and account operations never pass through the offline planner. */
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
    private EditText username(LinearLayout c,String user){
        return p.field(c,"用户名",user,"3–24 个字，不区分英文大小写",0,false);
    }
    private EditText password(LinearLayout c,String label,String hint){
        return p.field(c,label,"",hint,0,true);
    }
    private void reveal(LinearLayout c,EditText... fields){
        android.widget.CheckBox box=new android.widget.CheckBox(ctx);
        box.setText("显示密码");box.setTextSize(14);box.setTextColor(MUTED);
        box.setSaveEnabled(false);box.setMinHeight(k.dp(42));
        box.setOnCheckedChangeListener((v,visible)->{
            for(EditText field:fields){
                int cursor=field.getSelectionEnd();
                field.setTransformationMethod(visible?null:android.text.method.PasswordTransformationMethod.getInstance());
                if(cursor>=0)field.setSelection(Math.min(cursor,field.length()));
            }
        });
        k.add(c,box,1);
    }
    private EditText device(LinearLayout c){
        return p.field(c,"设备名称",account.device(),"如  我的手机",64,false);
    }
    private boolean problem(EditText field,String error){
        p.message(error,true);field.requestFocus();return false;
    }
    private boolean validName(EditText field,String name){
        return AccountInput.username(name)||problem(field,"用户名需为 3–24 个字，可用汉字、英文字母、数字、下划线和短横线，不能全是符号。");
    }
    private boolean validPassword(EditText field,String value,EditText repeat){
        if(!AccountInput.password(value))return problem(field,"密码需为 10–128 个字符，不能全是空白。");
        return repeat==null||value.contentEquals(repeat.getText())||problem(repeat,"两次输入的密码不一致。");
    }
    private boolean validDevice(EditText field,String value){
        return !value.isEmpty()&&!value.matches("(?s).*\\p{Cc}.*")||problem(field,"请填写设备名称。");
    }
    private void login(){login("");}
    private void login(String user){
        p.section("账号与云端",true);
        LinearLayout c=card("登录旅行手记");
        EditText name=username(c,user);
        EditText pass=password(c,"密码","输入密码");
        reveal(c,pass);
        EditText phone=device(c);
        k.add(c,p.button("登录",true,()->{
            String username=AccountInput.trim(name.getText().toString());
            String password=pass.getText().toString(),device=AccountInput.trim(phone.getText().toString());
            if(!validName(name,username)||!validPassword(pass,password,null)||!validDevice(phone,device))return;
            p.task("正在登录…",()->account.signIn(username,password,device,false),unused->{
                pass.setText(""); open("已登录，可恢复云端旅行或开启同步。");
            });
        }),13);
        p.line(c,p.button("注册账号",false,()->register(false,name.getText().toString())),
            p.button("忘记密码",false,()->reset(name.getText().toString())));
        LinearLayout tip=card("继续使用本机旅行库");
        p.note(tip,"登录不会自动上传旅行。无需登录也可记账、备份和扫码加入。");
        k.add(tip,p.button("暂不登录",false,p::close),12);
    }
    private void register(boolean setup,String initial){
        p.section(setup?"设置登录信息":"注册账号",false);
        LinearLayout c=card(setup?"为原账号设置用户名和密码":"创建旅行手记账号");
        if(setup)p.note(c,"保留现有旅行、权限和本次登录，其他设备需重新登录。");
        p.note(c,"用户名可用汉字、英文字母、数字、下划线和短横线。请记住用户名，找回密码时会用到。");
        EditText name=username(c,initial);
        p.back=()->{if(setup)open("");else login(name.getText().toString());};
        EditText pass=password(c,"密码","10–128 个字符");
        EditText repeat=password(c,"确认密码","再次输入密码");
        reveal(c,pass,repeat);
        EditText phone=setup?null:device(c);
        p.note(c,"完成后请保存一次性恢复码，用于忘记密码时重置。");
        k.add(c,p.button(setup?"保存登录信息":"注册并登录",true,()->{
            String username=AccountInput.trim(name.getText().toString()),password=pass.getText().toString();
            String device=setup?"":AccountInput.trim(phone.getText().toString());
            if(!validName(name,username)||!validPassword(pass,password,repeat)||(!setup&&!validDevice(phone,device)))return;
            p.task(setup?"正在设置…":"正在注册…",
                ()->setup?account.setup(username,password):account.signIn(username,password,device,true),
                code->{
                    pass.setText("");repeat.setText("");
                    showRecovery(code,account.name(),setup?"登录信息已设置，其他设备需重新登录。":"注册成功，已在这台设备登录。",false);
                },failure->{if(setup&&!account.active())login();});
        }),13);
    }
    private void reset(String initial){
        p.section("找回密码",false);
        LinearLayout c=card("使用恢复码重置密码");
        p.note(c,"使用最近一次保存的恢复码。重置后所有设备都会退出账号，旧恢复码同时失效。");
        EditText name=username(c,initial);
        p.back=()->login(name.getText().toString());
        EditText code=p.field(c,"恢复码","","粘贴 32 位恢复码",0,true);
        EditText next=password(c,"新密码","10–128 个字符");
        EditText repeat=password(c,"确认新密码","再次输入新密码");
        reveal(c,next,repeat);
        k.add(c,p.button("重置密码",true,()->{
            String username=AccountInput.trim(name.getText().toString()),token=AccountInput.recovery(code.getText().toString());
            String value=next.getText().toString();
            if(!validName(name,username))return;
            if(token.isEmpty()){problem(code,"请填写完整的 32 位恢复码，可保留短横线。");return;}
            if(!validPassword(next,value,repeat))return;
            p.task("正在重置密码…",()->account.reset(username,token,value),fresh->{
                next.setText("");repeat.setText("");code.setText("");
                showRecovery(fresh,username,"密码已重置，所有设备都需要重新登录。",true);
            });
        }),12);
        p.note(c,"如果仍记得密码，可先登录，在「账号安全」里重新生成恢复码。密码和恢复码都遗失时，无法自助恢复。");
    }
    private void security(){
        nested("账号安全");
        LinearLayout c=card(account.name());
        p.note(c,"修改密码后保留当前设备的登录，其他设备会退出账号。");
        k.add(c,p.button("修改密码",true,()->passwordAction(false)),12);
        LinearLayout recovery=card("一次性恢复码");
        p.note(recovery,"忘记密码时可用用户名和恢复码重置。无法再次查看旧码，遗失后可用当前密码生成新码。");
        k.add(recovery,p.button("重新生成恢复码",false,()->passwordAction(true)),12);
    }
    private void passwordAction(boolean rotate){
        String title=rotate?"重新生成恢复码":"修改密码";
        p.section(title,false);p.back=this::security;
        LinearLayout c=card(account.name());
        p.note(c,rotate?"生成后旧恢复码立即失效，设备登录不变。":"确认后其他设备退出登录，旧恢复码失效。当前设备保持登录。");
        EditText current=password(c,"当前密码","输入当前密码");
        EditText next=rotate?null:password(c,"新密码","10–128 个字符");
        EditText repeat=rotate?null:password(c,"确认新密码","再次输入新密码");
        if(rotate)reveal(c,current);else reveal(c,current,next,repeat);
        k.add(c,p.button(rotate?"生成新恢复码":"确认修改",true,()->{
            String old=current.getText().toString(),value=rotate?"":next.getText().toString();
            if(!validPassword(current,old,null))return;
            if(!rotate){
                if(!validPassword(next,value,repeat))return;
                if(value.equals(old)){problem(next,"新密码不能和当前密码相同。");return;}
            }
            run("正在"+title+"…",()->rotate?account.rotate(old):account.change(old,value),code->{
                current.setText("");
                if(!rotate){next.setText("");repeat.setText("");}
                showRecovery(code,account.name(),rotate?"已生成新恢复码。":"密码已修改，其他设备已退出账号。",false);
            });
        }),12);
    }
    private void showRecovery(String code,String username,String result,boolean signedOut){
        p.section("保存恢复码",false);p.requireSaved();
        LinearLayout c=card(username);
        p.note(c,result);
        TextView value=k.text(code.substring(0,19)+"\n"+code.substring(20),17,INK,true);
        value.setTypeface(android.graphics.Typeface.MONOSPACE);
        value.setGravity(android.view.Gravity.CENTER);
        value.setSaveEnabled(false);value.setTextIsSelectable(false);
        value.setImportantForAutofill(android.view.View.IMPORTANT_FOR_AUTOFILL_NO);
        if(android.os.Build.VERSION.SDK_INT>=29)value.setImportantForContentCapture(android.view.View.IMPORTANT_FOR_CONTENT_CAPTURE_NO);
        k.bg(value,SKY,12);k.pad(value,8,15);k.add(c,value,14);
        p.note(c,"每行四组，合计 32 位。恢复码只显示这一次，旧码已失效。请把用户名和恢复码存入密码管理器，不要转发。");
        k.add(c,p.button("复制恢复码",false,()->p.copy("恢复码",code,true)),12);
        k.add(c,p.button("我已保存",true,()->{
            value.setText("");
            if(signedOut){login(username);p.message("请用新密码登录。",false);}
            else open("登录信息已更新。请妥善保管恢复码。");
        }),9);
    }
    void open(String banner){
        if(!account.active()){
            login();if(!banner.isEmpty())p.message(banner,false);return;
        }
        p.section("账号与云端",true);
        LinearLayout header=card(account.name());
        k.bg(header,SKY,20);
        k.add(header,k.text("当前设备  ·  "+account.device(),13,BLUE,true),8);
        if(account.needsSetup()){
            p.note(header,"请先设置用户名和密码，方便换机登录，已有数据和授权保留。");
            k.add(header,p.button("设置用户名和密码",true,()->register(true,"")),11);
        }else k.add(header,p.button("账号安全",false,this::security),11);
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
        LinearLayout c=card("退出 "+account.name()+"？");
        if(account.needsSetup()){
            k.add(c,k.text("尚未设置用户名和密码，退出后可能无法再次登录。",14,RED,true),10);
            k.add(c,p.button("先设置登录信息",false,()->register(true,"")),10);
        }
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
                else k.add(c,p.button("远程退出",false,()->p.confirm("退出「"+name+"」？","此设备需要重新登录才能同步账号旅行。","远程退出",()->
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
                p.note(c,"在原设备上「开启同步」或「绑定已有共享」，再用同一个账号在这里恢复。");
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
                k.add(c,p.button(label,false,()->p.confirm(label+"？","「"+title+"」将上传至 "+account.name()+"。"+SCOPE+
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
                    "将把当前授权绑定到 "+account.name()+"，可在新设备恢复。绑定后不能改绑其他账号。","确认绑定",()->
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
