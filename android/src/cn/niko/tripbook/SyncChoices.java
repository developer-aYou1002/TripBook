package cn.niko.tripbook;

import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONObject;
import static cn.niko.tripbook.Kit.*;

/** Each row maps to a planner key from this one comparison. Decisions stay
 * ephemeral. The session rechecks both snapshots before using any of them. */
final class SyncChoices {
    private static final int PAGE=6;
    private final SyncPanel panel;
    private final Kit k;
    private final LinearLayout body;
    private final JSONArray rows;
    private final String title;
    private final Consumer<JSONObject> apply;
    private final Runnable later,whole;
    private final Map<String,String> picks=new LinkedHashMap<>();
    private TextView progress,submit;
    private int start;

    SyncChoices(SyncPanel panel,LinearLayout body,String title,JSONArray rows,
            Consumer<JSONObject> apply,Runnable later,Runnable whole){
        this.panel=panel;k=panel.k;this.body=body;this.title=title;
        this.rows=rows;this.apply=apply;this.later=later;this.whole=whole;
    }
    private void update(){
        int n=picks.size(),count=rows.length();
        progress.setText("已选 "+n+" / "+count+" 项");
        submit.setText(n==count?"确认合并 "+count+" 项":"继续核对 · 还剩 "+(count-n)+" 项");
    }
    private void chooseAll(String side){
        for(int i=0;i<rows.length();i++)picks.put(rows.optJSONObject(i).optString("key"),side);
        show(start);
    }
    private void commit(){
        int mine=0;
        for(int i=0;i<rows.length();i++){
            String v=picks.get(rows.optJSONObject(i).optString("key"));
            if(v==null){show(i/PAGE*PAGE);panel.message("请先核对第 "+(i+1)+" 项。",true);return;}
            if("local".equals(v))mine++;
        }
        panel.confirm("合并双方的修改？","使用本机 "+mine+" 项、同行 "+(rows.length()-mine)+
            " 项。其他能合并的内容一并保留。被替换的版本将另存至本机「已归档」。","确认合并",
            ()->apply.accept(new JSONObject(picks)));
    }
    private void color(TextView view,boolean checked,String text){
        view.setSelected(checked);
        view.setText((checked?"✓  ":"")+text);
        view.setTextColor(checked?WHITE:INK);
        k.bg(view,checked?BLUE:BG,12);
    }
    private void row(int i){
        JSONObject field=rows.optJSONObject(i);
        String key=field.optString("key");
        LinearLayout card=k.card();
        k.add(card,k.text((i+1)+"   "+field.optString("label","旅行内容"),15,INK,true));
        String local="本机\n"+field.optString("local"),remote="同行\n"+field.optString("remote");
        TextView mine=k.btn(local,null,false);
        TextView peer=k.btn(remote,null,false);
        Runnable render=()->{
            String selected=picks.get(key);
            color(mine,"local".equals(selected),local);color(peer,"remote".equals(selected),remote);
        };
        panel.hit(mine,()->{picks.put(key,"local");render.run();update();});
        panel.hit(peer,()->{picks.put(key,"remote");render.run();update();});
        render.run();
        panel.line(card,mine,peer);k.add(body,card,9);
    }
    void show(int first){
        start=first;
        panel.section("逐项处理冲突",false);
        LinearLayout intro=k.card();
        k.add(intro,k.text(title,17,INK,true));
        progress=k.text("",14,GREEN,true);k.add(intro,progress,7);
        panel.note(intro,"只需选择有分歧的项目。无冲突的账目会优先同步。");
        if(rows.length()>1)panel.line(intro,panel.button("全选本机",false,()->chooseAll("local")),
            panel.button("全选同行",false,()->chooseAll("remote")));
        k.add(body,intro);
        int end=Math.min(rows.length(),first+PAGE);
        for(int i=first;i<end;i++)row(i);
        if(rows.length()>PAGE){
            LinearLayout pages=k.row();k.add(body,pages,10);
            if(first>0)k.flex(pages,panel.button("上一页",false,()->show(first-PAGE)));
            k.gap(pages,8);k.add(pages,k.text((first+1)+"–"+end+" / "+rows.length(),13,MUTED,true));k.gap(pages,8);
            if(end<rows.length())k.flex(pages,panel.button("下一页",false,()->show(end)));
        }
        submit=panel.button("确认合并",true,this::commit);k.add(body,submit,13);
        k.add(body,panel.button("暂时不改",false,later),8);
        TextView fallback=panel.button("改用整趟版本…",false,whole);
        k.bg(fallback,BG,8);fallback.setTextColor(MUTED);k.add(body,fallback,4);
        update();
    }
}
