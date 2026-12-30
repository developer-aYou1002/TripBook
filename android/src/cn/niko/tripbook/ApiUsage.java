package cn.niko.tripbook;

import android.app.Dialog;
import android.text.InputType;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.Locale;

import static cn.niko.tripbook.Kit.*;

/** Read-only usage snapshot and a session-local grant editor. No secrets are
 * editable from the phone and no account data is passed to the WebView. */
final class ApiUsage {
    private final SyncPanel panel;
    private final Kit k;

    ApiUsage(SyncPanel panel){this.panel=panel;k=panel.k;}
    private static String number(long v){return String.format(Locale.US,"%,d",v);}
    private static String daily(int v){return v==0?"不限":number(v);}
    private static String mode(boolean shared){return shared?"管理员提供":"自行配置";}
    private LinearLayout metric(String name,long month,long today,int dailyLimit){
        LinearLayout item=k.col();k.bg(item,SKY,13);k.pad(item,11,10);
        k.add(item,k.text(name,13,LINK,true));
        k.add(item,k.text(number(month)+" 次",17,INK,true),6);
        String detail="今日 "+number(today)+" / "+daily(dailyLimit);
        k.add(item,k.text(detail,12,dailyLimit>0&&today>=dailyLimit?RED:MUTED,true),4);
        return item;
    }
    private void report(LinearLayout card,AiPolicy.Usage u,boolean all){
        LinearLayout header=k.row();k.flex(header,k.text(all?"全员共享用量":"个人共享用量",16,INK,true));
        k.add(header,k.text(u.month,13,MUTED,false));k.add(card,header);
        LinearLayout metrics=k.row();
        k.flex(metrics,metric("DeepSeek",u.deepseek,u.todayDeepseek,u.dailyDeepseek));
        k.gap(metrics,8);k.flex(metrics,metric("高德",u.amap,u.todayAmap,u.dailyAmap));k.add(card,metrics,11);
        k.add(card,k.text("本月 DeepSeek  ·  "+number(u.tokens)+" Tokens",13,INK,false),10);
        k.add(card,k.text("天气 "+number(u.weather)+"   地点 "+number(u.places)+"   路线等 "+number(u.lbs),13,MUTED,false),5);
        if(!u.warnings.isEmpty()){
            TextView message=k.text("额度提醒\n"+u.warnings,13,RED,true);k.bg(message,0xffffefeb,10);k.pad(message,10,8);
            k.add(card,message,10);
        }
    }
    void summary(LinearLayout parent,AiPolicy.Usage u,boolean all){
        if(u==null)return;
        LinearLayout card=k.card();report(card,u,all);
        k.add(card,k.text("仅计管理员额度  ·  北京时间  ·  "+u.threshold+"% 提醒",12,MUTED,false),10);
        if(all){
            k.gap(card,9);
            LinearLayout detail=panel.details(card,"calendar","全员每月上限");
            k.add(detail,k.text("DeepSeek  "+daily(u.monthlyDeepseek)+"    天气  "+daily(u.weatherLimit)
                +"\n地点搜索  "+daily(u.placesLimit)+"    路线等  "+daily(u.lbsLimit),13,INK,false));
            k.add(detail,k.text("可在 Windows 管理页调整全员限额与提醒比例。",12,MUTED,false),7);
        }
        k.add(parent,card,10);
    }
    // The two selectors are independent. An unavailable shared source can
    // still be revoked. The server checks both grants and the original revision.
    private final class Selector {
        private final TextView personal,shared;
        boolean value;
        Selector(LinearLayout parent,String name,boolean initial,boolean available){
            k.add(parent,k.text(name,14,INK,true),16);
            LinearLayout row=k.row();k.bg(row,BG,14);k.pad(row,4);
            personal=panel.button("自行配置",false,()->select(false));
            shared=panel.button("管理员提供",false,()->select(true));
            shared.setEnabled(available||initial);shared.setAlpha(shared.isEnabled()?1:.5f);
            shared.setContentDescription(name+"，管理员提供");
            personal.setContentDescription(name+"，自行配置");
            k.flex(row,personal);k.gap(row,4);k.flex(row,shared);k.add(parent,row,6);select(initial);
            if(!available)k.add(parent,k.text("Windows 端尚未配置此密钥",12,MUTED,false),5);
        }
        private void select(boolean next){
            value=next;
            for(TextView item:new TextView[]{personal,shared}){
                boolean on=(item==shared)==next;
                item.setSelected(on);item.setTextColor(on?WHITE:MUTED);
                k.bg(item,on?BLUE:BG,11);k.pad(item,4,8);
            }
        }
    }
    private EditText field(LinearLayout body,String title,int dailyLimit){
        EditText e=panel.field(body,title,String.valueOf(dailyLimit),"0 表示不限",0,false);
        e.setInputType(InputType.TYPE_CLASS_NUMBER);e.setSelectAllOnFocus(true);
        return e;
    }
    private int read(EditText field){
        String raw=field.getText().toString().trim();
        if(raw.matches("[0-9]{1,7}")){
            int v=Integer.parseInt(raw);
            if(v<=1000000)return v;
        }
        AccountFields.problem(field,"请填写 0 到 1000000 的整数。");
        return -1;
    }
    interface Save{
        void apply(Boolean ai,Boolean map,Integer aiDaily,Integer mapDaily);
    }
    void edit(AiPolicy.Users users,AiPolicy.User user,Save save){
        LinearLayout body=k.col();
        AiPolicy.Usage u=user.usage;
        LinearLayout summary=k.col();k.bg(summary,BG,14);k.pad(summary,12);
        report(summary,u,false);k.add(body,summary);
        Selector ai=new Selector(body,"DeepSeek",user.shared,users.configured);
        Selector amap=new Selector(body,"高德地图与天气",user.mapShared,users.mapConfigured);
        k.add(body,k.text("每日共享上限  ·  0 表示不限",15,INK,true),20);
        k.add(body,k.text("按服务请求计数。一次提问可能触发多次查询。",13,MUTED,false),5);
        EditText ds=field(body,"DeepSeek 每日次数",u.dailyDeepseek);
        EditText map=field(body,"高德每日次数",u.dailyAmap);
        k.gap(body,8);
        TextView submit=k.btn("保存更改",null,true);
        Dialog d=NativePanels.local(k,user.username+"  ·  API 授权",body,submit);
        d.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        panel.hit(submit,()->{
            int a=read(ds);if(a<0)return;
            int b=read(map);if(b<0)return;
            boolean changed=a!=u.dailyDeepseek||b!=u.dailyAmap;
            if(!changed&&ai.value==user.shared&&amap.value==user.mapShared){d.dismiss();return;}
            String details="账号  "+user.username+"\n\nDeepSeek  ·  "+mode(ai.value)+"\n高德  ·  "+mode(amap.value)
                +"\n每日上限  ·  DeepSeek "+daily(a)+"，高德 "+daily(b)
                +(amap.value&&!user.mapShared?"\n\n请确认已取得适用的高德授权。":"");
            panel.confirm("确认更新授权和额度？",details,"确认更新",()->{
                d.dismiss();
                save.apply(ai.value!=user.shared?ai.value:null,amap.value!=user.mapShared?amap.value:null,
                    changed?a:null,changed?b:null);
            });
        });
    }
}
