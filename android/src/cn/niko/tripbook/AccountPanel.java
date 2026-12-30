package cn.niko.tripbook;

import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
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
    private LinearLayout group(){
        LinearLayout panel=k.card();k.pad(panel,15,4);
        k.add(body,panel,body.getChildCount()==0?0:11);
        return panel;
    }
    private TextView link(String label,Runnable action){
        TextView v=k.text(label,14,BLUE,true);
        k.pad(v,6,9);v.setMinHeight(k.dp(46));v.setGravity(Gravity.CENTER);
        p.hit(v,action);return v;
    }
    private void primary(LinearLayout parent,String text,Runnable submit,EditText... fields){
        AccountFields.actions(submit,fields);
        TextView button=p.button(text,true,submit);
        button.setMinHeight(k.dp(48));button.setTextSize(16);
        k.add(parent,button,16);
    }
    private boolean fromMe;
    private void nested(String title){
        p.section(title,false);p.back=fromMe?p::close:()->open("");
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
        return p.field(c,"用户名",user,"输入用户名",0,false);
    }
    private EditText password(LinearLayout c,String label,String hint){
        return p.field(c,label,"",hint,0,true);
    }
    private boolean problem(EditText field,String error){
        AccountFields.problem(field,error);return false;
    }
    private boolean validName(EditText field,String name){
        if(name.isEmpty())return problem(field,"请输入用户名。");
        return AccountInput.username(name)||problem(field,"用 3–24 个汉字、字母、数字、下划线或短横线，不能全是符号。");
    }
    private boolean validPassword(EditText field,String value,EditText repeat){
        if(value.isEmpty())return problem(field,"请输入密码。");
        if(!AccountInput.password(value))return problem(field,"密码需为 10–128 个字符，不能全是空白。");
        return repeat==null||value.contentEquals(repeat.getText())||problem(repeat,"两次输入的密码不一致。");
    }
    private boolean validDevice(EditText field,String value){
        return !value.isEmpty()&&!value.matches("(?s).*\\p{Cc}.*")||problem(field,"请填写设备名称。");
    }
    void welcome(){
        if(!account.active()){login();return;}
        if(!account.approved()){
            p.section("确认本机资料",true);
            LinearLayout c=card("找到相同账号 ID 的旅行库");
            p.note(c,account.name()+"  ·  "+account.origin);
            p.note(c,"仅在你已确认原服务器数据库迁到这里时继续。允许后能打开本机资料。已有共享需逐趟重新授权，不会自动转移旧凭据。");
            k.add(c,p.button("确认是原账号，使用本机资料",true,()->{
                if(account.approve())ctx.authenticated();
                else p.message("无法保存，请检查手机存储空间。",true);
            }),12);
            k.add(c,p.button("换个账号登录",false,()->leave(true)),9);
            serverEntry(c,this::welcome);
            return;
        }
        if(account.needsSetup()){register(true,"");return;}
        legacyChoice(true);
    }
    private void legacyChoice(boolean gate){
        p.section("原有本机资料",gate);
        if(!gate)p.back=()->open("");
        LinearLayout c=card("发现升级前的旅行库");
        p.note(c,"当前账号  ·  "+account.name());
        p.note(c,"如果这是你的资料，可以将原来的行程、账本、聊天、接口设置和文件夹备份关联到这个账号。仅改变本机归属，不会自动上传原来的私人资料。");
        p.note(c,"关联后，其他账号无法查看。认领前请核对账号，这个操作只能进行一次。");
        k.add(c,p.button("关联到当前账号",true,()->p.confirm("确认资料归属？","确认原资料属于 "+account.name()+"。现有旅行和账本会保留，原来的同步关系继续使用。","确认关联",()->{
            if(!UserSpace.useLegacy(ctx.getApplicationContext(),account.identity(),true)){
                p.message("未能保存归属，请重试。",true);return;
            }
            if(gate)ctx.authenticated();else ctx.relock("已切换至升级前的旅行库。");
        })),16);
        if(gate){
            k.add(c,p.button("稍后处理，先用独立旅行库",false,()->{
                try{UserSpace.open(ctx.getApplicationContext(),account.identity());ctx.authenticated();}
                catch(Exception error){p.message("未能创建独立旅行库，请检查可用空间。",true);}
            }),9);
            p.note(c,"稍后可从「我的 → 账号与云端」认领，两套资料可独立切换。");
            k.add(c,p.button("换个账号登录",false,()->leave(true)),12);
        }
    }
    private FrameLayout settings(boolean onPhoto){
        FrameLayout button=new FrameLayout(ctx);
        button.setContentDescription("账号服务器");
        button.setTooltipText("账号服务器");
        button.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        ImageView icon=k.icon("gear",23,onPhoto?WHITE:INK);
        k.bg(button,onPhoto?0x88051f45:SKY,24);
        button.addView(icon,new FrameLayout.LayoutParams(k.dp(23),k.dp(23),Gravity.CENTER));
        return button;
    }
    private FrameLayout hero(){
        FrameLayout banner=new FrameLayout(ctx);
        k.bg(banner,INK,22);banner.setClipToOutline(true);
        ImageView photo=k.photoFrame(155);
        photo.setImageResource(R.drawable.welcome_bay);banner.addView(photo,MATCH,MATCH);
        LinearLayout overlay=k.col();
        overlay.setBackground(new GradientDrawable(GradientDrawable.Orientation.BL_TR,
                new int[]{0xe7081e42,0x780c376c,0x140c4687}));
        overlay.setMinimumHeight(k.dp(155));overlay.setGravity(Gravity.BOTTOM);
        overlay.setPadding(k.dp(20),k.dp(64),k.dp(16),k.dp(21));
        LinearLayout brand=k.row();
        brand.addView(k.icon("book",29,WHITE),k.dp(29),k.dp(29));k.gap(brand,10);
        k.flex(brand,k.text("TripBook",29,WHITE,true));k.add(overlay,brand);
        if(ctx.invited())k.add(overlay,k.text("登录后确认旅行邀请",14,WHITE,false),6);
        banner.addView(overlay,MATCH,WRAP);
        FrameLayout button=settings(true);
        FrameLayout.LayoutParams corner=new FrameLayout.LayoutParams(k.dp(48),k.dp(48),Gravity.TOP|Gravity.END);
        corner.topMargin=k.dp(10);corner.setMarginEnd(k.dp(10));banner.addView(button,corner);
        k.add(body,banner);return button;
    }
    private void privateAddress(LinearLayout form){
        if(account.builtIn())return;
        LinearLayout row=k.row();k.add(row,k.icon("server",17,LINK));k.gap(row,8);
        k.flex(row,k.text(account.origin,13,LINK,true));k.add(form,row,9);
    }
    private void connectionCheck(LinearLayout card){
        k.add(card,p.button("检查注册连接",false,()->p.task("正在检查注册服务…",()->{
            try{
                new SyncTransport(account.origin).checkRegistration();
            }catch(SyncTransport.Failure known){throw known;}
            catch(javax.net.ssl.SSLException bad){throw bad;}
            catch(java.io.IOException unreachable){
                throw new SyncTransport.Failure(0,"无法连接注册服务。请检查网络，或切换 Wi-Fi 和移动数据后再试。");
            }catch(org.json.JSONException bad){
                throw new SyncTransport.Failure(0,"注册服务没有返回预期结果。请切换网络后再试。");
            }
            return "注册服务连接正常。检查未提交表单，也没有使用邀请码。";
        },notice->p.message(notice,false))),8);
        p.note(card,"只检查网络，不发送账号、密码或邀请码。");
    }
    private String serverName(){
        return account.builtIn()?"默认":"私人";
    }
    private void serverEntry(LinearLayout c,Runnable back){
        p.option(c,"server","账号服务器",serverName(),()->server(back));
    }
    private void server(Runnable back){
        p.section("账号服务器",false);
        p.back=back;
        LinearLayout c=card(account.builtIn()?"默认服务":"私人服务");
        k.add(c,k.text(account.origin,14,BLUE,true),7);
        LinearLayout form=group();k.pad(form,15,11);
        EditText field=p.field(form,"服务地址或配置链接","","https://域名:端口",0,false);
        Runnable test=()->checkService(field.getText().toString());
        AccountFields.actions(test,field);
        p.line(form,p.button("扫码导入",false,()->ctx.scanSetup(value->{
            if(!field.isAttachedToWindow())return;
            field.setText(value);
            p.message("已填入地址，请核对域名和端口，再点「检测连接」。",false);
        })),p.button("检测连接",true,test));
        p.note(form,"只填可信地址，勿填密码或邀请码。检测不发送登录凭据，切换前会再次确认。");
        String previous=account.previous();
        if(!previous.isEmpty()&&!previous.equals(account.origin)&&!previous.equals(TripInvite.ORIGIN)){
            p.option(c,"clock","检测上次使用的服务",previous,()->checkService(previous));
        }
        if(!account.builtIn())k.add(c,p.button("恢复默认服务",false,()->confirmService(TripInvite.ORIGIN,false)),9);
    }
    private void checkService(String input){
        String host=TripInvite.setup(input);
        if(host.isEmpty()){
            p.message("请粘贴 HTTPS 根地址或以 /#tripbook-setup 结尾的配置链接。不能带账号、参数或其他路径。",true);
            return;
        }
        p.task("正在检查服务和注册接口…",()->{
            SyncTransport candidate=new SyncTransport(host);
            candidate.health();
            candidate.checkRegistration();
            return candidate.origin;
        },value->{
            if(value.equals(account.origin))p.message("当前服务器的两项检测均通过。",false);
            else confirmService(value,true);
        });
    }
    private void confirmService(String host,boolean checked){
        p.confirm(checked?"两项检测通过，切换服务器？":"切回默认服务？",
            host+"\n\n"+(checked?"检测通过仅代表接口可用，请向管理员核实域名和端口。":"将使用内置地址，未检测网络。")+
            "此服务将接收后续登录和同步数据。\n\n原服务的登录和本机资料保留，旧凭据不转发。首次使用新地址需重新登录，迁移后请用原账号登录，不要重复注册。",
            "确认切换",()->p.task("正在保存服务器…",()->account.select(host),ctx::relock));
    }
    private void login(){login("");}
    private void login(String user){
        if(!ctx.locked()){ctx.relock("");return;}
        p.section("旅行手记",true);
        p.landing();
        FrameLayout settings=hero();
        LinearLayout c=group();k.pad(c,16,8);
        privateAddress(c);
        EditText name=p.field(c,"用户名",user,"用户名",0,false);
        EditText pass=password(c,"密码","密码");
        p.hit(settings,()->{
            String draft=name.getText().toString();
            server(()->login(draft));
        });
        Runnable submit=()->{
            String username=AccountInput.trim(name.getText().toString());
            String password=pass.getText().toString();
            if(!validName(name,username)||!validPassword(pass,password,null))return;
            p.task("正在登录…",()->account.signIn(username,password,account.device(),null),unused->{
                pass.setText("");ctx.authenticated();
            });
        };
        primary(c,"登录",submit,name,pass);
        LinearLayout links=k.row();
        k.flex(links,link("注册账号",()->register(false,name.getText().toString())));
        View rule=new View(ctx);rule.setBackgroundColor(LINE);links.addView(rule,k.dp(1),k.dp(15));
        k.flex(links,link("忘记密码",()->reset(name.getText().toString())));
        k.add(c,links,2);
    }
    private void register(boolean setup,String initial){register(setup,initial,account.device());}
    private void register(boolean setup,String initial,String deviceName){
        p.section(setup?"设置登录信息":"注册账号",false);
        FrameLayout settings=settings(false);p.topAction(settings);
        LinearLayout c=group();k.pad(c,15,9);
        privateAddress(c);
        if(setup)p.note(c,"保留原账号的旅行、权限和本次登录，其他设备需重新登录。");
        EditText name=p.field(c,"用户名",initial,"3–24 个字，支持中文",0,false);
        p.back=()->{if(setup&&ctx.locked())ctx.finish();else if(setup)open("");else login(name.getText().toString());};
        EditText pass=password(c,"密码","10–128 个字符");
        EditText repeat=password(c,"确认密码","再次输入密码");
        EditText invitation=setup?null:p.field(c,"注册邀请码","","20 位邀请码或管理员码",0,false);
        EditText phone=setup?null:p.field(c,"设备名称",deviceName,"例如 我的手机",64,false);
        p.hit(settings,()->{
            String draft=name.getText().toString();
            String device=setup?deviceName:phone.getText().toString();
            server(()->register(setup,draft,device));
        });
        Runnable submit=()->{
            String username=AccountInput.trim(name.getText().toString()),password=pass.getText().toString();
            String device=setup?"":AccountInput.trim(phone.getText().toString());
            if(!validName(name,username)||!validPassword(pass,password,repeat)||(!setup&&!validDevice(phone,device)))return;
            String key=setup?"":AccountInput.invitation(invitation.getText().toString());
            if(!setup&&key.isEmpty()){problem(invitation,"请填写 20 位注册邀请码，可保留空格或短横线。");return;}
            p.task(setup?"正在设置…":"正在注册…",
                ()->setup?account.setup(username,password):account.signIn(username,password,device,key),
                code->{
                    pass.setText("");repeat.setText("");
                    showRecovery(code,account.name(),setup?"登录信息已设置，其他设备需重新登录。":"注册成功，已在这台设备登录。",false);
                },failure->{if(setup&&!account.active())login();});
        };
        if(setup)primary(c,"保存登录信息",submit,name,pass,repeat);
        else{
            AccountFields.actions(submit,name,pass,repeat,invitation,phone);
            TextView action=p.button("注册并登录",true,submit);
            action.setMinHeight(k.dp(48));action.setTextSize(16);p.pinAction(c,action);
        }
        if(!setup){
            LinearLayout help=p.details(c,"info","注册帮助");
            p.note(help,"向管理员索取注册码。管理员码也填在「注册邀请码」，旅行邀请不能用于注册。");
            p.note(help,"请记住用户名，并在注册后保存一次性恢复码。");
            connectionCheck(help);
        }
    }
    private void reset(String initial){
        p.section("找回密码",false);
        LinearLayout c=group();k.pad(c,15,9);
        privateAddress(c);
        p.note(c,"重置后所有设备退出登录，旧恢复码失效。");
        EditText name=username(c,initial);
        FrameLayout settings=settings(false);p.topAction(settings);
        p.hit(settings,()->{
            String draft=name.getText().toString();
            server(()->reset(draft));
        });
        p.back=()->login(name.getText().toString());
        EditText code=p.field(c,"恢复码","","粘贴 32 位恢复码",0,true);
        EditText next=password(c,"新密码","10–128 个字符");
        EditText repeat=password(c,"确认新密码","再次输入新密码");
        Runnable submit=()->{
            String username=AccountInput.trim(name.getText().toString()),token=AccountInput.recovery(code.getText().toString());
            String value=next.getText().toString();
            if(!validName(name,username))return;
            if(token.isEmpty()){problem(code,"请填写完整的 32 位恢复码，可保留短横线。");return;}
            if(!validPassword(next,value,repeat))return;
            p.task("正在重置密码…",()->account.reset(username,token,value),fresh->{
                next.setText("");repeat.setText("");code.setText("");
                showRecovery(fresh,username,"密码已重置，所有设备都需要重新登录。",true);
            });
        };
        primary(c,"重置密码",submit,name,code,next,repeat);
        p.note(p.details(c,"info","找不到恢复码？"),"记得密码可登录后在「账号安全」生成新码。密码和恢复码都遗失时，无法自助恢复。");
    }
    private void security(){
        nested("账号安全");
        LinearLayout c=group();
        p.option(c,"lock","修改密码","",()->passwordAction(false));
        p.option(c,"ticket","重新生成恢复码","",()->passwordAction(true));
    }
    private void passwordAction(boolean rotate){
        String title=rotate?"重新生成恢复码":"修改密码";
        p.section(title,false);p.back=this::security;
        LinearLayout c=card(account.name());
        p.note(c,rotate?"新码仅显示一次，旧码立即失效。设备登录不变。":"修改后其他设备退出登录，旧恢复码失效。本机保持登录。");
        EditText current=password(c,"当前密码","输入当前密码");
        EditText next=rotate?null:password(c,"新密码","10–128 个字符");
        EditText repeat=rotate?null:password(c,"确认新密码","再次输入新密码");
        Runnable submit=()->{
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
        };
        if(rotate)primary(c,"生成新恢复码",submit,current);
        else primary(c,"确认修改",submit,current,next,repeat);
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
            else if(ctx.locked())ctx.authenticated();
            else open("登录信息已更新。请妥善保管恢复码。");
        }),9);
    }
    void openTarget(String item){
        fromMe=true;
        switch(item){
            case "profile":profile();break;
            case "security":security();break;
            case "devices":devices();break;
            case "server":server(p::close);break;
            case "register":invitations();break;
            case "switch":logout(true);break;
            case "logout":logout(false);break;
            default:open("");
        }
    }
    private static final String[] AVATARS={"sea","mountain","sun","train","tent","plane"};
    private static final String[] ICONS={"🌊","⛰️","☀️","🚆","⛺","✈️"};
    private static final String[] LABELS={"海浪","山峰","阳光","列车","帐篷","飞机"};
    static String avatar(AccountStore a){
        for(int i=0;i<AVATARS.length;i++)if(AVATARS[i].equals(a.avatar()))return ICONS[i];
        return ICONS[0];
    }
    private void profile(){
        nested("个人资料");
        LinearLayout c=card("旅行头像");
        String[] chosen={account.avatar()};
        LinearLayout[] choices=new LinearLayout[AVATARS.length];
        TextView[] labels=new TextView[AVATARS.length];
        Runnable paint=()->{
            for(int i=0;i<choices.length;i++){
                boolean active=chosen[0].equals(AVATARS[i]);
                GradientDrawable bg=k.shape(active?SKY:BG,14);
                if(active)bg.setStroke(k.dp(2),BLUE);
                choices[i].setBackground(bg);choices[i].setSelected(active);
                labels[i].setTextColor(active?BLUE:MUTED);
                labels[i].setText((active?"✓ ":"")+LABELS[i]);
            }
        };
        LinearLayout row=null;
        for(int i=0;i<ICONS.length;i++){
            final int index=i;
            if(i%3==0){row=k.row();k.add(c,row,10);}else k.gap(row,8);
            LinearLayout cell=choices[i]=k.col();
            cell.setContentDescription(LABELS[i]);cell.setGravity(Gravity.CENTER);
            cell.setMinimumHeight(k.dp(76));k.pad(cell,2,8);
            TextView art=k.text(ICONS[i],23,INK,false);art.setGravity(Gravity.CENTER);k.add(cell,art);
            TextView label=labels[i]=k.text("",13,MUTED,true);label.setGravity(Gravity.CENTER);k.add(cell,label,3);
            p.hit(cell,()->{chosen[0]=AVATARS[index];paint.run();});
            k.flex(row,cell);
        }
        paint.run();
        EditText nick=p.field(c,"昵称",account.nickname(),"1–24 个字",0,false);
        p.note(c,"昵称和头像会同步到其他设备，登录仍用原用户名。");
        primary(c,"保存资料",()->{
            String value=AccountInput.trim(nick.getText().toString());
            if(value.isEmpty()||value.codePointCount(0,value.length())>24){
                problem(nick,"昵称需为 1–24 个字。");return;
            }
            run("正在保存…",()->account.saveProfile(value,chosen[0]),message->{
                ctx.refreshProfile();
                if(fromMe){
                    p.close();
                    android.widget.Toast.makeText(ctx,message,android.widget.Toast.LENGTH_SHORT).show();
                }else open(message);
            });
        },nick);
        LinearLayout identity=group();
        k.pad(identity,15,14);
        k.add(identity,k.text("用户名  "+account.name(),14,INK,true));
        if(!account.profileId().isEmpty())k.add(identity,k.text("账号 ID  "+account.profileId(),13,MUTED,false),6);
    }
    private void invitations(){
        if(!account.admin()){open("");return;}
        nested("注册邀请码");
        LinearLayout c=card("邀请朋友注册");
        p.note(c,"只有管理员可以生成注册邀请码。注册后需另发旅行邀请，好友才能加入你的旅行。");
        EditText days=p.field(c,"有效天数","7","1–30 天",2,false);
        EditText uses=p.field(c,"可注册人数","1","1–10 人",2,false);
        days.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
        uses.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
        primary(c,"生成注册码",()->{
            String d=days.getText().toString(),u=uses.getText().toString();
            if(!d.matches("[1-9]|[12][0-9]|30")){problem(days,"请输入 1–30 天。");return;}
            if(!u.matches("[1-9]|10")){problem(uses,"请输入 1–10 人。");return;}
            run("正在生成…",()->account.invite(d,u),result->{
                String code=result.optString("inviteCode","");
                if(AccountInput.invitation(code).isEmpty()){p.message("未能读取邀请码，请核对有效注册码。",true);return;}
                nested("保存注册邀请码");p.back=this::invitations;
                LinearLayout card=card("请私下发给受邀人");
                String formatted=AccountInput.invitation(code).replaceAll("(.{4})(?!$)","$1-");
                TextView value=k.text(formatted,16,LINK,true);k.bg(value,SKY,12);k.pad(value,8,16);
                value.setGravity(Gravity.CENTER);k.add(card,value,12);
                p.note(card,"仅显示一次  ·  "+date(result.optLong("expires"))+" 前可注册 "+result.optInt("remaining")+" 人");
                k.add(card,p.button("复制注册邀请码",true,()->p.copy("注册邀请码",formatted,true)),12);
                k.add(card,p.button("管理有效注册码",false,this::invitations),10);
            });
        },days,uses);
        run("正在读取有效注册码…",()->account.codes().getJSONArray("invites"),list->{
            if(list.length()==0)p.note(body,"暂时没有可用的注册码。");
            for(int i=0;i<list.length();i++){
                JSONObject item=list.optJSONObject(i);if(item==null)continue;
                String id=item.optString("id"),expires=date(item.optLong("expires"));
                LinearLayout row=card("剩余 "+item.optInt("remaining")+" 次  ·  "+expires+" 到期");
                p.note(row,"编号尾号  "+id.substring(Math.max(0,id.length()-6)));
                k.add(row,p.button("撤销注册码",false,()->p.confirm("撤销这个注册码？","已注册的账号不受影响。","确认撤销",
                    ()->run("正在撤销…",()->account.cancelCode(id),ok->invitations()))),8);
            }
        });
    }
    private void heading(String text){
        TextView label=k.text(text,14,MUTED,true);k.pad(label,4,0);k.add(body,label,18);
    }
    private void accountCard(){
        LinearLayout banner=k.row();banner.setBackground(k.ocean());k.pad(banner,16,20);
        TextView icon=k.text(avatar(account),24,WHITE,false);icon.setGravity(Gravity.CENTER);
        k.bg(icon,0x35ffffff,17);banner.addView(icon,k.dp(50),k.dp(50));k.gap(banner,12);
        LinearLayout label=k.col();
        k.add(label,k.text(account.nickname(),20,WHITE,true));
        k.add(label,k.text("用户名  "+account.name(),13,0xffe0edff,false),4);
        if(!account.profileId().isEmpty())k.add(label,k.text("ID  "+account.profileId(),12,0xffe0edff,false),3);
        k.flex(banner,label);k.gap(banner,7);
        k.add(banner,k.tintIcon("edit",WHITE,0x28ffffff));
        banner.setContentDescription("编辑个人资料，"+account.nickname()+"，用户名 "+account.name()+"，"+account.profileId());
        p.hit(banner,this::profile);k.add(body,banner);
    }
    void open(String banner){
        fromMe=false;
        if(!account.active()){
            login();if(!banner.isEmpty())p.message(banner,false);return;
        }
        p.section("账号与云端",true);
        accountCard();
        if(account.needsSetup()){
            LinearLayout setup=card("完善登录信息");
            p.note(setup,"设置用户名和密码后可换机登录。已有数据和授权保留。");
            k.add(setup,p.button("设置用户名和密码",true,()->register(true,"")),11);
        }
        heading("旅行同步");
        LinearLayout cloud=group();
        p.option(cloud,"cloud","云端旅行与换机恢复","查看共享状态，恢复到这台设备",this::rooms);
        p.option(cloud,"swap","开启同步","只上传选中的旅行",()->picker(false));
        p.option(cloud,"companions","绑定已有共享","将旧版设备授权关联到账号",this::bind);
        heading("云端备份");
        LinearLayout backups=group();
        p.option(backups,"archive","手动备份","独立保存当前版本",()->picker(true));
        p.option(backups,"clock","历史版本","恢复副本或删除旧备份",this::history);
        p.note(body,"管理员的云端旅行更新时自动备份。每个账号保留最近 30 份手动和自动备份。"+SCOPE+"完整资料请用文件夹备份。");
        heading("账号与设备");
        LinearLayout header=group();
        if(!account.needsSetup())p.option(header,"lock","账号安全","密码与恢复码",this::security);
        p.option(header,"devices","登录设备","本机 · "+account.device(),this::devices);
        serverEntry(header,()->open(""));
        if(account.admin())p.option(header,"ticket","注册邀请码","生成或撤销朋友的注册码",this::invitations);
        p.option(header,"swap","切换账号","",()->logout(true));
        android.content.Context app=ctx.getApplicationContext();
        String uid=account.identity();
        if(UserSpace.canClaim(app,uid)){
            k.add(header,p.button("关联升级前的本机资料",false,()->legacyChoice(false)),10);
        }else if(UserSpace.hasBoth(app,uid)){
            boolean prior=UserSpace.legacy(app,uid);
            String text=prior?"切换至独立旅行库":"切换至升级前的旅行库";
            k.add(header,p.button(text,false,()->p.confirm(text+"？","两套本机资料分别保留，不会覆盖或自动合并。","切换",()->{
                if(UserSpace.useLegacy(app,uid,!prior))ctx.relock("");
                else p.message("切换失败，原资料已保留。",true);
            })),10);
        }
        TextView leave=link("退出登录",()->logout(false));
        leave.setTextColor(RED);k.add(body,leave,9);
        if(!banner.isEmpty())p.message(banner,false);
    }
    private void leave(boolean local){
        p.task("正在退出…",()->account.logout(local),ctx::relock,failure->{if(!account.active())ctx.relock("");});
    }
    private void logout(boolean switching){
        nested(switching?"切换账号":"退出登录");
        LinearLayout c=card(switching?"切换到其他账号？":"确认退出登录？");
        LinearLayout info=k.row();
        k.add(info,k.tintIcon("person",BLUE,SKY));k.gap(info,11);
        k.flex(info,k.text(account.name()+"  ·  "+account.device(),15,INK,true));
        k.add(c,info,13);
        if(account.needsSetup()){
            k.add(c,k.text("尚未设置用户名和密码，退出后可能无法再次登录。",14,RED,true),10);
            k.add(c,p.button("先设置登录信息",false,()->register(true,"")),10);
        }
        p.note(c,"本机会暂停同步，隐藏这个账号的旅行、账本和聊天。云端资料不变，未上传的修改保留在本机。用原账号重新登录即可继续。");
        TextView action=p.button(switching?"退出并切换账号":"确认退出登录",true,()->leave(false));
        if(!switching)k.bg(action,RED,14);
        k.add(c,action,16);
        LinearLayout local=card("当前无法联网？");
        p.note(local,"仅清除本机登录后，服务器上的登录仍可能有效。");
        k.add(local,p.button("离线清除本机登录",false,()->p.confirm("仅清除本机登录？","服务器上的登录仍可能有效。请在其他设备的「登录设备」里远程退出本机。","仅本机退出",
                ()->leave(true))),10);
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
                LinearLayout c=group();k.pad(c,15,14);
                LinearLayout info=k.row();
                k.add(info,k.tintIcon("devices",current?BLUE:MUTED,current?SKY:BG));k.gap(info,12);
                k.flex(info,k.text(name+(current?" · 本机":""),16,INK,true));k.add(c,info);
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
            for(JSONObject m:sync.links.list())if(account.allowed(m)||account.foreign(m)&&account.eligible(m))
                bound.put(m.getString("room"),m);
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
                else if(account.foreign(saved)){
                    p.note(c,"本机已有原服务的副本，重新授权可保留本机修改。");
                    k.add(c,p.button("接续原共享",true,()->p.reconnect(saved,this::rooms)),11);
                }else{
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
            p.note(body,"可绑定当前账号服务器上的未关联共享。管理员绑定后会生成首份云端备份。成员权限由发起人管理。");
            int count=0;
            for(JSONObject m:list){
                if(!account.allowed(m)||m.has("session"))continue;
                count++;
                String title=m.optString("title");
                LinearLayout c=card(title);
                p.note(c,role(m)+" · "+m.optString("device")+" · 版本 "+m.optLong("revision"));
                k.add(c,p.button("绑定当前账号",false,()->p.confirm("绑定「"+title+"」？",
                    "将把当前授权绑定到 "+account.name()+"，可在新设备恢复。绑定后不能改绑其他账号。","确认绑定",()->
                    submit("正在绑定…",()->account.bind(m.getString("uid"))))),10);
            }
            if(count==0)p.note(card("没有待绑定的共享"),"已登录后使用账号创建的旅行已自动绑定。新版扫码加入的旅行会自动绑定。");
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
