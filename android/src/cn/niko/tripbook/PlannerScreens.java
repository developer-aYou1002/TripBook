package cn.niko.tripbook;

import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.app.TimePickerDialog;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.SystemClock;
import android.text.*;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.widget.*;
import java.util.Locale;
import org.json.*;
import static cn.niko.tripbook.Kit.*;

/** Only display data crosses the bridge. The planner owns the draft and all validation. */
final class PlannerScreens {
    private final Kit k;
    private final JSONObject data,d;
    private final LinearLayout root;
    private final int step;
    private static final String[] STEPS={"行程","偏好","时间","核对"};

    static View build(Kit k,String page,JSONObject data){
        return new PlannerScreens(k,data).buildContent();
    }
    private PlannerScreens(Kit k,JSONObject data){
        this.k=k;
        this.data=data;
        this.d=data.optJSONObject("draft");
        this.step=data.optInt("step");
        root=k.col();
    }
    private View buildContent(){
        String stage=s("stage");
        if(stage.equals("form")||stage.equals("confirm")&&!data.optBoolean("revision"))progress();
        if(!s("alert").isEmpty())warn(root,s("alert"));
        switch(stage){
            case "form":
                if(step==0)basic();else if(step==1)preferences();else timing();
                break;
            case "edit":revision();break;
            case "confirm":review();break;
            case "busy":busy();break;
            case "result":results();break;
            case "change":changes();break;
        }
        return root;
    }
    private String s(String key){return data.optString(key,"");}
    private static JSONObject json(Object... fields){
        JSONObject object=new JSONObject();
        try{for(int i=0;i<fields.length;i+=2)object.put((String)fields[i],fields[i+1]);}
        catch(JSONException e){throw new IllegalArgumentException(e);}
        return object;
    }
    private void change(String field,Object value){k.send("ps:set",json("field",field,"value",value));}
    private void click(View v,View.OnClickListener action){k.touch(v);v.setOnClickListener(action);}
    private LinearLayout card(){
        LinearLayout box=k.card();k.add(root,box,12);return box;
    }
    private TextView centered(String label,int size,int color,boolean bold){
        TextView t=k.text(label,size,color,bold);t.setGravity(Gravity.CENTER);return t;
    }
    private void note(LinearLayout box,String label){
        if(!label.isEmpty())k.add(box,k.text(label,13,MUTED,false),8);
    }
    private void warn(LinearLayout box,String label){
        TextView t=k.text(label,13,RED,true);k.bg(t,0xffffeee7,13);k.pad(t,12,10);k.add(box,t,10);
    }
    private LinearLayout heading(LinearLayout box,String label,String icon){
        LinearLayout row=k.row();k.add(box,row);
        if(!icon.isEmpty()){k.add(row,k.icon(icon,19,BLUE));k.gap(row,8);}
        k.flex(row,k.text(label,16,INK,true));return row;
    }
    private void title(String label,String action,String link){
        LinearLayout row=k.row();k.add(root,row,15);
        k.flex(row,k.text(label,23,INK,true));
        if(action!=null){k.gap(row,5);k.add(row,k.pill(link,false,action));}
    }
    private void pair(LinearLayout box,String label,String value){
        LinearLayout row=k.row();k.add(box,row,11);
        k.flex(row,k.text(label,14,MUTED,false));k.gap(row,7);
        TextView t=k.text(value,14,INK,true);t.setGravity(Gravity.END);k.flex(row,t);
    }
    private void primary(String label,String action){
        TextView v=k.btn(label,action,true);v.setMinHeight(k.dp(50));v.setTextSize(16);
        if(action==null)v.setAlpha(.42f);
        k.add(root,v,16);
    }
    private void links(String left,String leftAction,String right,String rightAction){
        LinearLayout row=k.row();k.add(root,row,8);
        TextView a=k.btn(left,leftAction,false),b=k.btn(right,rightAction,false);
        k.bg(a,0,0);k.bg(b,0,0);k.flex(row,a);k.flex(row,b);
    }
    private void progress(){
        LinearLayout bar=k.row();k.add(root,bar);
        for(int i=0;i<STEPS.length;i++){
            if(i>0)k.gap(bar,5);
            LinearLayout cell=k.col();
            TextView label=centered((i<step?"✓ ":i+1+" ")+STEPS[i],13,i<=step?BLUE:MUTED,i==step);
            label.setMinHeight(k.dp(33));k.add(cell,label);
            View stripe=new View(k.ctx);stripe.setMinimumHeight(k.dp(4));k.bg(stripe,i<=step?BLUE:LINE,4);
            k.add(cell,stripe,2);
            if(i<step)k.tap(cell,"ps:previous:"+i);
            k.flex(bar,cell);
        }
    }
    private EditText input(String name,String value,String hint,int limit,int type){
        EditText field=new EditText(k.ctx);
        boolean multiline=(type&InputType.TYPE_TEXT_FLAG_MULTI_LINE)!=0;
        field.setTextSize(15);field.setTextColor(INK);field.setHintTextColor(MUTED);
        field.setSingleLine(!multiline);field.setInputType(type);
        field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(limit)});
        if(multiline){field.setGravity(Gravity.TOP|Gravity.START);field.setMinLines(3);}
        else field.setImeOptions(EditorInfo.IME_ACTION_DONE|EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        field.setHint(hint);field.setText(value);field.setMinHeight(k.dp(46));
        k.bg(field,BG,12);k.pad(field,12,10);
        if(name!=null)field.addTextChangedListener(new TextWatcher(){
            public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            public void onTextChanged(CharSequence s,int start,int before,int count){}
            public void afterTextChanged(Editable text){
                k.send("ps:sync",json("field",name,"value",text.toString()));
            }
        });
        return field;
    }
    private EditText field(String key,String hint){
        return input(key,d.optString(key),hint,60,InputType.TYPE_CLASS_TEXT);
    }
    private EditText memo(String key,String value,String hint){
        return input(key,value,hint,500,InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE);
    }
    private void routeField(LinearLayout box,String text,String key,String hint,int color){
        LinearLayout row=k.row();k.add(box,row);
        View marker=new View(k.ctx);k.bg(marker,color,5);row.addView(marker,k.dp(9),k.dp(9));k.gap(row,7);
        k.add(row,k.text(text,13,MUTED,true));k.gap(row,9);
        EditText t=field(key,hint);k.bg(t,0,0);k.pad(t,1,8);k.flex(row,t);
    }
    private void counter(LinearLayout box,String label,String key,int max,String unit){
        LinearLayout row=k.row();k.add(box,row,4);k.flex(row,k.text(label,14,INK,true));
        int value=d.optInt(key);
        for(int i=-1;i<=1;i++){
            if(i==0){
                TextView t=centered(value+" "+unit,15,INK,true);
                t.setMinWidth(k.dp(69));k.add(row,t);continue;
            }
            final int next=value+i;
            boolean enabled=next>0&&next<=max;
            TextView v=centered(i<0?"−":"+",21,enabled?LINK:MUTED,true);
            v.setContentDescription((i<0?"减少":"增加")+label);
            v.setMinHeight(k.dp(39));v.setMinWidth(k.dp(39));k.bg(v,enabled?SKY:BG,12);
            if(enabled)click(v,x->change(key,next));
            k.add(row,v);
        }
    }
    private LinearLayout link(LinearLayout box,String label,String value,String icon){
        LinearLayout row=k.row();k.add(box,row,3);row.setMinimumHeight(k.dp(48));
        if(!icon.isEmpty()){k.add(row,k.icon(icon,18,BLUE));k.gap(row,7);}
        k.flex(row,k.text(label,14,INK,true));
        if(!value.isEmpty())k.add(row,k.text(value,14,BLUE,true));
        k.gap(row,4);k.add(row,k.icon("next",16,MUTED));return row;
    }
    private void selectDate(){
        String[] date=d.optString("start").split("-");
        new DatePickerDialog(k.ctx,(picker,y,m,day)->change("start",String.format(Locale.US,"%04d-%02d-%02d",y,m+1,day)),
          Integer.parseInt(date[0]),Integer.parseInt(date[1])-1,Integer.parseInt(date[2])).show();
    }
    private void basic(){
        title("这次，去哪儿？","aiExample","填入南澳示例");
        LinearLayout box=card(),row=k.row(),route=k.col();
        k.add(box,row);k.flex(row,route);
        routeField(route,"出发地","origin","如 深圳北",BLUE);
        k.add(route,k.divider());
        routeField(route,"目的地","destination","如 汕头、南澳岛",ORANGE);
        FrameLayout swap=k.tool("swap","交换出发地和目的地","ps:swap");k.bg(swap,SKY,16);k.add(row,swap);
        k.add(box,k.divider(),2);
        click(link(box,"出发日期",d.optString("start").replace('-','.'),"calendar"),v->selectDate());
        counter(box,"旅行天数","dayCount",12,"天");counter(box,"同行人数（含自己）","people",20,"人");

        LinearLayout options=card(),budget=k.row();k.add(options,budget);
        k.add(budget,k.text("全员预算  ¥",14,INK,true));k.gap(budget,12);
        EditText money=input("budget",d.optString("budget"),"选填，人民币",10,InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_FLAG_DECIMAL);
        money.setGravity(Gravity.END|Gravity.CENTER_VERTICAL);k.flex(budget,money);
        k.add(options,k.text("生成几套方案？",14,INK,true),14);
        LinearLayout count=k.row();k.add(options,count,9);
        for(int i=1;i<=3;i++){
            boolean enabled=i*d.optInt("dayCount")<=18;
            TextView v=option(i+" 套",d.optInt("planCount")==i,enabled?"aiCount:"+i:null);
            if(!enabled)v.setAlpha(.4f);
            if(i>1)k.gap(count,6);k.flex(count,v);
        }
        if(d.optInt("dayCount")>6)note(options,"天数 × 方案数最多为 18，已按天数调整。");
        k.add(root,new AiModes(k,false),14);
        primary("下一步 · 旅行偏好","ps:next");
        links("清空重填","aiReset","看离线示例","aiDemo");
    }
    private TextView option(String text,boolean selected,String action){
        TextView t=centered(text,14,selected?WHITE:INK,selected);
        t.setSelected(selected);k.pad(t,4,8);t.setMinHeight(k.dp(41));
        k.bg(t,selected?BLUE:BG,13);k.tap(t,action);return t;
    }
    private void grid(LinearLayout box,JSONArray choices,JSONArray selected,int columns,String action){
        LinearLayout row=null;
        for(int i=0;i<choices.length();i++){
            if(i%columns==0){row=k.row();k.add(box,row,7);}else k.gap(row,6);
            String item=choices.optString(i);
            boolean active=false;
            for(int j=0;j<selected.length();j++)if(item.equals(selected.optString(j)))active=true;
            k.flex(row,option(item,active,action+":"+i));
        }
    }
    private void preferences(){
        title("喜欢怎样旅行？",null,null);
        LinearLayout box=card();
        heading(box,"旅行节奏","clock");
        grid(box,new JSONArray().put("轻松").put("适中").put("紧凑"),new JSONArray().put(d.optString("pace")),3,"aiPace");
        k.gap(box,17);heading(box,"交通偏好","train");
        grid(box,data.optJSONArray("ways"),new JSONArray().put(d.optString("transport")),2,"ps:mode");
        box=card();LinearLayout header=heading(box,"旅行兴趣","star");k.add(header,k.text("可多选",12,MUTED,false));
        grid(box,data.optJSONArray("interests"),d.optJSONArray("likes"),2,"aiLike");
        k.add(box,memo("free",d.optString("free"),"补充要求（选填）\n如住老城，第二天上岛看海。"),12);
        primary("下一步 · 固定时间","ps:next");
    }
    private interface TimeChoice{void choose(String value);}
    private void timePicker(String value,boolean clear,TimeChoice listener){
        String[] parts=(value.isEmpty()?"19:00":value).split(":");
        TimePickerDialog dlg=new TimePickerDialog(k.ctx,(view,h,m)->listener.choose(String.format(Locale.US,"%02d:%02d",h,m)),
           Integer.parseInt(parts[0]),Integer.parseInt(parts[1]),true);
        if(clear)dlg.setButton(AlertDialog.BUTTON_NEUTRAL,"清除时间",(dialog,button)->listener.choose(""));
        dlg.show();
    }
    private void timing(){
        title("有哪些时间要留出？",null,null);
        LinearLayout box=card();heading(box,"固定安排","lock");
        note(box,"把已订的高铁、预约和门票留在每一套方案里。");
        JSONArray fixed=d.optJSONArray("fixed");
        for(int i=0;i<fixed.length();i++){
            JSONObject f=fixed.optJSONObject(i);
            LinearLayout row=k.row(),info=k.col();k.add(box,row,12);k.flex(row,info);
            k.add(info,k.text(f.optString("title"),15,INK,true));
            int day=f.optInt("day")+1;
            k.add(info,k.text("第 "+day+" 天 · "+f.optString("time")+" · "+f.optInt("duration")+" 分钟"+
                (f.has("estimate")?" · ¥"+f.optString("estimate"):""),13,day>d.optInt("dayCount")?RED:MUTED,false),4);
            final int index=i;click(info,v->fixedDialog(index,f));
            FrameLayout edit=k.tool("edit","编辑固定安排",null);click(edit,v->fixedDialog(index,f));k.add(row,edit);
            FrameLayout delete=k.tool("trash","移除固定安排",null);
            click(delete,v->new AlertDialog.Builder(k.ctx).setTitle("移除这项安排？").setMessage(f.optString("title"))
                .setNegativeButton("取消",null).setPositiveButton("移除",(dialog,b)->k.act("aiDelFixed:"+index)).show());
            k.add(row,delete);
        }
        if(fixed.length()<12){
            TextView add=k.btn("＋ 添加固定安排",null,false);click(add,v->fixedDialog(-1,new JSONObject()));k.add(box,add,12);
        }
        box=card();heading(box,"末日返程倒推","train");
        k.add(box,field("station","返程车站或机场（选填）"),12);
        String departure=d.optString("departure");
        click(link(box,"发车或起飞",departure.isEmpty()?"选择时间":departure,"clock"),v->timePicker(departure,true,x->change("departure",x)));
        if(!departure.isEmpty()){
            click(link(box,"提前到达",d.optInt("buffer")+" 分钟",""),v->bufferDialog());
            TextView summary=k.text("最晚 "+s("target")+" 到达返程地点",15,s("target").startsWith("前日")?RED:LINK,true);
            k.pad(summary,12);k.bg(summary,SKY,12);k.add(box,summary,6);
        }else note(box,"选填。指定返程时刻后，按提前到达的目标倒排行程。");
        primary("核对旅行条件","ps:next");
        note(root,"下一步可以查看发给 DeepSeek 的内容。确认后才会联网。");
    }
    private void bufferDialog(){
        NumberPicker picker=new NumberPicker(k.ctx);picker.setMinValue(0);picker.setMaxValue(360);
        picker.setWrapSelectorWheel(false);picker.setValue(d.optInt("buffer"));
        new AlertDialog.Builder(k.ctx).setTitle("提前到达（分钟）").setView(picker).setNegativeButton("取消",null)
          .setPositiveButton("确定",(dialog,b)->{picker.clearFocus();change("buffer",picker.getValue());}).show();
    }
    private Spinner spinner(String[] entries,int position){
        Spinner view=new Spinner(k.ctx,Spinner.MODE_DIALOG);
        ArrayAdapter<String> adapter=new ArrayAdapter<>(k.ctx,android.R.layout.simple_spinner_item,entries);
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        view.setAdapter(adapter);view.setSelection(position);view.setMinimumHeight(k.dp(45));return view;
    }
    private void fixedDialog(int index,JSONObject old){
        LinearLayout box=k.col();k.pad(box,20,12);
        EditText name=input(null,old.optString("title"),"安排名称，如去程高铁",60,InputType.TYPE_CLASS_TEXT);
        k.add(box,name);
        String[] dates=new String[d.optInt("dayCount")];
        for(int i=0;i<dates.length;i++)dates[i]="第 "+(i+1)+" 天";
        Spinner day=spinner(dates,Math.min(old.optInt("day"),dates.length-1));
        TextView when=k.btn(old.optString("time","09:00"),null,false);when.setContentDescription("选择开始时间");
        click(when,v->timePicker(when.getText().toString(),false,when::setText));
        LinearLayout row=k.row();k.add(box,row,12);k.flex(row,day);k.gap(row,4);k.flex(row,when);
        k.add(box,k.text("用时（分钟）",13,MUTED,true),12);
        EditText duration=input(null,old.optString("duration","60"),"0–1440",4,InputType.TYPE_CLASS_NUMBER);k.add(box,duration,5);
        JSONObject categories=data.optJSONObject("categories");JSONArray names=categories.names();
        String[] labels=new String[names.length()];int at=0;
        for(int i=0;i<labels.length;i++){
            labels[i]=categories.optString(names.optString(i));if(names.optString(i).equals(old.optString("category","other")))at=i;
        }
        Spinner category=spinner(labels,at);k.add(box,category,6);
        EditText cost=input(null,old.optString("estimate"),"全员费用（元）",10,InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_FLAG_DECIMAL);
        k.add(box,cost,5);
        note(box,"费用留空由 AI 估算。如含往返车票，请在名称里注明。");
        TextView save=k.btn("保存",null,true);k.touch(save);
        android.app.Dialog dlg=NativePanels.local(k,index<0?"添加固定安排":"修改固定安排",box,save);
        save.setOnClickListener(v->{
            String title=name.getText().toString().trim(),time=when.getText().toString(),price=cost.getText().toString();
            if(title.isEmpty()){name.setError("请填写安排名称");return;}
            int minutes;
            try{minutes=Integer.parseInt(duration.getText().toString());}
            catch(NumberFormatException e){duration.setError("请填写分钟数");return;}
            int start=Integer.parseInt(time.substring(0,2))*60+Integer.parseInt(time.substring(3));
            if(minutes<0||start+minutes>1440){duration.setError("跨日安排请拆开填写");return;}
            if(!price.isEmpty()&&(!price.matches("[0-9]+(\\.[0-9]{1,2})?")||Double.parseDouble(price)>9999999)){
                cost.setError("请填 0–9999999 元，最多两位小数");return;
            }
            k.send("ps:fixed",json("index",index,"name",title,"day",day.getSelectedItemPosition(),"time",time,
                "duration",minutes,"category",names.optString(category.getSelectedItemPosition()),"estimate",price));
            dlg.dismiss();
        });
    }
    private void revision(){
        LinearLayout box=card(),header=heading(box,s("name"),"route");
        JSONArray dates=data.optJSONArray("dates"),rows=data.optJSONArray("rows");
        final String[] names=new String[dates.length()];
        for(int i=0;i<names.length;i++)names[i]=dates.optString(i);
        int day=data.optInt("day"),allowed=data.optInt("allowed");
        click(link(box,"选择日期",names[day],""),v->new AlertDialog.Builder(k.ctx).setTitle("修改哪天的安排？")
            .setSingleChoiceItems(names,day,(dlg,index)->{dlg.dismiss();if(index!=day)k.act("ps:day:"+index);}).show());
        if(rows.length()==0)note(box,"当天暂时没有安排，可以直接描述想去的地方。");
        else if(allowed==0)warn(box,"这一天的安排都受保护，请换一天。");
        else{
            LinearLayout line=k.row();k.add(box,line,8);
            k.flex(line,k.text("已选 "+data.optInt("chosen")+" / "+allowed+" 项",14,BLUE,true));
            k.add(line,k.pill(allowed==data.optInt("chosen")?"取消全选":"全选可改项",false,"aiChoose"));
            note(box,"仅改勾选项。其余行程可能顺延，锁定时间不变。");
        }
        for(int i=0;i<rows.length();i++){
            JSONObject item=rows.optJSONObject(i);String reason=item.optString("reason");
            boolean selected=item.optBoolean("checked"),locked=!reason.isEmpty();
            LinearLayout row=k.row(),info=k.col();k.add(box,row,8);
            k.bg(row,selected?SKY:BG,13);k.pad(row,10);
            if(!locked){
                TextView tick=centered(selected?"✓":"",14,WHITE,true);
                GradientDrawable circle=k.shape(selected?BLUE:WHITE,11);circle.setStroke(k.dp(1),selected?BLUE:MUTED);
                tick.setBackground(circle);row.addView(tick,k.dp(22),k.dp(22));
                k.tap(row,"ps:pick:"+i);row.setSelected(selected);
            }else k.add(row,k.icon("lock",20,MUTED));
            k.gap(row,10);k.flex(row,info);
            k.add(info,k.text(item.optString("title"),14,locked?MUTED:INK,true));
            k.add(info,k.text(item.optString("span"),13,MUTED,false),4);
            if(locked)k.add(row,k.text(reason,12,MUTED,false));
        }
        if(allowed==0&&rows.length()>0)return;
        box=card();heading(box,"想怎么改？","spark");
        k.add(box,memo("words",s("words"),"如午饭后多逛半小时，把后面的公交换成打车。"),10);
        grid(box,data.optJSONArray("suggestions"),new JSONArray(),2,"ps:say");
        k.add(root,new AiModes(k,false),14);
        primary("核对修改范围","ps:review");
    }
    private void rawDialog(){
        ScrollView scroll=new ScrollView(k.ctx);TextView content=k.text(s("raw"),13,INK,false);
        content.setTypeface(Typeface.MONOSPACE);content.setTextIsSelectable(true);k.pad(content,20,14);scroll.addView(content);
        new AlertDialog.Builder(k.ctx).setTitle("本次发送的旅行数据").setView(scroll).setPositiveButton("关闭",null).show();
    }
    private void review(){
        boolean revision=data.optBoolean("revision"),ready=data.optBoolean("hasKey");
        LinearLayout trip=card();heading(trip,s("name"),"route");
        note(trip,s("subtitle"));JSONArray rows=data.optJSONArray("lines");
        for(int i=0;i<rows.length();i++){
            JSONArray line=rows.optJSONArray(i);pair(trip,line.optString(0),line.optString(1));
        }
        note(trip,s("notes"));
        if(revision)note(trip,"发送当天基本信息、调整要求和勾选项。其余行程只提供时间限制，照片、笔记、账本和同行人姓名不会发送。");
        LinearLayout model=card();
        LinearLayout h=heading(model,"DeepSeek · "+s("model"),"spark");
        k.add(h,k.pill("设置",false,"aiSetup"));
        AiAccess access=((MainActivity)k.ctx).aiAccess();
        ready=access.available();
        note(model,access.shared()?"由账号服务器转发，管理员付费。":"使用本机个人密钥，个人付费。");
        click(link(model,"查看发送数据","","list"),v->rawDialog());
        k.add(model,k.divider());
        note(model,"另附规划和格式要求。请检查内容里是否有证件号、订单号等隐私信息。");
        if(!ready)warn(model,access.shared()?"管理员暂未配置共享密钥。":"请先添加自己的 API Key。密钥保存在这台设备上。");
        k.add(root,new AiModes(k,true),14);
        primary(ready?(revision?"生成修改建议":"生成旅行方案"):"设置 DeepSeek",ready?"aiSend":"aiSetup");
        k.add(root,k.btn("返回修改","aiBack",false),9);
    }
    private void busy(){
        LinearLayout box=card();box.setGravity(Gravity.CENTER_HORIZONTAL);k.pad(box,20,30);
        FrameLayout circle=new FrameLayout(k.ctx);k.bg(circle,SKY,50);
        circle.addView(new ProgressBar(k.ctx),new FrameLayout.LayoutParams(k.dp(80),k.dp(80),Gravity.CENTER));
        circle.addView(k.icon("spark",26,BLUE),new FrameLayout.LayoutParams(k.dp(26),k.dp(26),Gravity.CENTER));
        box.addView(circle,k.dp(90),k.dp(90));
        String text=data.optBoolean("revision")?"正在调整所选行程":"正在规划 "+data.optInt("count")+" 套方案";
        k.add(box,centered(text,21,INK,true),22);
        k.add(box,centered("DeepSeek · "+s("model"),14,MUTED,false),8);
        boolean search=data.optBoolean("webSearchEnabled"),thinking=data.optBoolean("thinkingEnabled");
        if(search||thinking)k.add(box,centered(search?(thinking?"联网搜索 · 深度思考":"联网搜索"):"深度思考",13,BLUE,true),6);
        Chronometer timer=new Chronometer(k.ctx);timer.setGravity(Gravity.CENTER);
        timer.setTextSize(22);timer.setTextColor(BLUE);timer.setBase(SystemClock.elapsedRealtime()-data.optLong("elapsed"));
        timer.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener(){
            public void onViewAttachedToWindow(View v){timer.start();}
            public void onViewDetachedFromWindow(View v){timer.stop();}
        });
        k.add(box,timer,20);
        k.add(box,centered("请保持当前页面打开。\n中途停止仍可能产生已用额度。",13,MUTED,false),16);
        k.add(box,k.btn("停止等待","aiCancel",false),22);
    }
    private void stat(LinearLayout row,String label,String value,boolean warning){
        LinearLayout col=k.col();k.flex(row,col);
        k.add(col,k.text(label,12,MUTED,false));k.add(col,k.text(value,16,warning?RED:INK,true),4);
    }
    private void planCard(JSONObject plan,int index,int chosen){
        boolean active=index==chosen;
        LinearLayout box=card(),header=k.row();
        GradientDrawable bg=k.shape(active?0xfff5f9ff:WHITE,20);
        if(active)bg.setStroke(k.dp(2),BLUE);
        box.setBackground(bg);box.setSelected(active);
        k.add(box,header);
        TextView letter=centered(String.valueOf((char)('A'+index)),15,active?WHITE:LINK,true);
        k.bg(letter,active?BLUE:SKY,10);header.addView(letter,k.dp(30),k.dp(30));k.gap(header,10);
        k.flex(header,k.text(plan.optString("title"),16,INK,true));
        if(active)k.add(header,k.icon("check",20,BLUE));
        note(box,plan.optString("summary"));
        LinearLayout numbers=k.row();k.add(box,numbers,14);
        stat(numbers,"全员预计",plan.optString("price"),false);
        stat(numbers,"交通用时",plan.optString("traffic"),false);
        String room=plan.optString("room");
        stat(numbers,room.isEmpty()?"行程安排":"到站余量",room.isEmpty()?plan.optString("count"):room,room.startsWith("-"));
        k.add(box,k.text(plan.optString("tags"),12,plan.optBoolean("warning")?RED:GREEN,true),11);
        if(!active)k.tap(box,"ps:plan:"+index);
    }
    private void days(){
        JSONArray days=data.optJSONArray("days");
        for(int i=0;i<days.length();i++){
            JSONObject day=days.optJSONObject(i);JSONArray rows=day.optJSONArray("rows");
            LinearLayout box=card(),header=k.row(),body=k.col();
            k.add(box,header);k.add(box,body);header.setMinimumHeight(k.dp(39));
            k.flex(header,k.text(day.optString("title"),15,INK,true));
            k.add(header,k.text(day.optString("span"),13,MUTED,false));k.gap(header,5);
            ImageView caret=k.icon("chevronDown",18,MUTED);k.add(header,caret);
            if(i==0){dayRows(body,rows);caret.setRotation(180);}else body.setVisibility(View.GONE);
            click(header,v->{
                boolean open=body.getVisibility()!=View.VISIBLE;
                if(open&&body.getChildCount()==0)dayRows(body,rows);
                body.setVisibility(open?View.VISIBLE:View.GONE);caret.setRotation(open?180:0);
            });
        }
    }
    private void dayRows(LinearLayout body,JSONArray rows){
        if(rows.length()==0)note(body,"当天无活动");
        for(int j=0;j<rows.length();j++){
            JSONObject row=rows.optJSONObject(j);
            k.add(body,k.divider(),10);
            LinearLayout line=k.row(),time=k.col(),info=k.col();
            line.setGravity(Gravity.TOP);k.add(body,line,11);k.add(line,time);k.gap(line,11);k.flex(line,info);
            k.add(time,k.text(row.optString("start"),14,BLUE,true));k.add(time,k.text(row.optString("end"),12,MUTED,false),4);
            LinearLayout title=k.row();k.add(info,title);
            if(row.optBoolean("locked")){k.add(title,k.icon("lock",14,ORANGE));k.gap(title,3);}
            k.flex(title,k.text(row.optString("title"),14,INK,true));
            k.gap(title,4);k.add(title,k.text(row.optString("cost"),13,INK,true));
            note(info,row.optString("detail"));
            if(row.optInt("conflict")>0)warn(info,"晚于锁定时间 "+row.optInt("conflict")+" 分钟");
        }
    }
    private void notices(){
        JSONArray verify=data.optJSONArray("verify");
        if(verify.length()>0){
            LinearLayout box=card();heading(box,"出行前核对","list");
            for(int i=0;i<verify.length();i++)note(box,"·  "+verify.optString(i));
        }
        JSONObject search=data.optJSONObject("search");
        if(search!=null){
            TextView refs=k.text("",14,INK,false);
            refs.setLineSpacing(k.dp(3),1.1f);
            SearchLinks.show(refs,DeepSeekSearch.note(search));
            k.add(card(),refs);
        }
        note(root,s("tokens"));
    }
    private void results(){
        JSONArray plans=data.optJSONArray("plans");int chosen=data.optInt("chosen");
        title(s("name"),null,null);note(root,s("subtitle"));
        for(int i=0;i<plans.length();i++)planCard(plans.optJSONObject(i),i,chosen);
        if(plans.length()>1)note(root,"点选方案查看每日安排。到站余量已扣除预留时间。");
        k.add(root,k.text(plans.optJSONObject(chosen).optString("title"),18,INK,true),20);
        note(root,s("target"));JSONArray issues=data.optJSONArray("issues");
        for(int i=0;i<issues.length();i++)warn(root,issues.optString(i));
        days();notices();
        if(data.optBoolean("demo")){primary("回到规划","aiBack");return;}
        if(issues.length()>0)warn(root,"这套安排有时间冲突，请在保存后手动调整。");
        primary(plans.length()==1?"保存这趟旅行":"只保存方案 "+(char)('A'+chosen),"aiSave:one");
        if(plans.length()>1)k.add(root,k.btn("保留全部 "+plans.length()+" 套方案","aiSave:all",false),9);
        k.add(root,k.btn("修改条件","aiAgain",false),9);
    }
    private void changes(){
        LinearLayout box=card();heading(box,s("name"),"compare");note(box,s("reason"));
        pair(box,"全程预计",s("price"));pair(box,"预计变化",s("delta"));pair(box,"当天结束",s("finish"));
        if(!s("room").isEmpty())pair(box,"返程余量",s("room"));
        boolean bad=data.optBoolean("bad");
        if(bad)warn(box,"建议会增加时间冲突或挤占返程预留，请调整要求后重试。");
        JSONArray changes=data.optJSONArray("changes");
        if(changes.length()>0){
            box=card();heading(box,"变动明细","edit");
            for(int i=0;i<changes.length();i++){
                JSONObject diff=changes.optJSONObject(i);if(i>0)k.add(box,k.divider(),12);
                k.add(box,k.text(diff.optString("kind"),13,BLUE,true),12);
                if(!diff.optString("before").isEmpty())note(box,"原  "+diff.optString("before"));
                if(!diff.optString("after").isEmpty())k.add(box,k.text("新  "+diff.optString("after"),14,INK,true),7);
            }
        }else note(root,"本次建议没有改动行程。");
        days();notices();
        primary("确认应用到当天",bad||changes.length()==0?null:"aiApply");
        links("调整要求","aiAgain","保留原安排","aiLeave");
    }
}
