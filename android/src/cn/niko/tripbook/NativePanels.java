package cn.niko.tripbook;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.text.InputFilter;
import android.text.InputType;
import android.view.*;
import android.widget.*;
import java.util.*;
import org.json.*;

import static cn.niko.tripbook.Kit.*;

/** Native Android sheets for both the trip library and the two island guides. */
final class NativePanels {
    private final Kit k;
    private Dialog dialog;
    private TextView heading;
    private ScrollView scroll;
    private LinearLayout footer;
    static final String PIN="native:primary";
    private View content;
    private String key="",presented="",kind="";
    private final Map<String,EditText> inputs=new HashMap<>();
    private final JSONObject fields=new JSONObject();
    private String previousPhoto,nextPhoto;
    NativePanels(Kit kit){k=kit;}
    private int dp(int units){return k.dp(units);}
    private void put(String ref,Object value){
        try{fields.put(ref,value);}catch(JSONException ignored){}
    }
    private void send(String op,String ref){
        for(Map.Entry<String,EditText> entry:inputs.entrySet())put(entry.getKey(),entry.getValue().getText().toString());
        JSONObject payload=new JSONObject();
        try{payload.put("values",fields);}catch(JSONException ignored){}
        k.send("nx:"+op+":"+ref,payload);
    }
    private void resetFields(){
        inputs.clear();
        for(Iterator<String> i=fields.keys();i.hasNext();){i.next();i.remove();}
    }
    void close(){
        if(dialog!=null){dialog.setOnCancelListener(null);dialog.dismiss();}
        dialog=null;scroll=null;heading=null;content=null;key="";presented="";kind="";resetFields();
    }
    // Locally managed sheets use exactly the same chrome and keyboard handling
    // as sheets backed by the itinerary engine.
    static Dialog local(Kit k,String title,LinearLayout body,View actions){
        NativePanels p=new NativePanels(k);
        p.create();p.dialog.setOnCancelListener(null);p.heading.setText(title);
        k.pad(body,0);
        if(body.getParent()!=null)((ViewGroup)body.getParent()).removeView(body);
        p.scroll.addView(body,MATCH,WRAP);
        if(actions!=null)k.add(p.footer,actions);
        else p.footer.setVisibility(View.GONE);
        k.guardLocalEditor(body);
        p.dialog.show();p.size();return p.dialog;
    }
    private void create(){
        Dialog active=new Dialog(k.ctx,android.R.style.Theme_Material_Light_Dialog_NoActionBar);
        dialog=active;active.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout frame=k.col();k.bg(frame,WHITE,23);frame.setClipToOutline(true);
        FrameLayout top=new FrameLayout(k.ctx);
        View handle=new View(k.ctx);k.bg(handle,0xffd4dfea,5);
        top.addView(handle,new FrameLayout.LayoutParams(dp(38),dp(4),Gravity.CENTER));
        frame.addView(top,MATCH,dp(16));
        View.OnTouchListener pull=new View.OnTouchListener(){
            float y;
            @Override public boolean onTouch(View v,MotionEvent e){
                switch(e.getActionMasked()){
                    case MotionEvent.ACTION_DOWN:
                        frame.animate().cancel();y=e.getRawY();return true;
                    case MotionEvent.ACTION_MOVE:
                        frame.setTranslationY(Math.max(0,e.getRawY()-y));return true;
                    case MotionEvent.ACTION_UP:
                        if(frame.getTranslationY()>dp(78)){active.cancel();return true;}
                        break;
                }
                frame.animate().translationY(0).setDuration(140).start();return true;
            }
        };
        top.setOnTouchListener(pull);
        LinearLayout header=k.row();header.setPadding(dp(17),0,dp(9),dp(5));
        heading=k.one("",19,INK,true);heading.setOnTouchListener(pull);k.flex(header,heading);
        FrameLayout close=k.tool("close","关闭",null);k.touch(close);close.setOnClickListener(v->active.cancel());
        k.add(header,close);k.add(frame,header);k.add(frame,k.divider());
        footer=k.col();k.pad(footer,16,12);
        scroll=new ScrollView(k.ctx){
            @Override protected void onMeasure(int w,int h){
                int max=Math.round(k.ctx.getResources().getDisplayMetrics().heightPixels*.88f)-dp(72)-(footer.getVisibility()==View.VISIBLE?dp(70):0);
                int height=MeasureSpec.getMode(h)==MeasureSpec.UNSPECIFIED?max:Math.min(max,MeasureSpec.getSize(h));
                super.onMeasure(w,MeasureSpec.makeMeasureSpec(Math.max(0,height),MeasureSpec.AT_MOST));
            }
        };
        scroll.setVerticalScrollBarEnabled(false);scroll.setClipToPadding(false);
        scroll.setOverScrollMode(View.OVER_SCROLL_IF_CONTENT_SCROLLS);
        scroll.setPadding(dp(16),dp(13),dp(16),dp(19));scroll.setFillViewport(false);
        frame.addView(scroll,new LinearLayout.LayoutParams(MATCH,WRAP,1));
        k.add(frame,footer);
        active.setContentView(frame);active.setCanceledOnTouchOutside(true);
        active.setOnCancelListener(d->{if(active==dialog){presented="";k.act("nx:close");}});
        Window w=active.getWindow();w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        w.setGravity(Gravity.BOTTOM);w.setDimAmount(.42f);
        w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        w.setWindowAnimations(android.R.style.Animation_Dialog);
    }
    private void size(){
        Window w=dialog.getWindow();
        w.setLayout(Math.min(dp(550),k.ctx.getResources().getDisplayMetrics().widthPixels-dp(14)),WRAP);
        WindowManager.LayoutParams p=w.getAttributes();p.y=dp(7);w.setAttributes(p);
    }
    void resize(){if(dialog!=null&&dialog.isShowing())size();}
    void render(JSONObject d){
        if(d==null){close();return;}
        String raw=d.toString();
        if(raw.equals(presented)&&dialog!=null&&dialog.isShowing())return;
        String uid=d.optString("uid"),nextKind=d.optString("kind");
        boolean same=uid.equals(key)&&dialog!=null&&dialog.isShowing();
        if(same&&"schedule".equals(nextKind)&&IslandForms.update(content,d)){
            presented=raw;return;
        }
        if(dialog==null||!dialog.isShowing()){close();create();}
        int y=same?scroll.getScrollY():0;
        key=uid;presented=raw;kind=nextKind;
        heading.setText(d.optString("title","旅行手记"));
        resetFields();previousPhoto=null;nextPhoto=null;
        boolean typed=d.optString("source").equals("trip")||d.optString("source").equals("island");
        if(typed){
            content=d.optString("source").equals("trip")?TravelForms.build(k,d):IslandForms.build(k,d);
            if(!d.optString("error").isEmpty())y=0;
        }else{
            LinearLayout form=k.col();
            populate(form,d.optJSONArray("children"),false);
            content=form;
        }
        footer.removeAllViews();
        View dock=content.findViewWithTag(PIN);
        if(dock!=null&&dock.getParent() instanceof android.view.ViewGroup){
            ((android.view.ViewGroup)dock.getParent()).removeView(dock);
            k.add(footer,dock);footer.setVisibility(View.VISIBLE);
            scroll.setPadding(dp(16),dp(13),dp(16),dp(8));
        }else{
            footer.setVisibility(View.GONE);scroll.setPadding(dp(16),dp(13),dp(16),dp(19));
        }
        scroll.removeAllViews();scroll.addView(content,MATCH,WRAP);
        if(!dialog.isShowing()){dialog.show();size();}
        final int offset=y;final View page=content;
        scroll.post(()->{if(content==page&&scroll!=null)scroll.scrollTo(0,offset);});
    }

