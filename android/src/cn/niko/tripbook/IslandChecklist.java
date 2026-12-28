package cn.niko.tripbook;

import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import static cn.niko.tripbook.Kit.*;

final class IslandChecklist {
    private final Kit k;
    private final JSONObject data;
    private final String active;
    private final boolean pending;
    private final LinearLayout root;

    static View build(Kit k,JSONObject data){return new IslandChecklist(k,data).content();}
    private IslandChecklist(Kit k,JSONObject data){
        this.k=k;
        this.data=data;
        active=data.optString("active");
        pending=data.optBoolean("pendingOnly");
        root=k.col();
    }

    private View content(){
        int total=data.optInt("total"),done=data.optInt("done");
        boolean complete=done==total;
        LinearLayout hero=k.card(),headline=k.row();
        hero.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,
            new int[]{0xff12334c,0xff174c77}));
        ((GradientDrawable)hero.getBackground()).setCornerRadius(k.dp(20));
        k.add(root,hero);
        k.add(hero,headline);
        k.flex(headline,k.text("方案 "+active+"  ·  "+data.optString("title"),13,0xffdeedff,true));
        k.add(headline,k.icon(complete?"check":"list",22,WHITE));
        LinearLayout summary=k.row();k.add(hero,summary,10);
        k.flex(summary,k.text(complete?"准备就绪":"还有 "+(total-done)+" 项待确认",21,WHITE,true));
        k.add(summary,k.text(done+" / "+total,16,WHITE,true));
        LinearLayout progress=k.row();k.add(hero,progress,15);
        for(int i=0;i<total;i++){
            if(i>0)k.gap(progress,5);
            View tick=new View(k.ctx);tick.setMinimumHeight(k.dp(6));
            k.bg(tick,i<done?(complete?0xff6febcd:0xff8acbff):0x38ffffff,6);k.flex(progress,tick);
        }
        if(!data.optString("notice").isEmpty())warning(root,data.optString("notice"),null);
        LinearLayout heading=k.row();k.add(root,heading,14);
        k.flex(heading,k.text(pending?"待办事项":"全部事项",18,INK,true));
        TextView filter=k.pill(pending?"显示全部":"只看待办",pending,"ic:filter:"+active);
        filter.setSelected(pending);k.add(heading,filter);
        if(pending&&complete){
            LinearLayout empty=k.card();k.add(root,empty,10);
            k.add(empty,k.text("所有事项已确认",16,GREEN,true));
            k.add(empty,k.text("切回「显示全部」可重新核对。",13,MUTED,false),6);
        }
        JSONArray groups=data.optJSONArray("groups");
        for(int i=0;i<groups.length();i++)section(groups.optJSONObject(i));
        if(!data.optString("alert").isEmpty())warning(root,data.optString("alert")+"  查看返程 ›","is:return");
        LinearLayout shortcuts=k.row();k.add(root,shortcuts,14);
        k.flex(shortcuts,k.btn("备份与恢复","is:backup",false));k.gap(shortcuts,9);
        k.flex(shortcuts,k.btn("分享简版行程","is:share",false));
        k.add(root,k.text("两套方案分别记录，保存在本机。车次与时刻以 12306 票面为准。",13,MUTED,false),12);
        return root;
    }

    private void warning(LinearLayout box,String label,String action){
        TextView warning=k.text(label,13,RED,true);
        k.bg(warning,0xffffeee7,13);k.pad(warning,12,10);k.tap(warning,action);k.add(box,warning,10);
    }
    private void section(JSONObject group){
        JSONArray items=group.optJSONArray("items");
        LinearLayout box=k.card(),head=k.row();
        k.add(box,head);
        k.add(head,k.icon(group.optString("icon"),19,BLUE));k.gap(head,7);
        k.flex(head,k.text(group.optString("title"),16,INK,true));
        TextView shortcut=k.text(group.optString("link")+" ›",13,BLUE,true);
        shortcut.setGravity(Gravity.CENTER);shortcut.setMinHeight(k.dp(38));k.pad(shortcut,5,3);
        k.tap(shortcut,group.optString("action"));k.add(head,shortcut);
        boolean any=false;
        for(int i=0;i<items.length();i++){
            JSONObject item=items.optJSONObject(i);
            if(pending&&item.optBoolean("done"))continue;
            if(any)k.add(box,k.divider());
            row(box,item);any=true;
        }
        if(any){k.pad(box,15,8);k.add(root,box,10);}
    }
    private void row(LinearLayout box,JSONObject item){
        final boolean done=item.optBoolean("done");
        LinearLayout line=k.row(),description=k.col();
        k.pad(line,1,12);k.add(box,line);
        TextView check=k.text(done?"✓":"",15,WHITE,true);check.setGravity(Gravity.CENTER);
        GradientDrawable shape=k.shape(done?GREEN:WHITE,9);
        shape.setStroke(k.dp(2),done?GREEN:0xffadc1d5);check.setBackground(shape);
        line.addView(check,k.dp(24),k.dp(24));k.gap(line,12);k.flex(line,description);
        k.add(description,k.text(item.optString("title"),15,done?GREEN:INK,true));
        k.add(description,k.text(item.optString("detail"),13,MUTED,false),5);
        line.setContentDescription(item.optString("title")+"，"+item.optString("detail"));
        line.setAccessibilityDelegate(new View.AccessibilityDelegate(){
            @Override public void onInitializeAccessibilityNodeInfo(View host,AccessibilityNodeInfo info){
                super.onInitializeAccessibilityNodeInfo(host,info);
                info.setClassName(CheckBox.class.getName());info.setCheckable(true);info.setChecked(done);
            }
        });
        k.tap(line,"ic:toggle:"+active+":"+item.optString("id"));
    }
}
