package cn.niko.tripbook;

import android.app.AlertDialog;
import android.graphics.drawable.GradientDrawable;
import android.text.InputFilter;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;
import java.math.BigDecimal;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import static cn.niko.tripbook.Kit.*;

/** Native Nan'ao budget. Figures and entries come from the active island plan. */
final class IslandLedger {
    private final Kit k;
    private final JSONObject data;
    private final LinearLayout root;
    private final String[] dates={"01-01","01-02","pre"},payers={"both","me","other"};

    static View build(Kit k,JSONObject data,JSONObject sharing){
        return new IslandLedger(k,data).content(sharing);
    }
    private IslandLedger(Kit k,JSONObject data){
        this.k=k;this.data=data;root=k.col();
    }
    private String s(String key){return data.optString(key);}
    private JSONArray array(String key){
        JSONArray value=data.optJSONArray(key);
        return value==null?new JSONArray():value;
    }
    private void line(LinearLayout box){
        k.gap(box,11);k.add(box,k.divider());k.gap(box,11);
    }
    private void progress(LinearLayout parent,double part,int color,int track){
        LinearLayout bar=k.row();k.bg(bar,track,6);bar.setWeightSum(1f);
        if(part>0){
            View filled=new View(k.ctx);k.bg(filled,color,6);
            bar.addView(filled,new LinearLayout.LayoutParams(0,k.dp(6),(float)Math.min(1,part)));
        }
        bar.setMinimumHeight(k.dp(6));k.add(parent,bar,9);
    }
    private LinearLayout heading(String label){
        LinearLayout row=k.row();k.flex(row,k.text(label,17,INK,true));
        row.setMinimumHeight(k.dp(42));k.add(root,row,11);
        return row;
    }
    private View content(JSONObject sharing){
        LinearLayout hero=k.card();
        GradientDrawable bg=new GradientDrawable(GradientDrawable.Orientation.TL_BR,
            new int[]{INK,0xff164276,0xff1354a4});
        bg.setCornerRadius(k.dp(20));hero.setBackground(bg);k.pad(hero,17,17);
        int pale=0xffd4e4f4;
        k.add(hero,k.text("方案 "+s("active")+"   ·   两人实付  "+data.optInt("count")+" 笔",14,pale,false));
        k.add(hero,k.text(s("paid"),31,WHITE,true),5);
        LinearLayout numbers=k.row();
        k.flex(numbers,k.text("预计 "+s("expected"),14,WHITE,true));
        k.flex(numbers,k.text("待付 "+s("pending"),14,WHITE,true));
        k.add(hero,numbers,13);
        k.add(hero,k.text("参考区间  "+s("range"),13,pale,false),13);
        boolean over=data.optBoolean("over");
        progress(hero,data.optDouble("progress",0),over?0xffffad82:0xff75ead7,0x44ffffff);
        k.add(hero,k.text(s("status")+" · "+s("paidStatus"),13,over?0xffffceba:WHITE,false),9);
        k.add(root,hero);
        LinearLayout buttons=k.row();
        k.flex(buttons,add("记一笔",null,true));k.gap(buttons,9);
        k.add(buttons,k.btn("账本工具","ledgerTools",false));k.add(root,buttons,12);
        LedgerReview.add(k,root,sharing);
        LinearLayout tabs=k.row();k.bg(tabs,0xffe7edf4,16);k.pad(tabs,4);
        String[] keys={"entries","budget","aa"},titles={"实付明细","预算对照","双人 AA"};
        for(int i=0;i<keys.length;i++){
            boolean active=keys[i].equals(s("tab"));
            TextView b=k.text(titles[i],14,active?BLUE:MUTED,active);
            b.setGravity(Gravity.CENTER);b.setMinimumHeight(k.dp(40));b.setSelected(active);
            if(active)k.bg(b,WHITE,13);else k.tap(b,"il:tab:"+keys[i]);
            k.flex(tabs,b);
        }
        k.add(root,tabs,12);
        switch(s("tab")){
            case "aa":split();break;
            case "budget":budget();break;
            default:entries();
        }
        return root;
    }
    private TextView add(String label,String id,boolean primary){
        TextView button=primary?k.btn(label,null,true):k.pill(label,false,null);
        k.touch(button);button.setOnClickListener(v->edit(null,id));return button;
    }
    private LinearLayout detail(JSONObject item){
        LinearLayout info=k.col();
        k.add(info,k.text(item.optString("title"),15,INK,true));
        k.add(info,k.text(item.optString("detail"),13,MUTED,false),4);
        return info;
    }
    private void entries(){
        JSONArray rows=array("rows");
        if(rows.length()==0){
            LinearLayout empty=k.card();
            k.add(empty,k.text("还没有花费记录",16,INK,true));
            k.add(empty,k.text("记下两人实付和付款人，账本会自动对照预算并计算补款。",14,MUTED,false),6);
            k.add(root,empty,12);return;
        }
        k.add(heading("每笔明细"),k.pill("导出 CSV",false,"il:csv"));
        LinearLayout card=k.card();k.pad(card,14,3);
        for(int i=0;i<rows.length();i++){
            JSONObject item=rows.optJSONObject(i);
            LinearLayout row=k.row(),info=detail(item);k.pad(row,0,14);
            if(i>0)k.add(card,k.divider());
            String memo=item.optString("memo");
            if(!memo.isEmpty())k.add(info,k.text(memo,13,MUTED,false),4);
            k.flex(row,info);k.gap(row,9);
            k.add(row,k.text(item.optString("value"),16,INK,true));k.gap(row,7);
            k.add(row,k.icon("edit",17,MUTED));k.touch(row);
            row.setOnClickListener(v->edit(item,item.optString("item")));
            k.add(card,row);
        }
        k.add(root,card,5);
        if(data.optInt("more")>0)k.add(root,k.btn("再看 "+data.optInt("more")+" 笔","il:more",false),10);
    }
    private void split(){
        k.add(heading("两人平摊"),k.pill("改称呼",false,"il:rename"));
        LinearLayout card=k.card(),result=k.row();
        k.flex(result,k.text(s("transfer"),16,INK,true));
        k.gap(result,9);k.add(result,k.text(s("amount"),17,BLUE,true));k.add(card,result);
        JSONArray rows=array("rows");
        for(int i=0;i<rows.length();i++){
            line(card);k.add(card,detail(rows.optJSONObject(i)));
        }
        k.add(card,k.text(s("rule"),13,MUTED,false),14);k.add(root,card,5);
    }
    private void budget(){
        JSONArray groups=array("groups");
        LinearLayout card=k.card();
        k.add(card,k.text("分类对照",16,INK,true));
        for(int i=0;i<groups.length();i++){
            JSONObject cat=groups.optJSONObject(i);
            LinearLayout summary=k.row();
            boolean over=cat.optBoolean("over");
            k.flex(summary,k.text(cat.optString("title"),14,INK,true));
            k.add(summary,k.text("实付 "+cat.optString("paid")+" · 预计 "+cat.optString("estimate"),13,INK,false));
            k.add(card,summary,16);progress(card,cat.optDouble("ratio",0),over?ORANGE:BLUE,SKY);
            k.add(card,k.text(cat.optString("note"),12,over?RED:MUTED,false),5);
        }
        k.add(root,card,12);heading("逐项核对");
        k.add(root,k.text("结清后按实付计算。已更换的交通方式只计实付。",13,MUTED,false));
        JSONArray rows=array("rows");
        LinearLayout list=k.card();
        for(int i=0;i<rows.length();i++){
            JSONObject item=rows.optJSONObject(i);
            String id=item.optString("id");boolean closed=item.optBoolean("closed");
            if(i>0)line(list);
            k.add(list,detail(item));
            LinearLayout tools=k.row();
            k.add(tools,add("记账",id,false));k.gap(tools,6);
            if(item.optBoolean("selected"))k.add(tools,k.pill("改预计",false,"il:estimate:"+id));
            k.flex(tools,new View(k.ctx));
            k.add(tools,k.pill(closed?"取消结清":"结清",!closed,"il:close:"+id));
            k.add(list,tools,9);
        }
        k.add(root,list,10);
    }

