package cn.niko.tripbook;

import android.app.DatePickerDialog;
import android.app.Dialog;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.text.InputFilter;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONException;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

import static android.view.ViewGroup.LayoutParams.MATCH_PARENT;
import static cn.niko.tripbook.Kit.*;

/** Full-height native create flow. Nothing is persisted until the traveler taps Create. */
final class NewTravel {
    private static final DateTimeFormatter DISPLAY=DateTimeFormatter.ofPattern("yyyy 年 M 月 d 日  E",Locale.CHINA);
    private static final DateTimeFormatter SHORT=DateTimeFormatter.ofPattern("M 月 d 日",Locale.CHINA);
    private final Kit k;
    private final Dialog dialog;
    private final LinearLayout page,content;
    private LocalDate start=LocalDate.now();
    private TextView when,summary;
    private EditText name,origin,destination,budget;
    private int days=2,people=2;
    private boolean sent;
    private android.widget.CheckBox cloud;

    static void show(Kit k){
        new NewTravel(k).open();
    }

    private NewTravel(Kit k){
        this.k=k;
        dialog=new Dialog(k.ctx,android.R.style.Theme_Material_Light_NoActionBar);
        page=k.col();content=k.col();
        page.setBackgroundColor(BG);
        page.setFocusableInTouchMode(true);
    }

