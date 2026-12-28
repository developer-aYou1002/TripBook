package cn.niko.tripbook;

import android.app.AlertDialog;
import android.app.TimePickerDialog;
import android.graphics.drawable.GradientDrawable;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import static cn.niko.tripbook.Kit.*;

/** Native return planner. The original island model is the single source of times and fares. */
final class IslandReturn {
    private final Kit k;
    private final JSONObject d;
    private final LinearLayout root;
    private static final int PALE=0xffdceaff, PEACH=0xffffede1, AMBER=0xff935018;

    static View build(Kit k,JSONObject data) {
        IslandReturn screen=new IslandReturn(k,data);
        screen.summary();
        screen.travel();
        screen.clock();
        screen.trial();
        screen.steps();
        return screen.root;
    }
    private IslandReturn(Kit kit,JSONObject data) {
        k=kit; d=data; root=k.col();
    }
    private String s(String field){return d.optString(field);}
    private boolean flag(String field){return d.optBoolean(field);}
    private int num(String field){return d.optInt(field);}
    private LinearLayout heading(String icon,String label) {
        LinearLayout h=k.row();
        k.add(h,k.icon(icon,19,BLUE));k.gap(h,7);
        k.flex(h,k.text(label,16,INK,true));return h;
    }
    private void hint(LinearLayout panel,String value,boolean warning) {
        if(value.isEmpty())return;
        TextView text=k.text(value,13,warning?AMBER:MUTED,false);text.setLineSpacing(k.dp(2),1.05f);
        if(warning){k.bg(text,PEACH,12);k.pad(text,11,10);}
        k.add(panel,text,9);
    }
    private void stat(LinearLayout row,String label,String value) {
        LinearLayout column=k.col();
        k.add(column,k.text(label,12,PALE,false));k.add(column,k.text(value,20,WHITE,true),4);
        k.flex(row,column);
    }
    private void summary() {
        LinearLayout banner=k.card();
        GradientDrawable gradient=new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{0xff132e42,0xff154875,0xff1456aa});
        gradient.setCornerRadius(k.dp(20));banner.setBackground(gradient);
        LinearLayout title=k.row();
        k.add(title,k.icon("train",20,PALE));k.gap(title,7);
        k.flex(title,k.text("汕头 → 深圳北",17,WHITE,true));
        TextView time=k.text(s("train")+" 发车",14,WHITE,true);k.bg(time,0x332e98ff,12);k.pad(time,9,7);
        k.add(title,time);k.add(banner,title);
        LinearLayout times=k.row();
        stat(times,"结束游玩",s("end"));stat(times,s("verb"),s("leave"));stat(times,"到汕头站",s("arrival"));
        k.add(banner,times,18);
        k.add(banner,k.text(s("ideal")+"   ·   目标 "+s("target")+" 到站",13,PALE,false),15);
        k.touch(banner);banner.setOnClickListener(v->pickTrain());
        k.add(root,banner);
        hint(root,s("status"),!"ok".equals(s("level")));
        if(!s("alert").isEmpty()) {
            TextView warning=k.text(s("alert")+"   ›",14,RED,true);k.bg(warning,PEACH,13);k.pad(warning,12,13);
            k.tap(warning,"ret:issues");k.add(root,warning,8);
        }
    }
    private void mode(LinearLayout row,String name,String price,boolean direct) {
        boolean active=flag("car")==direct;
        LinearLayout tab=k.col();k.bg(tab,active?BLUE:BG,15);k.pad(tab,6,12);
        TextView title=k.text(name,16,active?WHITE:INK,true);title.setGravity(Gravity.CENTER);
        TextView cost=k.text(price,13,active?WHITE:MUTED,false);cost.setGravity(Gravity.CENTER);
        k.add(tab,title);k.add(tab,cost,4);tab.setSelected(active);
        k.tap(tab,direct?"ret:mode:car":"ret:mode:bus");k.flex(row,tab);
    }
    private void toggle(LinearLayout panel,String flag,String label,String action) {
        boolean selected=flag(flag);
        LinearLayout row=k.row();row.setMinimumHeight(k.dp(44));
        TextView box=k.text(selected?"✓":"",14,WHITE,true);box.setGravity(Gravity.CENTER);
        GradientDrawable bg=k.shape(selected?BLUE:WHITE,6);bg.setStroke(k.dp(1),selected?BLUE:0xff9aafc4);
        box.setBackground(bg);row.addView(box,k.dp(21),k.dp(21));k.gap(row,10);
        k.flex(row,k.text(label,14,INK,false));row.setSelected(selected);
        row.setContentDescription((selected?"已选中，":"未选中，")+label);
        k.tap(row,"ret:"+action);k.add(panel,row,3);
    }
    private void travel() {
        LinearLayout panel=k.card(),modes=k.row();
        mode(modes,s("busName"),s("busPrice"),false);k.gap(modes,9);
        mode(modes,"约车直达",s("carPrice"),true);k.add(panel,modes);
        k.add(panel,k.text("两人全程预计  "+s("total"),16,INK,true),13);
        k.add(panel,k.text(s("diff"),13,MUTED,false),3);
        hint(panel,s("paid"),false);
        if(flag("car")) {
            TextView quote=k.btn("整车 ¥"+s("fare")+"  ·  "+num("minutes")+" 分钟   修改",null,false);
            k.touch(quote);quote.setOnClickListener(v->quote());k.add(panel,quote,11);
            hint(panel,s("help"),false);
            toggle(panel,"booked","已确认司机、接车时间和上车点","booked");
            toggle(panel,"verified","已核实桥况，更新了导航时间","verified");
        } else k.add(panel,k.btn("分段选择公交、打车或电动车","ret:transit",false),12);
        hint(panel,s("advice"),flag("caution"));k.add(root,panel,12);
    }
    private void quote() {
        LinearLayout fields=k.col();k.pad(fields,22,12);
        EditText price=new EditText(k.ctx),minutes=new EditText(k.ctx);
        price.setInputType(InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_FLAG_DECIMAL);
        minutes.setInputType(InputType.TYPE_CLASS_NUMBER);
        price.setText(s("fare"));minutes.setText(s("minutes"));
        price.setSelectAllOnFocus(true);minutes.setSelectAllOnFocus(true);
        k.add(fields,k.text("含桥费整车价（元）",14,INK,true));k.add(fields,price,6);
        k.add(fields,k.text("导航车程（分钟）",14,INK,true),10);k.add(fields,minutes,6);
        for(EditText e:new EditText[]{minutes,price}){
            k.bg(e,BG,13);k.pad(e,12,10);e.setMinHeight(k.dp(47));e.setTextColor(INK);e.setTextSize(16);
        }
        TextView save=k.btn("更新报价与车程",null,true);k.touch(save);
        android.app.Dialog dlg=NativePanels.local(k,"调整约车预案",fields,save);
        save.setOnClickListener(v->{
            String amount=price.getText().toString().trim(),time=minutes.getText().toString().trim();
            if(!amount.matches("[0-9]{1,7}([.][0-9]{1,2})?") || Double.parseDouble(amount)<0.01 || Double.parseDouble(amount)>9999999){
                price.setError("请输入 0.01 至 9999999 元");return;
            }
            if(!time.matches("[0-9]{1,3}")||Integer.parseInt(time)<1||Integer.parseInt(time)>600){
                minutes.setError("请输入 1 至 600 分钟");return;
            }
            try {
                JSONObject data=new JSONObject().put("fare",amount).put("minutes",time);
                dlg.dismiss();k.send("ret:quote",data);
            }catch(JSONException e){price.setError("请核对金额");}
        });
    }
    private void pickTrain() {
        String[] parts=s("train").split(":");
        new TimePickerDialog(k.ctx,(view,h,m)->k.act(String.format(Locale.ROOT,"ret:time:%02d:%02d",h,m)),
            Integer.parseInt(parts[0]),Integer.parseInt(parts[1]),true).show();
    }
    private void chooseBuffer() {
        JSONArray options=d.optJSONArray("options");if(options==null)return;
        String[] values=new String[options.length()];int chosen=-1;
        for(int i=0;i<values.length;i++){
            values[i]=options.optInt(i)+" 分钟";if(options.optInt(i)==num("buffer"))chosen=i;
        }
        new AlertDialog.Builder(k.ctx).setTitle("发车前预留")
            .setSingleChoiceItems(values,chosen,(dialog,index)->{
                dialog.dismiss();k.act("ret:buffer:"+options.optInt(index));
            }).setNegativeButton("取消",null).show();
    }
    private void segment(LinearLayout row,String text,boolean selected,String action){
        if(row.getChildCount()>0)k.gap(row,6);
        TextView option=k.pill(text,selected,action);k.pad(option,2,7);option.setMinHeight(k.dp(40));
        option.setSelected(selected);k.flex(row,option);
    }
    private void clock() {
        LinearLayout panel=k.card(),head=heading("clock","返程高铁");
        TextView change=k.pill(s("train")+"  修改",false,null);
        k.touch(change);change.setOnClickListener(v->pickTrain());k.add(head,change);k.add(panel,head);
        LinearLayout presets=k.row();JSONArray options=d.optJSONArray("presets");
        for(int i=0;options!=null&&i<options.length();i++){
            String value=options.optString(i);
            segment(presets,value,value.equals(s("train")),"ret:time:"+value);
        }
        k.add(panel,presets,10);
        LinearLayout row=k.row();row.setMinimumHeight(k.dp(46));
        k.flex(row,k.text("发车前预留",14,INK,true));k.add(row,k.text(num("buffer")+" 分钟",14,BLUE,true));
        k.gap(row,6);k.add(row,k.icon("chevronDown",15,BLUE));
        k.touch(row);row.setOnClickListener(v->chooseBuffer());k.add(panel,row,7);
        toggle(panel,"cap","元旦最晚按 18:00 到站倒推","cap");
        k.add(root,panel,11);
    }
    private void trial() {
        LinearLayout panel=k.card(),head=heading("route","延误试算");
        if(flag("complete")) k.add(head,k.pill("自定义",false,"ret:delay"));k.add(panel,head);
        if(flag("complete")){
            LinearLayout lag=k.row();
            for(int value:new int[]{0,15,30,60})
                segment(lag,value==0?"按计划":"+"+value+" 分",num("lag")==value,"ret:lag:"+value);
            k.add(panel,lag,10);hint(panel,s("trial"),!"ok".equals(s("risk")));
        }else hint(panel,"先补齐返程交通，再试算到站时间。",true);
        k.add(root,panel,11);
    }
    private void steps() {
        LinearLayout head=heading("list","返程分段");
        if(flag("undo")) k.add(head,k.tool("undo","撤销修改","ret:undo"));
        if(flag("redo")) k.add(head,k.tool("redo","重做修改","ret:redo"));
        k.add(head,k.tool("add","增加返程段","ret:add"));k.add(root,head,13);
        JSONArray rows=d.optJSONArray("steps");
        for(int i=0;rows!=null&&i<rows.length();i++){
            JSONObject item=rows.optJSONObject(i);String key=item.optString("key");
            LinearLayout panel=k.card(),line=k.row();boolean done=item.optBoolean("done");
            k.flex(line,k.text(item.optString("title"),16,done?GREEN:INK,true));
            k.add(line,k.pill(done?"已完成":"完成",done,"ret:done:"+key));k.add(panel,line);
            k.add(panel,k.text(item.optString("when")+"  ·  "+item.optInt("duration")+" 分钟",14,BLUE,true),4);
            if(!item.optString("lock").isEmpty())hint(panel,"锁定 "+item.optString("lock")+
                    (item.optInt("conflict")>0?"，晚 "+item.optInt("conflict")+" 分钟":""),item.optInt("conflict")>0);
            hint(panel,item.optString("note"),false);
            LinearLayout actions=k.row();
            if(item.optBoolean("transit")) segment(actions,"交通",false,"ret:transit:"+key);
            segment(actions,"编辑",false,"ret:edit:"+key);segment(actions,"记账",false,"ret:bill:"+key);
            k.add(panel,actions,10);k.add(root,panel,9);
        }
        LinearLayout end=k.row();
        k.flex(end,k.btn("新增返程段","ret:add",false));k.gap(end,9);
        k.flex(end,k.btn("高级编排","is:advanced",false));k.add(root,end,10);
        LinearLayout guide=k.card();k.add(guide,heading("pin",flag("car")?"接车与桥况":"途中换乘"));
        JSONArray tips=d.optJSONArray("tips");
        for(int i=0;tips!=null&&i<tips.length();i++)hint(guide,tips.optString(i),false);
        k.add(guide,heading("train","到站后"),14);hint(guide,s("station"),false);
        k.add(guide,k.btn("记晚饭","ret:bill:station-meal",false),11);k.add(root,guide,11);
    }
}
