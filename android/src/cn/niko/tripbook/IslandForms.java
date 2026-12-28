package cn.niko.tripbook;

import android.app.AlertDialog;
import android.app.TimePickerDialog;
import android.graphics.Rect;
import android.text.Editable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.ViewParent;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.Locale;
import static cn.niko.tripbook.Kit.*;

/** Android editors for the two Shantou plans. The trip engine owns the draft,
 * time-conflict preview, return constraints, transport pricing and history. */
final class IslandForms {
    private static final int PEACH=0xffffefe6;
    private final Kit k;
    private final JSONObject d;
    private final FormBox box;
    private EditText name, memo, minutes;
    private TextView current, summary, explanation, up, down, clock;
    private LinearLayout preview;
    private String mode;
    private int insertion;
    private final Runnable previewRequest=()->sendSchedule("preview");

    private static final class FormBox extends LinearLayout {
        final IslandForms owner;
        FormBox(IslandForms f){super(f.k.ctx);owner=f;setOrientation(LinearLayout.VERTICAL);}
    }
    private IslandForms(Kit kit, JSONObject data){
        k=kit;d=data;box=new FormBox(this);
    }
    static View build(Kit k,JSONObject data){
        IslandForms f=new IslandForms(k,data);
        switch(f.s("kind")){
            case "schedule": f.schedule();break;
            case "ticket": f.ticket();break;
            case "transit": f.transport();break;
        }
        return f.box;
    }
    /** Do not replace the composing editor when an asynchronous preview arrives. */
    static boolean update(View content,JSONObject data){
        if(!(content instanceof FormBox)||!"schedule".equals(data.optString("kind")))return false;
        IslandForms f=((FormBox)content).owner;
        if(f.summary==null||f.d.optLong("session")!=data.optLong("session"))return false;
        f.applyPreview(data);
        return true;
    }
    private String s(String key){return d.optString(key);}
    private int dp(int value){return k.dp(value);}
    private JSONObject json(Object... pairs){
        JSONObject out=new JSONObject();
        try{
            out.put("session",d.optLong("session"));
            for(int i=0;i<pairs.length;i+=2)out.put((String)pairs[i],pairs[i+1]);
        }catch(JSONException e){throw new IllegalArgumentException(e);}
        return out;
    }
    private void click(View v,View.OnClickListener fn){k.touch(v);v.setOnClickListener(fn);}
    private void notice(String message){Toast.makeText(k.ctx,message,Toast.LENGTH_SHORT).show();}
    private TextView caption(String label,int gap){
        TextView t=k.text(label,14,INK,true);k.add(box,t,gap);return t;
    }
    private TextView muted(String msg){return k.text(msg,13,MUTED,false);}
    private TextView center(String label,int sp,int color,boolean bold){
        TextView t=k.text(label,sp,color,bold);t.setGravity(Gravity.CENTER);return t;
    }
    private TextView choice(String title){
        TextView t=k.text(title,15,INK,true);k.bg(t,BG,13);k.pad(t,13,10);
        t.setGravity(Gravity.CENTER_VERTICAL);t.setMinHeight(dp(46));
        android.graphics.drawable.Drawable icon=k.icon("chevronDown",17,BLUE).getDrawable();
        if(icon!=null){icon.setBounds(0,0,dp(17),dp(17));t.setCompoundDrawables(null,null,icon,null);t.setCompoundDrawablePadding(dp(5));}
        return t;
    }
    private EditText input(String label,String value,int limit,int type){
        EditText e=new EditText(k.ctx);e.setTextSize(16);e.setTextColor(INK);e.setHintTextColor(MUTED);
        e.setSingleLine(true);e.setInputType(type);
        e.setImeOptions(EditorInfo.IME_ACTION_DONE|EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        e.setContentDescription(label);e.setHint(label);
        e.setText(value);e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(limit)});
        e.setMinHeight(dp(46));k.bg(e,BG,13);k.pad(e,12,10);
        return e;
    }
    private void askTime(String value,TextView target,Runnable done){
        String[] t=(value.matches("[0-9]{2}:[0-9]{2}")?value:"09:00").split(":");
        new TimePickerDialog(k.ctx,(v,h,m)->{
            target.setText(String.format(Locale.US,"%02d:%02d",h,m));done.run();
        },Integer.parseInt(t[0]),Integer.parseInt(t[1]),true).show();
    }
    private void refreshSoon(){
        box.removeCallbacks(previewRequest);
        box.postDelayed(previewRequest,190);
    }
    private void watch(EditText e){
        e.addTextChangedListener(new TextWatcher(){
            @Override public void onTextChanged(CharSequence s,int start,int count,int after){}
            @Override public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            @Override public void afterTextChanged(Editable e){refreshSoon();}
        });
    }
    private void sendSchedule(String command){
        box.removeCallbacks(previewRequest);
        if(!box.isAttachedToWindow())return;
        String title=name.getText().toString(), duration=minutes.getText().toString();
        if("save".equals(command)){
            if(title.trim().isEmpty()){name.setError("请填写行程名称");name.requestFocus();return;}
            int min=d.optInt("min");
            if(!duration.matches("[0-9]{1,3}")||Integer.parseInt(duration)<min||Integer.parseInt(duration)>600){
                minutes.setError("请填 "+min+" 至 600 分钟");minutes.requestFocus();return;
            }
            if(!mode.equals("auto")&&clock.length()!=5){notice("请选择开始时间");return;}
        }
        k.send("if:schedule:"+command,json("name",title,"memo",memo.getText().toString(),
            "minutes",duration,"mode",mode,"at",insertion,"clock",clock.getText().toString()));
    }
    private void applyPreview(JSONObject v){
        current.setText(v.optString("current"));
        String level=v.optString("level"),more=v.optString("explain");
        boolean warn="danger".equals(level)||"warn".equals(level);
        k.bg(preview,warn?PEACH:SKY,14);summary.setTextColor(warn?RED:BLUE);
        summary.setText(v.optString("impact"));explanation.setText(more);
        explanation.setVisibility(more.isEmpty()?View.GONE:View.VISIBLE);
        explanation.setTextColor(warn?RED:INK);
        if(up!=null){
            up.setEnabled(v.optBoolean("canUp"));up.setAlpha(up.isEnabled()?1f:.42f);
            down.setEnabled(v.optBoolean("canDown"));down.setAlpha(down.isEnabled()?1f:.42f);
        }
    }
    private void adjust(int offset){
        String raw=minutes.getText().toString();
        int base=raw.matches("[0-9]{1,3}")?Integer.parseInt(raw):0;
        int next=Math.max(d.optInt("min"),Math.min(600,base+offset));
        minutes.setText(String.valueOf(next));minutes.setSelection(minutes.length());
    }
    private void insertion(){
        JSONArray items=d.optJSONArray("places");if(items==null||items.length()==0)return;
        String[] labels=new String[items.length()];
        for(int i=0;i<items.length();i++)labels[i]=items.optString(i);
        insertion=Math.min(labels.length-1,Math.max(0,d.optInt("at")));
        caption("插入位置",14);
        TextView pick=choice(labels[insertion]);k.add(box,pick,6);
        click(pick,v->new AlertDialog.Builder(k.ctx).setTitle("插入到哪里？")
            .setSingleChoiceItems(labels,insertion,(dlg,i)->{
                insertion=i;pick.setText(labels[i]);dlg.dismiss();sendSchedule("preview");
            }).setNegativeButton("取消",null).show());
    }
    private void timing(){
        caption("开始时间",15);
        mode=s("mode");
        String[] keys={"auto","earliest","lock"},labels={"跟随上段","最早开始","锁定时间"};
        LinearLayout choices=k.row();k.bg(choices,BG,14);k.pad(choices,4);k.add(box,choices,7);
        TextView[] fields=new TextView[keys.length];
        for(int i=0;i<keys.length;i++){
            fields[i]=center(labels[i],13,INK,true);fields[i].setMinHeight(dp(40));k.flex(choices,fields[i]);
        }
        LinearLayout row=k.row();k.bg(row,SKY,13);k.pad(row,12,10);row.setMinimumHeight(dp(46));k.add(box,row,7);
        TextView rule=k.text("",14,INK,false);
        clock=k.text(s("clock").isEmpty()?s("suggestion"):s("clock"),16,BLUE,true);
        k.add(row,k.icon("clock",18,BLUE));k.gap(row,7);k.flex(row,rule);k.add(row,clock);k.gap(row,6);k.add(row,k.icon("next",16,BLUE));
        Runnable choose=()->askTime(clock.getText().toString(),clock,()->sendSchedule("preview"));
        click(row,v->choose.run());
        Runnable paint=()->{
            for(int i=0;i<keys.length;i++){
                boolean on=mode.equals(keys[i]);TextView f=fields[i];
                f.setSelected(on);f.setTextColor(on?WHITE:MUTED);k.bg(f,on?BLUE:BG,11);
            }
            row.setVisibility(mode.equals("auto")?View.GONE:View.VISIBLE);
            rule.setText(mode.equals("lock")?"锁定开始时间":"不得早于");
        };
        for(int i=0;i<keys.length;i++){
            final String key=keys[i];
            click(fields[i],v->{
                if(mode.equals("auto")&&!key.equals("auto")){
                    askTime(clock.getText().toString(),clock,()->{
                        mode=key;paint.run();sendSchedule("preview");
                    });
                }else{
                    mode=key;paint.run();sendSchedule("preview");
                }
            });
        }
        paint.run();
        caption("预计用时（分钟）",14);
        LinearLayout duration=k.row();k.add(box,duration,6);
        TextView dec=k.btn("−15",null,false),inc=k.btn("＋15",null,false);
        minutes=input("分钟",s("minutes"),3,InputType.TYPE_CLASS_NUMBER);
        minutes.setSelectAllOnFocus(true);minutes.setGravity(Gravity.CENTER);
        click(dec,v->adjust(-15));click(inc,v->adjust(15));
        k.add(duration,dec);k.gap(duration,9);k.flex(duration,minutes);k.gap(duration,9);k.add(duration,inc);
    }
    private void schedule(){
        current=muted(s("current"));k.add(box,current);
        caption("行程名称",12);name=input("例如，青澳湾散步",s("name"),44,InputType.TYPE_CLASS_TEXT);k.add(box,name,6);
        insertion();timing();
        preview=k.col();k.pad(preview,12);k.add(box,preview,11);
        summary=k.text("",14,BLUE,true);explanation=k.text("",13,INK,false);
        k.add(preview,summary);k.add(preview,explanation,4);
        caption("备注（选填）",13);
        memo=input("例如，约车地点或集合方式",s("memo"),100,InputType.TYPE_CLASS_TEXT);
        memo.setSingleLine(false);memo.setMinLines(1);memo.setMaxLines(4);k.add(box,memo,6);
        LinearLayout actions=k.row();actions.setTag(NativePanels.PIN);k.add(box,actions,15);
        if(d.optBoolean("reset")){
            TextView reset=k.btn("恢复默认",null,false);
            click(reset,v->new AlertDialog.Builder(k.ctx).setTitle("恢复这段行程的默认值？")
                .setMessage("将恢复原始名称、用时与时间规则，并清除个人备注。")
                .setNegativeButton("取消",null).setPositiveButton("恢复",(dlg,index)->sendSchedule("reset")).show());
            k.add(actions,reset);k.gap(actions,9);
        }
        TextView save=k.btn("保存并重排",null,true);click(save,v->sendSchedule("save"));k.flex(actions,save);
        if(d.optBoolean("remove")){
            LinearLayout row=k.row();k.add(box,row,10);
            up=k.btn("上移",null,false);down=k.btn("下移",null,false);
            click(up,v->sendSchedule("up"));click(down,v->sendSchedule("down"));
            TextView trash=k.btn("删除",null,false);k.bg(trash,PEACH,14);trash.setTextColor(RED);
            click(trash,v->new AlertDialog.Builder(k.ctx).setTitle("删除这段行程？")
                .setMessage("「"+s("name")+"」将从行程移除，后续时间会重新计算。")
                .setNegativeButton("取消",null).setPositiveButton("删除",(dlg,i)->sendSchedule("delete")).show());
            k.flex(row,up);k.gap(row,8);k.flex(row,down);k.gap(row,8);k.flex(row,trash);
        }
        watch(name);watch(minutes);applyPreview(d);
    }
    private TextView timeLine(LinearLayout group,String title,String clock){
        LinearLayout line=k.row();line.setMinimumHeight(dp(51));k.add(group,line);
        k.flex(line,k.text(title,15,INK,false));TextView value=k.text(clock,17,BLUE,true);
        k.add(line,value);k.gap(line,6);k.add(line,k.icon("next",17,BLUE));
        click(line,v->askTime(value.getText().toString(),value,()->{}));
        return value;
    }
    private LinearLayout ticketGroup(String title){
        LinearLayout head=k.row();k.add(head,k.icon("train",19,BLUE));k.gap(head,8);
        k.flex(head,k.text(title,15,INK,true));k.add(box,head,15);
        LinearLayout panel=k.col();k.bg(panel,BG,15);k.pad(panel,13,3);k.add(box,panel,8);
        return panel;
    }
    private void ticket(){
        k.add(box,muted("按实际票面填写。游玩时间调整后，车票时间保持锁定。"));
        LinearLayout going=ticketGroup("1 月 1 日  ·  去程");
        TextView out=timeLine(going,"深圳北发车",s("out"));k.add(going,k.divider());
        TextView end=timeLine(going,"汕头站到达",s("end"));
        LinearLayout back=ticketGroup("1 月 2 日  ·  返程");
        TextView ret=timeLine(back,"汕头站发车",s("back"));
        k.add(box,muted("可选返程时段 16:00–23:59，调整后将重新倒推离岛时间。"),10);
        TextView error=k.text("",14,RED,false);error.setVisibility(View.GONE);k.add(box,error,10);
        TextView submit=k.btn("保存票面时间",null,true);submit.setTag(NativePanels.PIN);k.add(box,submit,18);
        click(submit,v->{
            String a=out.getText().toString(),b=end.getText().toString(),c=ret.getText().toString();
            String issue=b.compareTo(a)<=0?"到达时间须晚于去程发车时间":c.compareTo("16:00")<0?"返程时间须在 16:00 至 23:59 之间":"";
            if(!issue.isEmpty()){error.setText(issue);error.setVisibility(View.VISIBLE);return;}
            k.send("if:ticket:save",json("out",a,"end",b,"back",c));
        });
    }

    private void transport(){
        JSONArray tabs=d.optJSONArray("tabs"),rows=d.optJSONArray("rows");
        LinearLayout rail=k.row();k.bg(rail,BG,15);k.pad(rail,4);k.add(box,rail);
        for(int i=0;i<tabs.length();i++){
            boolean selected=d.optInt("part")==i;
            TextView tab=center(tabs.optString(i),14,selected?WHITE:MUTED,true);tab.setMinHeight(dp(41));
            k.bg(tab,selected?BLUE:BG,12);tab.setSelected(selected);k.tap(tab,"if:transit:part:"+i);k.flex(rail,tab);
        }
        LinearLayout impact=k.col();k.bg(impact,SKY,15);k.pad(impact,13);
        LinearLayout head=k.row();k.flex(head,k.text("两人全程预计",14,INK,true));
        k.add(head,k.text(s("total"),21,BLUE,true));k.add(impact,head);
        k.add(impact,k.text(s("impact"),13,INK,true),5);k.add(impact,muted(s("change")),5);k.add(box,impact,12);
        if(!s("warning").isEmpty())warning(box,s("warning"));
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.optJSONObject(i);
            switch(row.optString("type")){
                case "route":{
                    LinearLayout group=k.row();JSONArray opts=row.optJSONArray("options");
                    for(int j=0;j<opts.length();j++){
                        if(j>0)k.gap(group,8);JSONObject opt=opts.optJSONObject(j);
                        TextView b=k.btn(opt.optString("label"),"if:transit:route:"+j,opt.optBoolean("selected"));
                        k.pad(b,4,8);b.setTextSize(13);b.setSelected(opt.optBoolean("selected"));k.flex(group,b);
                    }
                    k.add(box,group,12);break;
                }
                case "leg": leg(row);break;
                case "via":{
                    LinearLayout info=k.row();k.add(info,k.icon("pin",16,MUTED));k.gap(info,6);
                    k.flex(info,muted(row.optString("label")));k.add(box,info,12);break;
                }
                case "direct":
                    caption(row.optString("name"),19);k.add(box,muted(row.optString("detail")),7);
                    k.add(box,k.btn("查看直达报价与返程卡","if:transit:direct",false),9);
                    break;
                case "reset":k.add(box,k.btn(row.optString("label"),"if:transit:bus",false),10);break;
                default:k.add(box,muted(row.optString("label")),10);
            }
        }
        TextView save=k.btn("完成","if:transit:close",true);save.setTag(NativePanels.PIN);k.add(box,save,16);
    }
    private void warning(LinearLayout parent,String body){
        TextView msg=k.text(body,13,RED,false);k.bg(msg,PEACH,12);k.pad(msg,11,9);k.add(parent,msg,9);
    }
    private void reveal(View target){
        target.post(()->{
            ViewParent p=target.getParent();
            while(p!=null&&!(p instanceof ScrollView))p=p.getParent();
            if(p instanceof ScrollView){
                ScrollView scroll=(ScrollView)p;
                Rect r=new Rect();target.getDrawingRect(r);
                scroll.offsetDescendantRectToMyCoords(target,r);
                if(r.bottom>scroll.getHeight()||r.top<scroll.getScrollY())scroll.scrollTo(0,Math.max(0,r.top-dp(8)));
            }
        });
    }
    private void leg(JSONObject row){
        String key=row.optString("key");
        LinearLayout panel=k.col();k.bg(panel,BG,16);k.pad(panel,11,12);
        LinearLayout head=k.row();k.flex(head,k.text(row.optString("name"),15,INK,true));k.gap(head,6);
        k.add(head,k.text(row.optString("period"),13,BLUE,true));k.add(panel,head);
        LinearLayout modes=k.row();JSONArray opts=row.optJSONArray("options");
        for(int i=0;i<opts.length();i++){
            JSONObject opt=opts.optJSONObject(i);
            boolean selected=opt.optBoolean("selected"),off=opt.optBoolean("disabled");
            LinearLayout modeBox=k.col();k.bg(modeBox,selected?BLUE:WHITE,12);k.pad(modeBox,2,10);
            k.add(modeBox,center(opt.optString("name"),14,selected?WHITE:INK,true));
            k.add(modeBox,center(opt.optString("detail").replace(" · "," / "),12,selected?WHITE:MUTED,false),4);
            if(off){modeBox.setAlpha(.64f);modeBox.setEnabled(false);}
            else k.tap(modeBox,"if:transit:mode:"+key+":"+opt.optString("value"));
            modeBox.setSelected(selected);if(i>0)k.gap(modes,6);k.flex(modes,modeBox);
        }
        k.add(panel,modes,10);k.add(panel,k.text(row.optString("detail"),13,INK,false),9);
        if(!row.optString("alert").isEmpty())warning(panel,row.optString("alert"));
        LinearLayout edit=k.row();edit.setMinimumHeight(dp(42));k.add(edit,k.icon("edit",16,BLUE));k.gap(edit,7);
        k.flex(edit,k.text("改用时与报价",14,BLUE,true));k.add(edit,k.icon("next",16,BLUE));
        click(edit,v->quote(row));k.add(panel,edit,5);k.add(box,panel,14);
        if(key.equals(s("focus")))reveal(panel);
    }
    private void quote(JSONObject row){
        String key=row.optString("key");
        LinearLayout body=k.col();k.pad(body,20,8);
        JSONArray opts=row.optJSONArray("options");String mode="",method="";
        for(int i=0;i<opts.length();i++){
            JSONObject o=opts.optJSONObject(i);
            if(o.optBoolean("selected")){mode=o.optString("value");method=o.optString("name");}
        }
        k.add(body,muted(method+"用时，含预留（分钟）"),6);
        EditText time=input("1–600",row.optString("minutes"),3,InputType.TYPE_CLASS_NUMBER);
        time.setSelectAllOnFocus(true);k.add(body,time,6);
        k.add(body,muted("bike".equals(mode)?"两辆日租，同日只计一次（元）":"两人合计（元）"),14);
        EditText price=input("全员报价",row.optString("price"),10,InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_FLAG_DECIMAL);
        price.setSelectAllOnFocus(true);k.add(body,price,6);
        LinearLayout buttons=k.row();
        TextView reset=k.btn("恢复参考值",null,false),save=k.btn("保存",null,true);
        k.add(buttons,reset);k.gap(buttons,9);k.flex(buttons,save);
        android.app.Dialog dlg=NativePanels.local(k,row.optString("name"),body,buttons);
        click(reset,v->{dlg.dismiss();k.act("if:transit:default:"+key);});
        click(save,view->{
            String t=time.getText().toString(),p=price.getText().toString();
            if(!t.matches("[0-9]{1,3}")||Integer.parseInt(t)<1||Integer.parseInt(t)>600){
                time.setError("请填 1 至 600 分钟");time.requestFocus();return;
            }
            if(!p.matches("[0-9]{1,7}(\\.[0-9]{1,2})?")||Double.parseDouble(p)>9999999){
                price.setError("金额最多两位小数，上限 9999999 元");price.requestFocus();return;
            }
            dlg.dismiss();k.send("if:transit:quote:"+key,json("minutes",t,"price",p));
        });
    }
}