    private void populate(LinearLayout host,JSONArray children,boolean row){
        if(children==null)return;
        for(int i=0;i<children.length();i++){
            JSONObject d=children.optJSONObject(i);if(d==null)continue;
            View v=widget(d,row);if(v==null)continue;
            if(row){if(host.getChildCount()!=0)k.gap(host,7);k.flex(host,v);}
            else k.add(host,v,host.getChildCount()==0?0:d.optString("style").equals("title")?16:11);
        }
    }
    private View widget(JSONObject d,boolean row){
        String type=d.optString("type"),label=d.optString("label"),style=d.optString("style");
        switch(type){
            case "aiQuickModes":return new AiModes(k,true);
            case "rule":return k.divider();
            case "row":{LinearLayout line=k.row();populate(line,d.optJSONArray("children"),true);return line;}
            case "group":{
                LinearLayout block=k.col();k.bg(block,BG,16);k.pad(block,13);
                populate(block,d.optJSONArray("children"),false);return block;
            }
            case "value":{
                LinearLayout pair=k.row();TextView name=k.text(label,14,MUTED,false);
                k.flex(pair,name);k.gap(pair,8);
                TextView value=k.text(d.optString("value"),15,INK,true);
                value.setMaxWidth(dp(182));value.setGravity(Gravity.END);
                k.add(pair,value);return pair;
            }
            case "button":return action(d,row);
            case "link":{
                TextView link=k.btn(label,null,false);
                link.setOnClickListener(v->{
                    Uri uri=Uri.parse(d.optString("url"));
                    if(!"https".equals(uri.getScheme())||uri.getHost()==null)return;
                    try{k.ctx.startActivity(new Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE));}
                    catch(RuntimeException e){toast("没有能打开链接的应用");}
                });return link;
            }
            case "copy":{
                TextView copy=k.btn(label,null,true);
                copy.setOnClickListener(v->{
                    ClipboardManager c=(ClipboardManager)k.ctx.getSystemService(Context.CLIPBOARD_SERVICE);
                    c.setPrimaryClip(ClipData.newPlainText("旅行手记",d.optString("value")));
                    if(Build.VERSION.SDK_INT<33)toast("已复制行程");
                });return copy;
            }
            case "photo":return photo(d);
            case "field":return field(d);
            default:{
                boolean muted=style.equals("muted"),title=style.equals("title"),warn=style.equals("warn"),note=style.equals("note");
                TextView text=k.text(label,title?17:muted?13:14,warn?RED:note?LINK:muted?MUTED:INK,title);
                text.setLineSpacing(dp(3),1.05f);
                if(warn||note){k.bg(text,warn?0xffffefe5:SKY,13);k.pad(text,12,10);}
                if(row)text.setGravity(Gravity.CENTER);
                return text;
            }
        }
    }
    private View action(JSONObject d,boolean row){
        boolean active=d.optBoolean("active"),danger=d.optBoolean("danger"),primary=d.optBoolean("strong");
        String label=d.optString("label"),hint=d.optString("hint"),ref=d.optString("ref");
        String time=d.optString("liveTime");
        int color=danger?RED:active?BLUE:INK;
        if(label.startsWith("上一张"))previousPhoto=ref;
        if(label.startsWith("下一张"))nextPhoto=ref;
        View button;
        if(!row&&(d.optBoolean("line")||!hint.isEmpty())){
            LinearLayout wrap=k.row();k.pad(wrap,12,12);k.bg(wrap,danger?0xfffff1e9:active?SKY:BG,14);
            wrap.setMinimumHeight(dp(51));
            if(!time.isEmpty()){
                k.add(wrap,k.text(time,14,color,true));k.gap(wrap,12);
                if(label.startsWith(time))label=label.substring(time.length()).trim();
            }else if(!"next".equals(d.optString("icon"))){
                k.add(wrap,k.icon(d.optString("icon"),19,danger?RED:BLUE));k.gap(wrap,10);
            }
            LinearLayout middle=k.col();k.add(middle,k.text(label,15,color,true));
            if(!hint.isEmpty())k.add(middle,k.text(hint,13,MUTED,false),4);
            k.flex(wrap,middle);k.gap(wrap,8);
            if(d.optBoolean("toggle")){
                // Persist through the registered action before reflecting the new state.
                android.widget.Switch toggle=new android.widget.Switch(k.ctx);
                toggle.setChecked(active);toggle.setClickable(false);toggle.setFocusable(false);
                toggle.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
                toggle.setThumbTintList(android.content.res.ColorStateList.valueOf(active?BLUE:0xff75839b));
                toggle.setTrackTintList(android.content.res.ColorStateList.valueOf(active?0xffa5caff:0xffdce3eb));
                wrap.setContentDescription(label+(active?"，已开启。":"，已关闭。")+hint);
                k.add(wrap,toggle);
            }else k.add(wrap,k.icon(active||d.optBoolean("done")?"check":"next",17,active?BLUE:MUTED));
            button=wrap;
        }else{
            TextView btn=k.btn(label+(hint.isEmpty()?"":"\n"+hint),null,active||primary);
            if(row){k.pad(btn,4,9);btn.setTextSize(13);}
            btn.setMinHeight(dp(45));
            if(danger){btn.setTextColor(RED);k.bg(btn,0xffffece3,13);}
            button=btn;
        }
        if(!row&&primary&&(d.optBoolean("pin")||kind.equals("quickBill")||kind.equals("endDialog")||kind.equals("splitDialog")))button.setTag(PIN);
        k.touch(button);button.setSelected(active);
        button.setOnClickListener(v->send("tap",ref));
        if(d.optBoolean("disabled")){button.setEnabled(false);button.setAlpha(.43f);}
        return button;
    }
    private void toast(String message){Toast.makeText(k.ctx,message,Toast.LENGTH_SHORT).show();}
    private View photo(JSONObject d){
        boolean preview=!d.optString("action").isEmpty();
        ImageView pic=k.photo(d.optString("key"),preview?165:252);pic.setContentDescription(d.optString("alt"));
        if(preview){k.touch(pic);pic.setOnClickListener(v->send("tap",d.optString("action")));return pic;}
        pic.setScaleType(ImageView.ScaleType.FIT_CENTER);k.bg(pic,BG,14);
        GestureDetector gestures=new GestureDetector(k.ctx,new GestureDetector.SimpleOnGestureListener(){
            @Override public boolean onDown(android.view.MotionEvent e){return true;}
            @Override public boolean onDoubleTap(android.view.MotionEvent e){
                pic.setScaleType(pic.getScaleType()==ImageView.ScaleType.FIT_CENTER?ImageView.ScaleType.CENTER_CROP:ImageView.ScaleType.FIT_CENTER);
                return true;
            }
            @Override public boolean onFling(android.view.MotionEvent from,android.view.MotionEvent to,float vx,float vy){
                if(from==null||Math.abs(vx)<Math.abs(vy)||Math.abs(vx)<250)return false;
                String ref=vx<0?nextPhoto:previousPhoto;
                if(ref!=null)send("tap",ref);
                return true;
            }
        });
        pic.setOnTouchListener((v,e)->gestures.onTouchEvent(e));return pic;
    }
    private View field(JSONObject d){
        String name=d.optString("label"),ref=d.optString("ref"),type=d.optString("kind"),value=d.optString("value");
        boolean locked=d.optBoolean("readOnly");
        if(type.equals("checkbox")){
            CheckBox box=new CheckBox(k.ctx);box.setText(name);box.setTextSize(14);box.setTextColor(INK);
            box.setChecked(d.optBoolean("checked"));box.setEnabled(!locked);box.setMinHeight(dp(42));box.setButtonTintList(android.content.res.ColorStateList.valueOf(BLUE));
            box.setOnCheckedChangeListener((b,on)->put(ref,on));return box;
        }
        LinearLayout block=k.col();
        TextView label=k.text(name,14,INK,true);if(!name.isEmpty())k.add(block,label);
        if(type.equals("range")){
            int min=d.optInt("min",0),max=d.optInt("max",150),step=Math.max(1,d.optInt("step",5));
            SeekBar bar=new SeekBar(k.ctx);bar.setMax((max-min)/step);
            bar.setProgress((d.optInt("value")-min)/step);label.setText(name+"    "+value+" 分钟");
            bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
                public void onStartTrackingTouch(SeekBar b){}
                public void onProgressChanged(SeekBar b,int n,boolean user){
                    if(user){label.setText(name+"    "+(min+n*step)+" 分钟");put(ref,String.valueOf(min+n*step));}
                }
                public void onStopTrackingTouch(SeekBar b){send("input",ref);}
            });
            block.addView(bar,MATCH,dp(46));return block;
        }
        if(type.equals("select")){
            JSONArray opts=d.optJSONArray("options");if(opts==null)return block;
            String[] names=new String[opts.length()],values=new String[opts.length()];
            int index=0;
            for(int i=0;i<names.length;i++){
                names[i]=opts.optJSONObject(i).optString("title");values[i]=opts.optJSONObject(i).optString("value");
                if(value.equals(values[i]))index=i;
            }
            final int[] selected={index};
            TextView choose=picker(names.length==0?"选择":names[index]);choose.setEnabled(!locked);
            choose.setOnClickListener(v->new AlertDialog.Builder(k.ctx).setTitle(name).setSingleChoiceItems(names,selected[0],(dlg,i)->{
                dlg.dismiss();selected[0]=i;choose.setText(names[i]);put(ref,values[i]);
                if("quickBill".equals(kind))send("input",ref);
            }).setNegativeButton("取消",null).show());
            k.add(block,choose,6);return block;
        }
        if(type.equals("time")){
            LinearLayout line=k.row();TextView choose=picker(value.isEmpty()?"选择时间":value);
            choose.setEnabled(!locked);k.flex(line,choose);
            choose.setOnClickListener(v->{
                String str=choose.getText().toString();
                if(!str.matches("[0-9]{2}:[0-9]{2}"))str="09:00";
                TimePickerDialog picker=new TimePickerDialog(k.ctx,(clock,h,m)->{
                    String result=String.format(Locale.ROOT,"%02d:%02d",h,m);
                    put(ref,result);choose.setText(result);
                    if(kind.equals("endDialog"))send("input",ref);
                },Integer.parseInt(str.substring(0,2)),Integer.parseInt(str.substring(3)),true);
                picker.setButton(DialogInterface.BUTTON_POSITIVE,"确定",picker);
                picker.setButton(DialogInterface.BUTTON_NEGATIVE,"取消",picker);picker.show();
            });
            if(!d.optBoolean("required")){
                k.gap(line,8);TextView clear=k.btn("清空",null,false);k.touch(clear);
                clear.setOnClickListener(v->{put(ref,"");choose.setText("选择时间");});k.add(line,clear);
            }
            k.add(block,line,6);return block;
        }
        if(locked){
            TextView text=k.text(value,14,INK,false);text.setTextIsSelectable(true);
            k.bg(text,BG,14);k.pad(text,12);k.add(block,text,6);return block;
        }
        EditText input=new EditText(k.ctx);input.setTextColor(INK);input.setHintTextColor(MUTED);
        input.setTextSize(15);input.setHint(d.optString("hint"));input.setSingleLine(!"textarea".equals(type));
        if(type.equals("textarea")){input.setMinLines(3);input.setMaxLines(8);input.setGravity(Gravity.TOP|Gravity.START);}
        if(type.equals("number"))input.setInputType(InputType.TYPE_CLASS_NUMBER|(!d.optString("step").equals("1")?InputType.TYPE_NUMBER_FLAG_DECIMAL:0));
        if(d.optInt("limit")>0)input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(d.optInt("limit"))});
        input.setText(value);input.setSelection(input.length());input.setMinimumHeight(dp(47));
        k.bg(input,BG,13);k.pad(input,12,10);k.add(block,input,6);inputs.put(ref,input);
        return block;
    }
    private TextView picker(String title){
        TextView v=k.text(title,15,LINK,true);k.bg(v,SKY,14);v.setMinHeight(dp(47));v.setGravity(Gravity.CENTER_VERTICAL);k.pad(v,12,10);k.touch(v);
        android.graphics.drawable.Drawable arrow=k.icon("chevronDown",18,BLUE).getDrawable();
        if(arrow!=null)arrow.setBounds(0,0,dp(18),dp(18));v.setCompoundDrawables(null,null,arrow,null);
        return v;
    }
}
