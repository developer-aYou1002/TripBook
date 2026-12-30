package cn.niko.tripbook;

import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.view.DragEvent;
import android.view.Gravity;
import android.view.View;
import android.view.ViewParent;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import static cn.niko.tripbook.Kit.*;

/** Compact Android schedule for either day and the two independent return routes. */
final class AdvancedSchedule {
    private final Kit k;
    private final JSONObject data;
    private final String prefix;
    private final JSONArray rows;
    private final LinearLayout root;
    private final boolean returning;
    private final int[] cardLocation=new int[2], scrollLocation=new int[2];

    static View build(Kit k,JSONObject data) {
        return new AdvancedSchedule(k,data).build();
    }
    private AdvancedSchedule(Kit kit,JSONObject data) {
        this.k=kit;this.data=data;prefix="adv:"+data.optString("token")+":";
        rows=data.optJSONArray("steps");root=k.col();returning=data.optInt("part")==2;
    }
    private String s(String field){return data.optString(field);}
    private int dp(int n){return k.dp(n);}
    private TextView center(String text,int size,int color) {
        TextView v=k.text(text,size,color,true);v.setGravity(Gravity.CENTER);return v;
    }
    private void tile(LinearLayout parent,String icon,String label,String act) {
        LinearLayout v=k.row();v.setMinimumHeight(dp(40));v.setGravity(Gravity.CENTER);
        k.add(v,k.icon(icon,17,BLUE));k.gap(v,4);k.add(v,k.text(label,13,BLUE,true));
        k.tap(v,act);k.flex(parent,v);
    }
    private void overview() {
        LinearLayout card=k.card();k.pad(card,14,12);
        LinearLayout row=k.row();
        k.flex(row,k.text(s("range"),20,INK,true));
        k.add(row,k.pill(s("route"),false,null));
        k.add(card,row);k.add(card,k.text(s("summary"),13,MUTED,false),3);
        k.add(card,k.text(s("info"),13,INK,true),8);
        k.add(card,k.text("两天预计 "+s("total")+"   ·   实付 "+s("paid"),13,MUTED,false),4);
        k.add(card,k.divider(),11);
        LinearLayout actions=k.row();
        tile(actions,"route","交通",prefix+"transit");
        tile(actions,"train","票面","is:ticket");
        tile(actions,"compass","随行","is:live");
        if(data.optBoolean("ai"))tile(actions,"spark","AI","is:ai");
        k.add(card,actions,3);card.setPadding(dp(14),dp(12),dp(14),dp(4));k.add(root,card);
        if(!s("rideWarning").isEmpty()){
            TextView alert=k.text(s("rideWarning"),13,RED,false);k.pad(alert,11,9);
            k.bg(alert,0xffffeee5,13);k.tap(alert,returning?"sysBack":"is:return");k.add(root,alert,8);
        }
        if(!s("problem").isEmpty()){
            LinearLayout alert=k.row();k.bg(alert,0xffffeee5,13);k.pad(alert,11,11);
            int color=data.optBoolean("danger")?RED:0xff994818;
            k.add(alert,k.icon("clock",17,color));k.gap(alert,7);
            k.flex(alert,k.text(s("problem"),14,color,true));k.add(alert,k.icon("next",16,color));
            k.tap(alert,prefix+"issues");k.add(root,alert,8);
        }
    }
    private void history(LinearLayout row,boolean undo) {
        String op=undo?"undo":"redo";
        boolean active=data.optBoolean(op);
        FrameLayout v=k.tool(op,undo?"撤销":"重做",active?"is:"+op:null);
        if(!active){v.setAlpha(.26f);v.setEnabled(false);}k.add(row,v);
    }
    private View build() {
        overview();
        LinearLayout head=k.row();k.flex(head,k.text("时间与顺序",17,INK,true));
        history(head,true);history(head,false);k.add(head,k.tool("add","添加行程",prefix+"add"));
        k.add(root,head,6);
        k.add(root,k.text("点时间编辑，按住六点拖动，轻点可选位置。",12,MUTED,false));
        if(!s("restore").isEmpty()){
            TextView undo=k.btn("恢复已删的「"+s("restore")+"」",prefix+"restore",false);
            k.add(root,undo,10);
        }
        for(int i=0;i<rows.length();i++)step(rows.optJSONObject(i),i);
        if(rows.length()==0)k.add(root,k.text("还没有安排，点下方按钮添加第一段。",14,MUTED,false),14);
        LinearLayout footer=k.row();
        k.flex(footer,k.btn("添加一段",prefix+"add",false));k.gap(footer,9);
        k.flex(footer,k.btn(returning?"返程总览":"查看日程",returning?"sysBack":"is:view",true));
        k.add(root,footer,14);
        return root;
    }
    private void step(JSONObject r,int index) {
        String id=r.optString("id"),title=r.optString("title"),place=r.optString("place");
        boolean done=r.optBoolean("done"),fixed=r.optBoolean("fixed"),terminal=r.optBoolean("terminal");
        int late=r.optInt("late"),mins=r.optInt("minutes");
        String edit=prefix+"edit:"+id;
        LinearLayout holder=k.col();k.pad(holder,0,4);
        LinearLayout card=k.card();k.pad(card,11,6);
        if(late>0){
            GradientDrawable bg=k.shape(0xfffff8f3,18);bg.setStroke(dp(1),0xffffbc99);card.setBackground(bg);
        }
        LinearLayout row=k.row();
        TextView number=center(done?"✓":Integer.toString(index+1),13,done?WHITE:LINK);
        k.bg(number,done?GREEN:SKY,12);
        row.addView(number,dp(25),dp(25));k.gap(row,8);
        LinearLayout body=k.col();k.pad(body,0,6);
        LinearLayout times=k.row();
        if(!r.optString("lock").isEmpty()){
            k.add(times,k.icon("lock",14,late>0?RED:BLUE));k.gap(times,5);
        }
        k.flex(times,k.text(r.optString("when"),13,late>0?RED:BLUE,true));k.add(body,times);
        k.add(body,k.text(title,16,done?GREEN:INK,true),4);
        k.tap(body,edit);k.flex(row,body);
        FrameLayout handle=k.tool(fixed?"train":terminal?"lock":"drag",fixed?"修改车票":terminal?"编辑收尾时间":"选择位置或长按拖动"+title,edit);
        if(!fixed&&!terminal){
            handle.setOnClickListener(v->chooseSlot(index));
            handle.setOnLongClickListener(v->v.startDragAndDrop(ClipData.newPlainText("行程",""),
                    new View.DragShadowBuilder(body),new Move(id),0));
        }
        k.add(row,handle);k.add(card,row);
        String lock=r.optString("lock"),wait=r.optString("wait");
        if(!lock.isEmpty()||!wait.isEmpty()||late>0){
            String label=lock+(!wait.isEmpty()&&!lock.isEmpty()?"  ·  ":"")+wait;
            if(late>0)label+="  ·  晚 "+late+" 分钟";
            TextView badge=k.text(label,13,late>0?RED:MUTED,late>0);k.tap(badge,edit);k.add(card,badge,3);
        }
        if(!r.optString("note").isEmpty()){
            TextView note=k.text(r.optString("note"),13,MUTED,false);note.setMaxLines(2);
            note.setEllipsize(android.text.TextUtils.TruncateAt.END);k.tap(note,edit);k.add(card,note,4);
        }
        LinearLayout controls=k.row();
        if(!fixed&&!terminal){
            increment(controls,"−15",mins>r.optInt("min")?prefix+"less:"+id:null);
            TextView duration=center((r.optBoolean("auto")?"弹性 ":"")+mins+" 分",13,BLUE);
            duration.setMinHeight(dp(38));duration.setContentDescription("用时 "+mins+" 分，按结束时刻调整");
            k.tap(duration,prefix+"end:"+id);k.flex(controls,duration);
            increment(controls,"+15",mins<600?prefix+"more:"+id:null);
        }else{
            TextView fixedText=k.text(fixed?"票面锁定":"行程收尾 · "+mins+" 分",13,BLUE,true);
            fixedText.setMinHeight(dp(37));fixedText.setGravity(Gravity.CENTER_VERTICAL);k.tap(fixedText,edit);
            k.flex(controls,fixedText);
        }
        String mode=r.optString("mode");
        if(!mode.isEmpty()){
            k.gap(controls,6);TextView button=k.pill(mode+" ›",false,prefix+"transit:"+id);
            k.pad(button,8,5);k.add(controls,button);
        }
        k.add(card,controls,6);
        k.add(card,k.divider(),6);
        LinearLayout actions=k.row();
        action(actions,done?"已完成":"完成",done?GREEN:MUTED,prefix+"done:"+id);
        action(actions,fixed?"票面":"编辑",INK,edit);
        if(!place.isEmpty()){
            TextView map=action(actions,"地图",INK,null);
            k.touch(map);map.setOnClickListener(v->openMap(place));
        }
        String fare=r.optString("price");
        TextView bill=action(actions,fare.isEmpty()?"记账":"记账 "+fare,BLUE,prefix+"bill:"+id);
        if(!fare.isEmpty())((LinearLayout.LayoutParams)bill.getLayoutParams()).weight=1.65f;
        k.add(card,actions,2);k.add(holder,card);k.add(root,holder,index==0?7:1);
        dropTarget(holder,id,terminal);
    }
    private TextView action(LinearLayout row,String title,int color,String action){
        TextView v=center(title,13,color);v.setMinHeight(dp(38));k.tap(v,action);k.flex(row,v);return v;
    }
    private void increment(LinearLayout row,String label,String action){
        TextView adjust=center(label,13,action==null?MUTED:LINK);
        adjust.setContentDescription(label+" 分钟");k.bg(adjust,SKY,11);
        adjust.setEnabled(action!=null);if(action==null)adjust.setAlpha(.55f);
        k.tap(adjust,action);row.addView(adjust,dp(45),dp(37));
    }
    private void openMap(String place){
        Uri uri=Uri.parse("https://ditu.amap.com/search").buildUpon().appendQueryParameter("query",place).build();
        try{k.ctx.startActivity(new Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE));}
        catch(RuntimeException err){Toast.makeText(k.ctx,"未找到地图应用或浏览器",Toast.LENGTH_SHORT).show();}
    }
    private void chooseSlot(int from){
        int count=rows.length();
        if(rows.optJSONObject(count-1).optBoolean("terminal"))count--;
        String[] labels=new String[count];
        for(int i=0;i<count;i++){
            if(i==from){labels[i]="第 "+(i+1)+" 位  ·  当前位置";continue;}
            labels[i]="第 "+(i+1)+" 位  ·  在「"+rows.optJSONObject(i).optString("title")+(i>from?"」之后":"」之前");
        }
        new AlertDialog.Builder(k.ctx).setTitle("移动「"+rows.optJSONObject(from).optString("title")+"」")
                .setSingleChoiceItems(labels,from,(dialog,to)->{
                    dialog.dismiss();
                    if(to!=from)k.act(prefix+"move:"+rows.optJSONObject(from).optString("id")+":"+
                            rows.optJSONObject(to).optString("id")+":"+(to>from?"1":"0"));
                }).setNegativeButton("取消",null).show();
    }
    private static final class Move{
        final String id;
        Move(String id){this.id=id;}
    }
    private void dropTarget(LinearLayout holder,String id,boolean terminal){
        int[] colors={BLUE,SKY,SKY,SKY,SKY,SKY,SKY,SKY,SKY,SKY};
        GradientDrawable before=new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,colors);
        GradientDrawable after=new GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP,colors);
        before.setCornerRadius(dp(13));after.setCornerRadius(dp(13));
        holder.setOnDragListener((v,event)->{
            if(!(event.getLocalState() instanceof Move))return false;
            String from=((Move)event.getLocalState()).id;
            boolean below=!terminal&&event.getY()>v.getHeight()/2f;
            switch(event.getAction()){
                case DragEvent.ACTION_DRAG_STARTED:v.setAlpha(from.equals(id)?.45f:1f);return true;
                case DragEvent.ACTION_DRAG_LOCATION:
                    if(!from.equals(id))v.setBackground(below?after:before);
                    scrollNearEdge(v,event.getY());return true;
                case DragEvent.ACTION_DRAG_EXITED:v.setBackground(null);return true;
                case DragEvent.ACTION_DROP:
                    if(!from.equals(id))k.act(prefix+"move:"+from+":"+id+":"+(below?"1":"0"));
                    return true;
                case DragEvent.ACTION_DRAG_ENDED:v.setAlpha(1f);v.setBackground(null);return true;
                default:return true;
            }
        });
    }
    private void scrollNearEdge(View source,float y){
        ViewParent p=source.getParent();
        while(p!=null&&!(p instanceof ScrollView))p=p.getParent();
        if(!(p instanceof ScrollView))return;
        ScrollView parent=(ScrollView)p;
        source.getLocationOnScreen(cardLocation);parent.getLocationOnScreen(scrollLocation);
        int offset=cardLocation[1]-scrollLocation[1]+(int)y;
        if(offset<dp(48))parent.scrollBy(0,-dp(8));
        else if(offset>parent.getHeight()-dp(48))parent.scrollBy(0,dp(8));
    }
}
