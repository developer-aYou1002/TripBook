package cn.niko.tripbook;

import android.app.Dialog;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import static cn.niko.tripbook.Kit.*;

/** A device-local plan choice shared by the library, each trip and its ledger.
 * The model owns the selection. Tapping a candidate only previews the new scope. */
final class PlanLock {
    private final Kit k;
    private final JSONArray plans;
    private final boolean locked,island;
    private final String id;
    private final LinearLayout choices;
    private final TextView hint,apply;
    private final int current;
    private int selected;

    private static int active(JSONArray list){
        if(list!=null)for(int i=0;i<list.length();i++)if(list.optJSONObject(i).optBoolean("selected"))return i;
        return -1;
    }

    static boolean selected(JSONObject data,String key){
        JSONArray plans=data.optJSONArray("planChoices");
        int index=active(plans);
        return index>=0&&key.equals(plans.optJSONObject(index).optString("key"));
    }

    static void add(Kit k,LinearLayout parent,JSONObject data,boolean island){
        JSONArray plans=data.optJSONArray("planChoices");
        int current=active(plans);
        if(current<0||(plans.length()<2&&!data.optBoolean("locked")))return;
        boolean locked=data.optBoolean("locked");
        String title=plans.optJSONObject(current).optString("title");
        String state=locked?"已锁定":"当前";
        String action=locked?"更换或解锁":"锁定方案";
        String other=data.optString("other");
        LinearLayout strip=k.col(),row=k.row();
        k.bg(strip,SKY,14);k.pad(strip,11,0);
        row.setMinimumHeight(k.dp(46));k.add(row,k.icon(locked?"lock":"route",17,LINK));k.gap(row,7);
        k.flex(row,k.one(state+" · "+title,13,LINK,true));k.gap(row,6);
        k.add(row,k.text(action,13,LINK,true));k.gap(row,3);k.add(row,k.icon("next",14,LINK));k.add(strip,row);
        if(!other.isEmpty()){
            k.add(strip,k.text(other,12,INK,false));k.gap(strip,11);
        }
        strip.setContentDescription(state+"，"+title+"。"+(other.isEmpty()?"":other+"。")+action);
        attach(k,strip,data,island,null);
        k.add(parent,strip,10);
    }

    /** A disabled instant switch stays useful as a shortcut to the confirmation sheet. */
    static void attach(Kit k,View target,JSONObject data,boolean island,String key){
        k.touch(target);
        target.setOnClickListener(v->new PlanLock(k,data,island).open(v,key));
    }

    private PlanLock(Kit kit,JSONObject data,boolean sea){
        k=kit;island=sea;plans=data.optJSONArray("planChoices");id=data.optString("id");
        locked=data.optBoolean("locked");current=active(plans);
        choices=k.col();hint=k.text("",13,INK,false);apply=k.btn("",null,true);
    }
    private void open(View anchor,String key){
        if(current<0||(!island&&id.isEmpty()))return;
        LinearLayout body=k.col();
        k.add(body,k.text("锁定仅在本机生效。总账和新支出都按所选方案计算，原有账目各自保留。",14,MUTED,false));
        selected=current;
        for(int i=0;i<plans.length();i++){
            if(plans.optJSONObject(i).optString("key").equals(key))selected=i;
            LinearLayout item=k.row();k.pad(item,12,12);k.touch(item);
            final int index=i;
            item.setOnClickListener(v->{selected=index;preview();});
            k.add(choices,item,9);
        }
        k.add(body,choices,5);
        hint.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        k.add(body,hint,13);
        preview();
        Dialog sheet=NativePanels.local(k,locked?"更换或解锁方案":"锁定出行方案",body,apply);
        k.touch(apply);apply.setOnClickListener(v->{
            if(!sheet.isShowing()||!anchor.isAttachedToWindow())return;
            sheet.dismiss();
            if(locked&&selected==current)k.act(island?"islandPlanUnlock":"planUnlock:"+id);
            else k.act((island?"islandPlanLock:":"planLock:"+id+":")+plans.optJSONObject(selected).optString("key"));
        });
        // If sync replaces the trip, the old plan indexes may now be stale.
        View.OnAttachStateChangeListener guard=new View.OnAttachStateChangeListener(){
            public void onViewAttachedToWindow(View v){}
            public void onViewDetachedFromWindow(View v){sheet.dismiss();}
        };
        anchor.addOnAttachStateChangeListener(guard);
        sheet.setOnDismissListener(d->anchor.removeOnAttachStateChangeListener(guard));
    }

    private String spending(int index){
        JSONObject p=plans.optJSONObject(index);
        return p.optInt("count")+" 笔 · "+p.optString("actual");
    }
    private void preview(){
        for(int i=0;i<plans.length();i++){
            JSONObject p=plans.optJSONObject(i);
            boolean chosen=i==selected;
            LinearLayout row=(LinearLayout)choices.getChildAt(i),details=k.col();
            row.removeAllViews();row.setSelected(chosen);k.bg(row,chosen?SKY:BG,14);
            String name=p.optString("title");
            k.add(details,k.text(name,15,chosen?LINK:INK,true));
            String mark=i==current?(locked?"已锁定 · ":"当前 · "):"";
            k.add(details,k.text(mark+spending(i),13,MUTED,false),4);k.flex(row,details);
            if(chosen){k.gap(row,7);k.add(row,k.icon("check",21,BLUE));}
            row.setContentDescription(name+"，"+mark+spending(i));
        }
        if(selected!=current){
            hint.setText("这趟旅行计入总账的实付将从 "+spending(current)+" 改为 "+spending(selected)+"。");
            apply.setText(locked?"确认更换并锁定":"确认切换并锁定");
        }else if(locked){
            hint.setText("解锁后保留当前选择，可以再次切换方案。");
            apply.setText("解锁当前方案");
        }else{
            hint.setText("锁定后，临时点到其他方案也不会直接切换。");
            apply.setText("锁定当前方案");
        }
    }
}
