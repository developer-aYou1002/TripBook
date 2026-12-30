package cn.niko.tripbook;

import android.app.Dialog;
import android.graphics.drawable.Drawable;
import android.text.InputFilter;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.ArrayAdapter;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import static cn.niko.tripbook.Kit.*;

/** Shared native search controls. The active ledger supplies all counts, totals and option IDs. */
final class LedgerLookup {
    static void add(Kit k,LinearLayout header,LinearLayout parent,JSONObject state){
        if(state==null)return;
        TextView find=k.btn("查账",null,false);
        Drawable icon=k.icon("search",16,LINK).getDrawable();
        if(icon!=null)icon.setBounds(0,0,k.dp(16),k.dp(16));
        find.setCompoundDrawables(icon,null,null,null);find.setCompoundDrawablePadding(k.dp(5));
        k.touch(find);find.setOnClickListener(v->open(k,state));k.add(header,find);
        if(!state.optBoolean("active"))return;

        LinearLayout result=k.row(),labels=k.col();
        k.bg(result,SKY,14);k.pad(result,11,8);
        int n=state.optInt("matches");
        String title=n>0?n+" 笔 · 小计 "+state.optString("subtotal"):"没有匹配的账目";
        k.add(labels,k.text(title,15,INK,true));
        k.add(labels,k.one(state.optString("summary"),13,MUTED,false),3);
        k.flex(result,labels);k.gap(result,4);
        TextView reset=k.btn("清除筛选",null,false);
        k.pad(reset,6,8);k.touch(reset);reset.setOnClickListener(v->clear(k));
        k.add(result,reset);k.add(parent,result,9);
    }
    private static void clear(Kit k){
        try{k.send("findBills",new JSONObject().put("clear",true));}
        catch(JSONException e){throw new IllegalStateException(e);}
    }
    private static void open(Kit k,JSONObject state){
        JSONArray days=state.optJSONArray("days"),payers=state.optJSONArray("payers");
        if(days==null||payers==null||days.length()==0||payers.length()==0)return;
        LinearLayout body=k.col(),footer=k.row();
        k.add(body,k.text("关键词",14,INK,true));
        EditText input=new EditText(k.ctx);
        input.setSingleLine(true);input.setInputType(InputType.TYPE_CLASS_TEXT);
        input.setContentDescription("关键词");input.setHint("名称、备注、地点或金额");
        input.setHintTextColor(MUTED);input.setTextColor(INK);input.setTextSize(16);
        input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(64)});
        input.setImeOptions(EditorInfo.IME_ACTION_SEARCH|EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        input.setText(state.optString("q"));input.setSelection(input.length());
        k.bg(input,BG,12);k.pad(input,12,9);input.setMinHeight(k.dp(46));k.add(body,input,5);
        Spinner day=select(k,body,"日期",days,state.optString("day"));
        Spinner payer=select(k,body,"付款人",payers,state.optString("payer"));

        TextView cancel=k.btn("取消",null,false),reset=k.btn("清空",null,false),apply=k.btn("应用",null,true);
        k.touch(cancel);k.touch(reset);k.touch(apply);
        k.add(footer,cancel);k.gap(footer,8);k.add(footer,reset);k.gap(footer,8);k.flex(footer,apply);
        Dialog dialog=NativePanels.local(k,"查找账目",body,footer);
        cancel.setOnClickListener(v->dialog.dismiss());
        reset.setOnClickListener(v->{dialog.dismiss();clear(k);});
        apply.setOnClickListener(v->{
            JSONObject payload=new JSONObject();
            try{
                payload.put("q",input.getText().toString().trim());
                payload.put("day",days.getJSONObject(day.getSelectedItemPosition()).getString("key"));
                payload.put("payer",payers.getJSONObject(payer.getSelectedItemPosition()).getString("key"));
            }catch(JSONException e){throw new IllegalStateException(e);}
            dialog.dismiss();k.send("findBills",payload);
        });
        input.setOnEditorActionListener((v,action,event)->action==EditorInfo.IME_ACTION_SEARCH&&apply.performClick());
    }
    private static Spinner select(Kit k,LinearLayout body,String title,JSONArray options,String key){
        String[] labels=new String[options.length()];
        int initial=0;
        for(int i=0;i<labels.length;i++){
            JSONObject option=options.optJSONObject(i);
            labels[i]=option.optString("label");
            if(key.equals(option.optString("key")))initial=i;
        }
        return choices(k,body,title,labels,initial);
    }
    static Spinner choices(Kit k,LinearLayout box,String title,String[] labels,int initial){
        k.add(box,k.text(title,14,INK,true),13);
        Spinner spinner=new Spinner(k.ctx,Spinner.MODE_DIALOG);
        ArrayAdapter<String> adapter=new ArrayAdapter<String>(k.ctx,android.R.layout.simple_spinner_item,labels){
            @Override public View getView(int position,View reuse,android.view.ViewGroup parent){
                TextView label=k.one(labels[position],15,LINK,true);
                label.setGravity(Gravity.CENTER_VERTICAL);label.setMinHeight(k.dp(46));k.pad(label,5,6);
                Drawable down=k.icon("chevronDown",18,BLUE).getDrawable();
                if(down!=null)down.setBounds(0,0,k.dp(18),k.dp(18));
                label.setCompoundDrawables(null,null,down,null);label.setCompoundDrawablePadding(k.dp(8));
                return label;
            }
        };
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        spinner.setAdapter(adapter);spinner.setPrompt(title);spinner.setContentDescription(title);
        k.bg(spinner,SKY,13);k.pad(spinner,7,0);spinner.setSelection(initial);spinner.setMinimumHeight(k.dp(46));k.add(box,spinner,3);
        return spinner;
    }
}