    private Spinner choices(LinearLayout box,String title,String[] labels,int initial){
        k.add(box,k.text(title,14,INK,true),13);
        Spinner spinner=new Spinner(k.ctx,Spinner.MODE_DIALOG);
        ArrayAdapter<String> adapter=new ArrayAdapter<String>(k.ctx,android.R.layout.simple_spinner_item,labels){
            @Override public View getView(int position,View reuse,android.view.ViewGroup parent){
                TextView label=k.one(labels[position],15,BLUE,true);
                label.setGravity(Gravity.CENTER_VERTICAL);label.setMinHeight(k.dp(46));k.pad(label,5,6);
                android.graphics.drawable.Drawable down=k.icon("chevronDown",18,BLUE).getDrawable();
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
    private int index(String[] values,String key){
        for(int i=0;i<values.length;i++)if(values[i].equals(key))return i;
        return 0;
    }
    private EditText field(LinearLayout box,String title,String value,boolean numeric){
        k.add(box,k.text(title,14,INK,true),13);
        EditText input=new EditText(k.ctx);
        input.setSingleLine(true);input.setContentDescription(title);
        input.setInputType(numeric?InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_FLAG_DECIMAL:InputType.TYPE_CLASS_TEXT);
        input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(numeric?15:80)});
        input.setText(value);input.setTextColor(INK);input.setTextSize(17);
        k.bg(input,BG,12);k.pad(input,12,9);
        input.setMinimumHeight(k.dp(46));k.add(box,input,5);
        return input;
    }
    private void edit(JSONObject existing,String initialItem){
        JSONArray items=array("items"),names=array("names");
        if(items.length()==0)return;
        boolean updating=existing!=null;
        String[] labels=new String[items.length()];
        int selected=0;
        for(int i=0;i<items.length();i++){
            JSONObject item=items.optJSONObject(i);
            labels[i]=item.optString("label");
            if(item.optString("id").equals(initialItem))selected=i;
        }
        LinearLayout box=k.col();
        String amount=updating?BigDecimal.valueOf(existing.optLong("amount"),2).toPlainString():"";
        EditText price=field(box,"两人实付合计（元）",amount,true);
        price.setSelectAllOnFocus(true);
        Spinner item=choices(box,"关联项目",labels,selected);
        String day=updating?existing.optString("day"):items.optJSONObject(selected).optString("day");
        Spinner date=choices(box,"日期",new String[]{"1 月 1 日","1 月 2 日","出发前"},index(dates,day));
        Spinner payer=choices(box,"付款人",new String[]{"共同支付",names.optString(0),names.optString(1)},
            updating?index(payers,existing.optString("payer")):0);
        EditText memo=field(box,"备注（选填）",updating?existing.optString("memo"):"",false);
        final int first=selected;
        item.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
            private int previous=first;
            public void onItemSelected(AdapterView<?> parent,View view,int pos,long id){
                if(pos==previous)return;
                previous=pos;
                String value=items.optJSONObject(pos).optString("day");
                if(!value.isEmpty())date.setSelection(index(dates,value));
            }
            public void onNothingSelected(AdapterView<?> parent){}
        });
        LinearLayout buttons=k.row();
        TextView remove=k.btn("删除",null,false);remove.setTextColor(RED);k.bg(remove,0xffffefe6,14);
        if(updating){k.add(buttons,remove);k.gap(buttons,10);}
        TextView save=k.btn(updating?"保存修改":"记入账本",null,true);
        k.flex(buttons,save);
        android.app.Dialog dialog=NativePanels.local(k,updating?"编辑花费":"记一笔",box,buttons);
        if(updating)remove.setOnClickListener(v->{
            JSONObject payload=new JSONObject();
            try{payload.put("active",s("active")).put("id",existing.optString("id"));}
            catch(JSONException error){throw new IllegalStateException(error);}
            dialog.dismiss();k.send("il:delete",payload);
        });
        save.setOnClickListener(v->{
            long cents;
            try{
                BigDecimal value=new BigDecimal(price.getText().toString().trim());
                cents=value.movePointRight(2).longValueExact();
                if(value.scale()>2||cents<1||cents>999999900)throw new ArithmeticException();
            }catch(NumberFormatException|ArithmeticException bad){
                price.requestFocus();price.setError("请输入 0.01 至 9999999 元，最多两位小数");return;
            }
            JSONObject payload=new JSONObject();
            try{
                payload.put("active",s("active"));payload.put("id",updating?existing.optString("id"):"");
                payload.put("amount",cents);payload.put("item",items.optJSONObject(item.getSelectedItemPosition()).optString("id"));
                payload.put("day",dates[date.getSelectedItemPosition()]);payload.put("payer",payers[payer.getSelectedItemPosition()]);
                payload.put("memo",memo.getText().toString().trim());
            }catch(JSONException error){throw new IllegalStateException(error);}
            dialog.dismiss();k.send("il:save",payload);
        });
    }
}
