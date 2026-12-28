package cn.niko.tripbook;

import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.app.TimePickerDialog;
import android.graphics.drawable.GradientDrawable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import static cn.niko.tripbook.Kit.*;

/** Editable drafts for ordinary travel, schedule segments and expenses.
 * The dialog owns input until upload, relinking or validation. */
final class TravelForms {
    private final Kit k;
    private final JSONObject model,values,options;
    private final LinearLayout body;
    private final String kind;
    private final LinkedHashMap<String,EditText> fields=new LinkedHashMap<>();
    private final ArrayList<Mode> modes=new ArrayList<>();
    private LinearLayout choices;
    private TextView addOption,routeHelp;
    private CheckBox closed;
    private int selected=0;
    private static final int TEXT=InputType.TYPE_CLASS_TEXT;
    private static final int INT=InputType.TYPE_CLASS_NUMBER;
    private static final int DECIMAL=INT|InputType.TYPE_NUMBER_FLAG_DECIMAL;

    static View build(Kit kit,JSONObject data){
        return new TravelForms(kit,data).render();
    }
    private TravelForms(Kit kit,JSONObject data){
        k=kit;model=data;kind=data.optString("kind");body=k.col();
        values=data.optJSONObject("values");options=data.optJSONObject("options");
    }
    private String get(String name){return values.optString(name);}
    private void update(String name,Object value){
        try{values.put(name,value);}catch(JSONException e){throw new IllegalArgumentException(e);}
    }
    private void tap(View v,View.OnClickListener listener){k.touch(v);v.setOnClickListener(listener);}
    private TextView note(String s){return k.text(s,13,MUTED,false);}
    private TextView caption(String s){return k.text(s,14,INK,true);}
    private LinearLayout field(String label,View input){
        LinearLayout column=k.col();k.add(column,caption(label));k.add(column,input,7);
        return column;
    }
    private void pair(View a,View b){
        LinearLayout row=k.row();row.setGravity(Gravity.TOP);
        k.flex(row,a);k.gap(row,10);k.flex(row,b);k.add(body,row,15);
    }
    private EditText edit(String label,String initial,String hint,int type,int max,boolean multi){
        EditText e=new EditText(k.ctx);
        e.setContentDescription(label);e.setHint(hint);e.setTextColor(INK);e.setHintTextColor(MUTED);
        e.setTextSize(16);e.setSingleLine(!multi);e.setInputType(type|(multi?InputType.TYPE_TEXT_FLAG_MULTI_LINE:0));
        if(multi){e.setGravity(Gravity.TOP|Gravity.START);e.setMinLines(2);e.setMaxLines(6);}
        else e.setImeOptions(type==TEXT?EditorInfo.IME_ACTION_NEXT:EditorInfo.IME_ACTION_DONE);
        e.setMinHeight(k.dp(multi?78:46));e.setSelectAllOnFocus(type!=TEXT);
        e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)});
        k.bg(e,BG,13);k.pad(e,11,10);
        e.setOnFocusChangeListener((v,focus)->{
            GradientDrawable bg=k.shape(focus?0xfff3f8ff:BG,13);
            if(focus)bg.setStroke(k.dp(1),BLUE);
            v.setBackground(bg);
        });
        e.setText(initial);
        return e;
    }
    private LinearLayout input(String id,String title,String hint,int type,int max){
        EditText e=edit(title,get(id),hint,type,max,id.equals("note")||id.equals("memo"));
        fields.put(id,e);return field(title,e);
    }
    private LinearLayout section(String icon,String title){
        LinearLayout bar=k.row();k.add(bar,k.icon(icon,19,BLUE));k.gap(bar,7);k.flex(bar,caption(title));return bar;
    }
    private LinearLayout select(String id,String title){
        JSONArray list=options.optJSONArray(id);
        int count=list.length();
        String[] names=new String[count],ids=new String[count];
        for(int i=0;i<count;i++){
            JSONObject item=list.optJSONObject(i);
            names[i]=item.optString("label");ids[i]=item.optString("id");
        }
        LinearLayout box=k.row();box.setMinimumHeight(k.dp(46));k.bg(box,BG,13);k.pad(box,11,9);
        TextView current=k.text("",15,INK,false);current.setMaxLines(id.equals("item")?3:2);
        current.setEllipsize(TextUtils.TruncateAt.END);
        for(int i=0;i<count;i++)if(ids[i].equals(get(id)))current.setText(names[i]);
        k.flex(box,current);k.add(box,k.icon("chevronDown",17,MUTED));
        tap(box,v->{
            int choice=-1;
            for(int i=0;i<count;i++)if(ids[i].equals(get(id))){choice=i;break;}
            new AlertDialog.Builder(k.ctx).setTitle(title)
                .setSingleChoiceItems(names,choice,(dialog,index)->{
                    dialog.dismiss();
                    if(ids[index].equals(get(id)))return;
                    update(id,ids[index]);current.setText(names[index]);
                    if(id.equals("item"))send("link");
                }).setNegativeButton("取消",null).show();
        });
        return field(title,box);
    }
    private LinearLayout date(){
        LinearLayout box=k.row();box.setMinimumHeight(k.dp(46));k.bg(box,SKY,13);k.pad(box,12,10);
        k.add(box,k.icon("calendar",19,BLUE));k.gap(box,8);
        TextView choice=k.text(get("start").replace('-','.'),16,BLUE,true);
        k.flex(box,choice);k.add(box,k.icon("chevronDown",17,BLUE));
        tap(box,v->{
            LocalDate day=LocalDate.parse(get("start"));
            new DatePickerDialog(k.ctx,(picker,y,m,d)->{
                if(y<1900||y>9998)return;
                update("start",LocalDate.of(y,m+1,d).toString());choice.setText(get("start").replace('-','.'));
            },day.getYear(),day.getMonthValue()-1,day.getDayOfMonth()).show();
        });
        return field("出发日期",box);
    }
    private LinearLayout lock(){
        LinearLayout box=k.row();k.bg(box,SKY,13);box.setMinimumHeight(k.dp(46));
        box.setPadding(k.dp(12),0,0,0);
        TextView time=k.text(get("lock").isEmpty()?"自动顺延":get("lock"),15,BLUE,true);
        k.flex(box,time);
        View clear=k.tool("close","解除时间锁定",null);
        clear.setVisibility(get("lock").isEmpty()?View.GONE:View.VISIBLE);
        k.add(box,clear);
        tap(clear,v->{update("lock","");time.setText("自动顺延");clear.setVisibility(View.GONE);});
        tap(box,v->{
            LocalTime t=get("lock").isEmpty()?LocalTime.of(9,0):LocalTime.parse(get("lock"));
            new TimePickerDialog(k.ctx,(picker,h,m)->{
                update("lock",String.format(Locale.ROOT,"%02d:%02d",h,m));time.setText(get("lock"));
                clear.setVisibility(View.VISIBLE);
            },t.getHour(),t.getMinute(),true).show();
        });
        return field("锁定开始时间",box);
    }

    private void photo(){
        boolean has=model.optBoolean("photo");
        LinearLayout head=section("photo",kind.equals("tfTrip")?"旅行封面":"实景照片");
        if(has){
            TextView clear=k.pill("移除",false,null);clear.setTextColor(RED);
            tap(clear,v->send("removePhoto"));k.add(head,clear);
        }
        k.add(body,head,17);
        if(has){
            ImageView img=k.photo("modal:preview",146);img.setContentDescription("已选照片");
            body.addView(img,new LinearLayout.LayoutParams(MATCH,k.dp(146)));
        }
        TextView choose=k.btn(has?"更换照片":"从手机选择照片",null,false);
        tap(choose,v->send("photo"));k.add(body,choose,9);
    }

    private void trip(){
        k.add(body,input("title","旅行名称","给这趟旅行取个名字",TEXT,60));
        if(!model.optBoolean("locked")){
            pair(input("origin","出发地","从哪里",TEXT,60),input("destination","目的地","到哪里",TEXT,60));
            k.add(body,date(),15);
            k.add(body,note("天数在每套方案中单独设置。"),7);
            pair(input("people","人数（含自己）","1–20 人",INT,2),input("budget","总预算（元）","不限填 0",DECIMAL,10));
        }
        if(!model.optString("help").isEmpty())k.add(body,note(model.optString("help")),9);
        photo();
    }
    private void step(){
        k.add(body,input("title","行程名称","例如，沿海散步",TEXT,60));
        pair(select("category","费用类别"),lock());
        pair(input("duration","用时（分钟）","0–1440",INT,4),input("estimate","全员花费（元）","预计金额",DECIMAL,10));
        transport();
        k.add(body,input("place","地图地点","地点名称或详细地址",TEXT,160),15);
        k.add(body,input("note","旅行笔记","写下想拍的风景或转车提醒",TEXT,500),15);
        photo();
    }
    private void bill(){
        k.add(body,select("item","关联行程"));
        pair(input("amount","实付金额（元）","0.00",DECIMAL,10),select("category","分类"));
        k.add(body,input("title","消费名称","例如，午餐",TEXT,60),15);
        pair(select("day","消费日期"),select("payer","谁付的钱"));
        if(model.optBoolean("linked")){
            LinearLayout details=k.col();k.bg(details,SKY,13);k.pad(details,10,9);
            k.add(details,k.text(model.optString("linkText"),13,BLUE,true));
            closed=new CheckBox(k.ctx);closed.setChecked(values.optBoolean("closed"));
            closed.setText("结清这段行程，预计只计实付");closed.setTextSize(14);closed.setTextColor(INK);
            k.add(details,closed,4);k.add(body,details,11);
        }
        k.add(body,input("memo","备注","选填",TEXT,500),15);
    }

    private final class Mode {
        final EditText label,duration,cost;
        final RadioButton choice;
        final LinearLayout card;
        Mode(String name,String mins,String price){
            label=edit("交通方式",name,"如公交",TEXT,24,false);
            duration=edit("用时（分钟）",mins,"分钟",INT,4,false);
            cost=edit("全员费用（元）",price,"元",DECIMAL,10,false);
            choice=new RadioButton(k.ctx);choice.setText("采用此方式");choice.setTextSize(13);choice.setTextColor(INK);
            choice.setOnClickListener(v->{selected=modes.indexOf(this);updateSelection();});
            card=k.col();k.pad(card,10,5);
            LinearLayout controls=k.row();k.flex(controls,choice);
            View remove=k.tool("close","移除此交通方式",null);k.add(controls,remove);
            tap(remove,v->{int i=modes.indexOf(this);modes.remove(this);choices.removeView(card);
                if(i==selected)selected=0;else if(i<selected)selected--;
                updateSelection();
            });
            k.add(card,controls);
            LinearLayout labels=k.row();k.flex(labels,note("方式"));k.gap(labels,5);
            k.flex(labels,note("分钟"));k.gap(labels,5);k.flex(labels,note("全员费用"));
            k.add(card,labels);
            LinearLayout row=k.row();
            k.flex(row,label);k.gap(row,5);k.flex(row,duration);k.gap(row,5);k.flex(row,cost);
            k.add(card,row,4);k.gap(card,5);
            modes.add(this);k.add(choices,card,8);
        }
        JSONObject data() throws JSONException {
            return new JSONObject().put("mode",text(label)).put("duration",text(duration)).put("cost",text(cost));
        }
    }
    private void updateSelection(){
        routeHelp.setText(modes.isEmpty()?"可添加多种交通方式，随时切换。":"用时和花费按所选方式计算，切换后自动重排。");
        addOption.setVisibility(modes.size()>=12?View.GONE:View.VISIBLE);
        for(int i=0;i<modes.size();i++){
            Mode row=modes.get(i);boolean active=i==selected;
            row.choice.setChecked(active);row.choice.setText(active?"已选用":"采用此方式");
            row.choice.setTextColor(active?BLUE:MUTED);
            GradientDrawable bg=k.shape(WHITE,14);bg.setStroke(k.dp(1),active?BLUE:LINE);
            row.card.setBackground(bg);
        }
    }
    private void transport(){
        LinearLayout header=section("route","分段交通");k.add(body,header,16);
        routeHelp=note("");k.add(body,routeHelp,5);choices=k.col();k.add(body,choices);
        addOption=k.btn("＋  添加交通方式",null,false);
        tap(addOption,v->{
            String[] names={"公交","打车","租电动车","步行"};
            int i=modes.size();if(i>=12)return;
            String name="";
            for(String candidate:names){
                boolean taken=false;
                for(Mode m:modes)if(candidate.equals(text(m.label))){taken=true;break;}
                if(!taken){name=candidate;break;}
            }
            Mode added=new Mode(name,text(fields.get("duration")),text(fields.get("estimate")));
            updateSelection();
            added.label.post(()->{added.label.requestFocus();added.label.selectAll();});
        });k.add(body,addOption,8);
        JSONArray list=model.optJSONArray("modes");
        for(int i=0;i<list.length();i++){
            JSONObject row=list.optJSONObject(i);
            new Mode(row.optString("mode"),row.optString("duration"),row.optString("cost"));
            if(row.optBoolean("selected"))selected=i;
        }
        updateSelection();
    }
    private String text(EditText field){return field.getText().toString().trim();}
    private boolean invalid(EditText field,String message){
        field.requestFocus();field.setError(message);return true;
    }
    private boolean badInteger(EditText input,int min,int max){
        try{
            int n=Integer.parseInt(text(input));
            if(n>=min&&n<=max)return false;
        }catch(NumberFormatException ignored){}
        return invalid(input,"请输入 "+min+"–"+max+" 的整数");
    }
    private boolean badMoney(EditText input,boolean paid){
        String amount=text(input);
        if(!amount.matches("(?:[0-9]{1,7}(?:\\.[0-9]{0,2})?|\\.[0-9]{1,2})"))return invalid(input,"请输入金额，最多保留两位小数");
        double value=Double.parseDouble(amount);
        if(paid&&value<=0)return invalid(input,"实付金额须大于 0");
        if(value>9999999)return invalid(input,"金额不能超过 9,999,999 元");
        return false;
    }
    private boolean valid(){
        EditText title=fields.get("title");
        if(text(title).isEmpty()){invalid(title,"请填写名称");return false;}
        if(fields.containsKey("people")&&badInteger(fields.get("people"),1,20))return false;
        if(fields.containsKey("duration")&&badInteger(fields.get("duration"),0,1440))return false;
        for(String id:new String[]{"budget","estimate","amount"}){
            if(fields.containsKey(id)&&badMoney(fields.get(id),id.equals("amount")))return false;
        }
        for(Mode mode:modes){
            if(text(mode.label).isEmpty()){invalid(mode.label,"请填写交通方式");return false;}
            if(badInteger(mode.duration,0,1440)||badMoney(mode.cost,false))return false;
        }
        return true;
    }
    private void send(String command){
        if(command.equals("save")&&!valid())return;
        for(Map.Entry<String,EditText> f:fields.entrySet())update(f.getKey(),f.getValue().getText().toString());
        if(closed!=null)update("closed",closed.isChecked());
        try{
            JSONArray rows=new JSONArray();
            for(Mode mode:modes)rows.put(mode.data());
            JSONObject payload=new JSONObject().put("formToken",model.optLong("formToken"))
                .put("values",values).put("modes",rows).put("selected",selected);
            k.send("tf:"+command,payload);
        }catch(JSONException e){
            Toast.makeText(k.ctx,"请检查输入内容",Toast.LENGTH_SHORT).show();
        }
    }
    private View render(){
        switch(kind){
            case "tfTrip":trip();break;
            case "tfStep":step();break;
            case "tfBill":bill();break;
        }
        String err=model.optString("error");
        if(!err.isEmpty()){
            TextView warning=k.text(err,14,RED,true);k.bg(warning,0xffffefe6,12);k.pad(warning,12);
            k.add(body,warning,14);
            Toast.makeText(k.ctx,err,Toast.LENGTH_SHORT).show();
        }
        TextView save=k.btn(model.optString("save","保存"),null,true);
        save.setTag(NativePanels.PIN);save.setMinHeight(k.dp(47));save.setTextSize(16);
        tap(save,v->send("save"));k.add(body,save,19);
        if(model.optBoolean("canDelete")){
            TextView delete=k.btn("删除这笔支出",null,false);delete.setTextColor(RED);k.bg(delete,0xffffefe6,14);
            tap(delete,v->send("delete"));k.add(body,delete,10);
        }
        k.gap(body,8);return body;
    }
}