    private void open(){
        Window window=dialog.getWindow();
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE|
            WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN);
        if(Build.VERSION.SDK_INT>=30){
            window.setDecorFitsSystemWindows(false);
            page.setOnApplyWindowInsetsListener((v,insets)->{
                android.graphics.Insets pad=insets.getInsets(WindowInsets.Type.systemBars()|
                        WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                v.setPadding(pad.left,pad.top,pad.right,pad.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        window.setStatusBarColor(BG);
        window.setNavigationBarColor(BG);
        if(Build.VERSION.SDK_INT<30)window.getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);

        LinearLayout toolbar=k.row();k.pad(toolbar,12,6);
        FrameLayout close=k.tool("close","取消创建",null);
        click(close,v->dialog.dismiss());
        k.add(toolbar,close);k.gap(toolbar,5);k.flex(toolbar,k.text("新建旅行",20,INK,true));
        k.add(page,toolbar);

        ScrollView scroll=new ScrollView(k.ctx);
        scroll.setVerticalScrollBarEnabled(false);
        k.pad(content,16,8);scroll.addView(content);
        page.addView(scroll,new LinearLayout.LayoutParams(MATCH_PARENT,0,1));
        tripDetails();datesAndPeople();spending();
        k.gap(content,12);

        LinearLayout footer=k.col();
        k.pad(footer,16,12);
        TextView submit=k.btn("创建旅行",null,true);
        submit.setMinHeight(k.dp(51));submit.setTextSize(16);
        click(submit,v->submit());k.add(footer,submit);k.add(page,footer);
        dialog.setContentView(page);
        dialog.show();
        window.setLayout(MATCH_PARENT,MATCH_PARENT);
        if(Build.VERSION.SDK_INT>=30&&window.getInsetsController()!=null){
            int light=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            window.getInsetsController().setSystemBarsAppearance(light,light);
        }
        page.requestFocus();
    }

    private void click(View view,View.OnClickListener listener){
        k.touch(view);view.setOnClickListener(listener);
    }
    private EditText input(String label,String hint,int limit,boolean numeric){
        EditText e=new EditText(k.ctx);
        e.setSingleLine(true);e.setHint(hint);e.setContentDescription(label);
        e.setTextColor(INK);e.setHintTextColor(MUTED);e.setTextSize(16);
        e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(limit)});
        e.setInputType(numeric?InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_FLAG_DECIMAL:InputType.TYPE_CLASS_TEXT);
        e.setImeOptions(numeric?EditorInfo.IME_ACTION_DONE:EditorInfo.IME_ACTION_NEXT);
        e.setMinHeight(k.dp(47));
        e.setBackground(k.shape(BG,13));k.pad(e,12,9);
        e.setOnFocusChangeListener((v,focused)->{
            GradientDrawable bg=k.shape(focused?0xFFF1FAF8:BG,13);
            if(focused)bg.setStroke(k.dp(1),BLUE);
            e.setBackground(bg);
        });
        return e;
    }
    private LinearLayout inputColumn(String title,EditText value){
        LinearLayout field=k.col();
        k.add(field,k.text(title,13,MUTED,false));
        k.add(field,value,8);return field;
    }
    private void tripDetails(){
        LinearLayout card=k.card();
        k.add(card,k.text("旅行名称",16,INK,true));
        name=input("旅行名称","例如，元旦去南澳岛",60,false);
        k.add(card,name,10);
        origin=input("出发地","从哪里",60,false);
        destination=input("目的地","到哪里",60,false);
        LinearLayout row=k.row();
        row.setGravity(Gravity.BOTTOM);
        k.flex(row,inputColumn("出发地",origin));
        FrameLayout swap=k.tool("swap","交换出发地和目的地",null);
        click(swap,v->{
            String a=origin.getText().toString();origin.setText(destination.getText());
            destination.setText(a);origin.setSelection(origin.length());destination.setSelection(destination.length());
        });
        k.add(row,swap);k.flex(row,inputColumn("目的地",destination));
        k.add(card,row,16);k.add(content,card);
    }

    private void datesAndPeople(){
        LinearLayout card=k.card();
        LinearLayout header=k.row();
        k.add(header,k.icon("calendar",19,BLUE));k.gap(header,8);
        k.flex(header,k.text("出发日期",16,INK,true));
        k.add(card,header);
        LinearLayout date=k.row();k.bg(date,SKY,13);k.pad(date,13,12);date.setMinimumHeight(k.dp(48));
        when=k.text("",16,BLUE,true);k.flex(date,when);k.add(date,k.icon("chevronDown",18,BLUE));
        click(date,v->chooseDate());k.add(card,date,10);
        summary=k.text("",13,MUTED,false);
        k.add(card,counter("游玩天数",true),10);
        k.add(card,summary,2);
        k.add(card,k.divider(),14);
        k.add(card,counter("人数（含本人）",false),8);
        updateDate();k.add(content,card,12);
    }
    private void chooseDate(){
        DatePickerDialog picker=new DatePickerDialog(k.ctx,(view,year,month,day)->{
            start=LocalDate.of(year,month+1,day);updateDate();
        },start.getYear(),start.getMonthValue()-1,start.getDayOfMonth());
        picker.show();
    }
    private void updateDate(){
        when.setText(DISPLAY.format(start));
        LocalDate end=start.plusDays(days-1);
        String endLabel=end.getYear()==start.getYear()?SHORT.format(end):DISPLAY.format(end);
        summary.setText(days==1?"当天往返":"共 "+days+" 天 "+(days-1)+" 夜，"+endLabel+" 结束");
    }
    private LinearLayout counter(String label,boolean duration){
        LinearLayout row=k.row();
        k.flex(row,k.text(label,15,INK,true));
        TextView value=k.text("",17,INK,true);value.setGravity(Gravity.CENTER);
        value.setMinWidth(k.dp(40));
        TextView less=stepButton("−","减少"+label),more=stepButton("+","增加"+label);
        int max=duration?60:20;
        Runnable paint=()->{
            int n=duration?days:people;
            value.setText(String.valueOf(n));
            less.setEnabled(n>1);less.setAlpha(n>1?1f:.4f);
            more.setEnabled(n<max);more.setAlpha(n<max?1f:.4f);
        };
        View.OnClickListener change=v->{
            int delta=v==more?1:-1;
            if(duration){days=Math.min(max,Math.max(1,days+delta));updateDate();}
            else people=Math.min(max,Math.max(1,people+delta));
            paint.run();
        };
        click(less,change);click(more,change);
        k.add(row,less);k.add(row,value);k.add(row,more);paint.run();
        return row;
    }
    private TextView stepButton(String label,String desc){
        TextView v=k.text(label,22,BLUE,false);k.bg(v,SKY,13);
        v.setGravity(Gravity.CENTER);v.setContentDescription(desc);
        v.setMinWidth(k.dp(44));v.setMinHeight(k.dp(44));
        return v;
    }

    private void spending(){
        LinearLayout box=k.card(),line=k.row();
        k.add(line,k.icon("wallet",19,BLUE));k.gap(line,8);
        k.flex(line,k.text("全员总预算",16,INK,true));
        k.add(line,k.text("人民币 · 元",13,MUTED,false));
        k.add(box,line);budget=input("全员总预算（元）","留空或填 0 暂不设限",16,true);
        budget.setText("2000");budget.setSelectAllOnFocus(true);
        budget.setOnEditorActionListener((view,action,event)->{
            if(action!=EditorInfo.IME_ACTION_DONE)return false;
            submit();return true;
        });
        k.add(box,budget,10);k.add(content,box,12);
        LinearLayout save=k.card();
        cloud=new android.widget.CheckBox(k.ctx);cloud.setText("自动同步到我的账号");cloud.setTextSize(15);
        cloud.setChecked(true);cloud.setTextColor(INK);k.add(save,cloud);
        k.add(save,k.text("联网后上传本次旅行、行程与账本，照片、聊天及密钥仅存本机。取消勾选只存本机。",13,MUTED,false),5);
        k.add(content,save,12);
        LinearLayout note=k.row();k.pad(note,5,0);
        k.add(note,k.icon("photo",16,MUTED));k.gap(note,8);
        k.flex(note,k.text("创建后可在「编辑旅行」里添加封面照片。",13,MUTED,false));
        k.add(content,note,16);
    }
    private static String read(EditText e){return e.getText().toString().trim();}
    private void submit(){
        if(sent)return;
        if(read(name).isEmpty()){
            name.requestFocus();name.setError("请填写旅行名称");return;
        }
        String amount=read(budget);
        BigDecimal cap;
        try{
            cap=amount.isEmpty()?BigDecimal.ZERO:new BigDecimal(amount);
            if(cap.scale()>2||cap.signum()<0||cap.compareTo(BigDecimal.valueOf(9999999))>0)
                throw new NumberFormatException();
        }catch(NumberFormatException bad){
            budget.requestFocus();budget.setError("请输入 0 至 9999999 元，最多两位小数");return;
        }
        JSONObject fields=new JSONObject();
        try{
            fields.put("cloud",cloud.isChecked());fields.put("title",read(name));fields.put("origin",read(origin));
            fields.put("destination",read(destination));fields.put("start",start.toString());
            fields.put("people",people);fields.put("count",days);fields.put("budget",cap.doubleValue());
        }catch(JSONException impossible){throw new IllegalStateException(impossible);}
        sent=true;dialog.dismiss();k.send("createNative",fields);
    }
}
