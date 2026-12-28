package cn.niko.tripbook;

import android.app.Dialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.text.TextUtils;
import android.view.DragEvent;
import android.view.Gravity;
import android.view.View;
import android.view.ViewParent;
import android.view.Window;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;
import static cn.niko.tripbook.Kit.*;

/** Two local Shantou trip plans. Views have no writable copy of the itinerary. */
final class IslandScreens {
    private static final int PEACH=0xffffefe6, NAVY=0xff12334c;
    private final Kit k;
    private final JSONObject model;
    private final LinearLayout root;
    private final int[] itemLocation=new int[2], scrollLocation=new int[2];

    static View build(Kit kit,String page,JSONObject data) {
        IslandScreens ui=new IslandScreens(kit,data);
        if ("islandDay".equals(page)) ui.day();
        else ui.overview();
        return ui.root;
    }

    private IslandScreens(Kit kit,JSONObject data) {
        k=kit; model=data; root=k.col();
    }
    private String s(String field) {return model.optString(field);}
    private int n(String field) {return model.optInt(field);}
    private boolean yes(String field) {return model.optBoolean(field);}
    private int dp(int value) {return k.dp(value);}
    private TextView lines(String title,int sp,int color,boolean bold,int count) {
        TextView v=k.text(title,sp,color,bold);
        v.setMaxLines(count);v.setEllipsize(TextUtils.TruncateAt.END);
        return v;
    }

    private void cover(int pic,String overline,String title,String detail,boolean small) {
        int h=small?134:172;
        FrameLayout frame=new FrameLayout(k.ctx);
        k.bg(frame,NAVY,20);frame.setClipToOutline(true);frame.setMinimumHeight(dp(h));
        ImageView image=k.photo("is:"+pic,h);
        // Keep Kit's max height during the unbounded ScrollView measurement pass.
        frame.addView(image,new FrameLayout.LayoutParams(MATCH,MATCH));
        View shade=new View(k.ctx);
        shade.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{0x38001d36,0x1c001a30,0xe509243a}));
        frame.addView(shade,new FrameLayout.LayoutParams(MATCH,MATCH));

        LinearLayout box=k.col();
        k.pad(box,16,14);box.setMinimumHeight(dp(h));
        LinearLayout top=k.row();
        TextView sub=k.text(overline,12,WHITE,true);
        k.bg(sub,0xa319354b,10);k.pad(sub,9,5);k.add(top,sub);
        k.flex(top,new View(k.ctx));
        LinearLayout count=k.row();
        k.bg(count,0xa319354b,10);k.pad(count,8,5);
        k.add(count,k.icon("photo",15,WHITE));k.gap(count,5);
        k.add(count,k.text(s("photos"),12,WHITE,true));
        k.add(top,count);k.add(box,top);
        box.addView(new View(k.ctx),new LinearLayout.LayoutParams(1,dp(10),1));
        TextView name=lines(title,small?21:25,WHITE,true,2);
        name.setShadowLayer(dp(5),0,dp(1),0x9e08233a);
        k.add(box,name);
        TextView note=lines(detail,13,WHITE,false,2);note.setShadowLayer(dp(4),0,1,0xc0001c37);
        k.add(box,note,6);
        frame.addView(box,new FrameLayout.LayoutParams(MATCH,WRAP));
        frame.setContentDescription(title+"，"+detail+"，查看实景相册");
        k.tap(frame,"is:photo:"+pic);k.add(root,frame);
    }

    private void planTab(LinearLayout row,String plan,String label) {
        boolean active=s("active").equals(plan);
        TextView tab=k.text(plan+"  "+label,14,active?WHITE:MUTED,true);
        tab.setGravity(Gravity.CENTER);tab.setMinHeight(dp(42));k.pad(tab,4,7);
        if (active) k.bg(tab,BLUE,13);
        tab.setSelected(active);k.tap(tab,"is:plan:"+plan);k.flex(row,tab);
    }
    private void tool(LinearLayout row,String icon,String text,String action,int color) {
        LinearLayout item=k.col();item.setGravity(Gravity.CENTER);
        item.setMinimumHeight(dp(62));k.pad(item,1,5);
        k.add(item,k.icon(icon,22,color));
        TextView label=k.text(text,13,INK,false);label.setGravity(Gravity.CENTER);
        k.add(item,label,6);k.tap(item,"is:"+action);k.flex(row,item);
    }
    private void notice(String value,String action,boolean severe) {
        if (value.isEmpty()) return;
        LinearLayout box=k.row();k.bg(box,PEACH,14);k.pad(box,12,11);
        int color=severe?RED:0xff9a4b1a;
        k.add(box,k.icon("clock",17,color));k.gap(box,7);
        k.flex(box,k.text(value,14,color,true));k.gap(box,6);k.add(box,k.icon("next",16,color));
        k.tap(box,"is:"+action);k.add(root,box,10);
    }
    private void notices() {
        notice(s("notice"),"backup",true);
        notice(s("issue"),"issues",yes("danger"));
    }
    private void progress(LinearLayout parent,JSONObject o,int color) {
        LinearLayout track=k.row();k.bg(track,LINE,8);track.setWeightSum(1f);track.setClipToOutline(true);
        if (o.optInt("done")>0) {
            View v=new View(k.ctx);k.bg(v,color,8);
            track.addView(v,new LinearLayout.LayoutParams(0,MATCH,
                    Math.min(1f,(float)o.optInt("done")/Math.max(1,o.optInt("count")))));
        }
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(MATCH,dp(5));lp.topMargin=dp(9);
        parent.addView(track,lp);
    }
    private void now() {
        LinearLayout panel=k.card(),head=k.row(),next=k.col();
        k.add(next,k.text(s("nextWhen"),12,BLUE,true));
        k.add(next,lines(s("nextTitle"),18,INK,true,2),4);
        k.tap(next,s("next").isEmpty()?"is:live":"is:stop:"+s("next"));
        k.flex(head,next);k.gap(head,9);
        k.add(head,k.btn("随行模式","is:live",true));k.add(panel,head);
        progress(panel,model,BLUE);
        k.add(root,panel,10);
    }
    private void dayCard(LinearLayout row,JSONObject o,int day) {
        LinearLayout box=k.card();k.pad(box,0);box.setClipToOutline(true);
        int pic=o.optInt("thumb");
        ImageView img=k.photo("is:"+pic,90);img.setClipToOutline(false);
        box.addView(img,new LinearLayout.LayoutParams(MATCH,dp(90)));
        LinearLayout copy=k.col();k.pad(copy,12,12);
        LinearLayout line=k.row();
        k.flex(line,k.text("DAY 0"+day,12,BLUE,true));
        k.add(line,k.text(o.optInt("done")+"/"+o.optInt("count"),12,MUTED,false));k.add(copy,line);
        k.add(copy,lines(o.optString("name"),16,INK,true,2),5);
        k.add(copy,k.text(o.optString("range"),13,MUTED,false),5);
        k.add(box,copy);k.tap(box,"is:day"+day);k.flex(row,box);
    }

    private LinearLayout title(String value,String icon,boolean arrow) {
        LinearLayout header=k.row();
        k.add(header,k.icon(icon,19,BLUE));k.gap(header,7);
        k.flex(header,k.text(value,16,INK,true));
        if(arrow) k.add(header,k.icon("next",16,MUTED));
        return header;
    }
    private void stat(LinearLayout row,String key,String val,int color) {
        LinearLayout pair=k.col();
        k.add(pair,k.text(key,12,MUTED,false));
        k.add(pair,k.text(val,17,color,true),4);
        k.flex(row,pair);
    }
    private void tickets() {
        LinearLayout panel=k.card(),header=title("往返高铁","train",false);
        k.add(header,k.pill("改票面",false,"is:ticket"));k.add(panel,header);
        LinearLayout times=k.row();
        stat(times,"深圳北 → 汕头",s("ticket"),INK);
        stat(times,"汕头 → 深圳北",s("departure")+" 发车",INK);
        k.add(panel,times,10);k.tap(panel,"is:ticket");k.add(root,panel,10);
    }
    private void returnCard() {
        LinearLayout panel=k.card(),header=title("返程倒推","clock",false);
        k.add(header,k.pill("延误试算",false,"is:trial"));k.add(panel,header);
        k.add(panel,k.text(s("ride"),14,yes("late")?RED:MUTED,false),7);
        LinearLayout times=k.row();
        stat(times,s("leaveLabel"),s("leave"),BLUE);
        stat(times,"到汕头站",s("arrival"),INK);
        stat(times,"距发车",s("margin"),yes("late")?RED:GREEN);
        k.add(panel,times,13);k.add(panel,k.btn("调整返程交通与预留时间","is:return",false),15);
        k.tap(panel,"is:return");k.add(root,panel,10);
    }
    private void budget() {
        LinearLayout panel=k.card(),times=k.row();
        k.add(panel,title("双人账本","wallet",true));
        stat(times,"已记账",s("actual"),GREEN);
        stat(times,"预计总费用",s("budget"),INK);
        k.add(panel,times,13);k.add(panel,k.text("参考区间   "+s("range"),13,MUTED,false),10);
        k.tap(panel,"is:budget");k.add(root,panel,10);
    }
    private void overview() {
        cover(n("pic"),"2027.01.01 – 01.02", "A".equals(s("active"))?"南澳岛两天一夜":"汕头 · 南澳岛",
              "深圳北往返   ·   2 人   ·   "+s("stay"),false);
        LinearLayout tabs=k.row();k.bg(tabs,WHITE,16);k.pad(tabs,4);
        planTab(tabs,"A","南澳两天一夜");planTab(tabs,"B","汕头＋南澳");k.add(root,tabs,10);
        notices();
        LinearLayout tools=k.row();k.bg(tools,WHITE,18);k.pad(tools,3,5);
        if (yes("ai")) {
            tool(tools,"compare","方案对比","compare",BLUE);
            tool(tools,"spark","AI 调整","ai",0xff7256d6);
        }
        tool(tools,"swap","分段交通","transit",GREEN);
        tool(tools,"clock","延误试算","trial",ORANGE);k.add(root,tools,10);
        now();
        LinearLayout heading=k.row();
        k.flex(heading,k.text("两日行程",18,INK,true));
        k.add(heading,k.text("已完成 "+n("done")+" / "+n("count")+" 段",13,MUTED,false));
        k.add(root,heading,19);
        JSONArray days=model.optJSONArray("days");
        if(days!=null && days.length()==2) {
            LinearLayout row=k.row();dayCard(row,days.optJSONObject(0),1);k.gap(row,11);
            dayCard(row,days.optJSONObject(1),2);k.add(root,row,10);
        }
        LinearLayout checklist=title("出行清单","list",false);
        k.bg(checklist,WHITE,15);k.pad(checklist,13,15);
        k.add(checklist,k.text("已准备 "+n("checked")+" / 6",13,BLUE,true));
        k.gap(checklist,5);k.add(checklist,k.icon("next",15,MUTED));
        k.tap(checklist,"is:checklist");k.add(root,checklist,10);
        tickets();returnCard();budget();
        LinearLayout more=k.row();k.flex(more,k.btn("分享行程文字","is:share",false));k.gap(more,8);
        k.flex(more,k.btn("资料与图源","is:refs",false));k.add(root,more,12);
        k.add(root,k.text("元旦班次与过桥管制请行前复核，返程倒推未接入实时路况。",12,MUTED,false),12);
    }

    private void day() {
        JSONArray days=model.optJSONArray("days");
        int index=n("day")-1;
        JSONObject day=days==null?null:days.optJSONObject(index);
        if (day==null) {overview();return;}
        cover(day.optInt("pic"),"DAY 0"+(index+1)+"  ·  "+day.optString("date"),
              day.optString("title"),day.optString("route"),true);
        notices();
        LinearLayout tools=k.row();k.bg(tools,WHITE,18);k.pad(tools,2,4);
        tool(tools,"pin","随行","live",BLUE);
        if(yes("ai")) tool(tools,"spark","AI 调整","ai",0xff7256d6);
        tool(tools,"list","出行清单","checklist",GREEN);
        if(index==0) tool(tools,"train","改票面","ticket",ORANGE);
        else tool(tools,"clock","延误试算","trial",ORANGE);
        k.add(root,tools,10);

        String transit=day.optString("transit");
        if (!transit.isEmpty()) {
            LinearLayout strip=k.row();k.pad(strip,12,12);k.bg(strip,SKY,13);
            k.add(strip,k.icon("swap",18,BLUE));k.gap(strip,6);
            k.add(strip,k.text("选择交通",14,BLUE,true));k.gap(strip,8);
            TextView desc=lines(transit,13,INK,false,2);desc.setGravity(Gravity.END);k.flex(strip,desc);
            k.gap(strip,5);k.add(strip,k.icon("next",15,BLUE));k.tap(strip,"is:transit");k.add(root,strip,9);
        }
        if (index==1) {
            LinearLayout alert=k.row();k.bg(alert,yes("late")?PEACH:WHITE,13);k.pad(alert,12,11);
            k.add(alert,k.icon("train",18,yes("late")?RED:BLUE));k.gap(alert,7);
            LinearLayout copy=k.col();
            k.add(copy,k.text(s("leave")+" "+s("leaveLabel")+"   ·   "+s("departure")+" 高铁",14,INK,true));
            k.add(copy,k.text(s("ride"),13,yes("late")?RED:MUTED,false),3);
            k.flex(alert,copy);k.add(alert,k.icon("next",16,MUTED));k.tap(alert,"is:return");
            k.add(root,alert,8);
        }
        LinearLayout line=k.row();line.setMinimumHeight(dp(43));
        k.flex(line,k.text("今日行程",18,INK,true));
        if (yes("undo")) k.add(line,k.tool("undo","撤销行程调整","is:undo"));
        if (yes("redo")) k.add(line,k.tool("redo","重做行程调整","is:redo"));
        k.add(line,k.text(day.optInt("done")+" / "+day.optInt("count")+" 段",13,MUTED,false));
        k.add(root,line,9);
        JSONArray steps=model.optJSONArray("steps");
        if (steps!=null && steps.length()>0) {
            k.add(root,k.text("轻触查看详情，长按拖动排序",12,MUTED,false));
            LinearLayout list=k.card();k.pad(list,0);list.setClipToOutline(true);
            for (int i=0;i<steps.length();i++) {
                if (i>0) k.add(list,k.divider());
                addStop(list,steps.optJSONObject(i));
            }
            k.add(root,list,9);
        } else k.add(root,k.btn("还没有安排，新增行程","is:add",false),8);
        if (!day.optString("side").isEmpty()) {
            LinearLayout side=k.card();
            k.add(side,title(day.optString("sideTitle"),"star",true));
            int pic=day.optInt("sidePic",-1);
            if (pic>=0) {
                ImageView img=k.photo("is:"+pic,112);k.tap(img,"is:photo:"+pic);
                k.add(side,img,11);
            }
            k.add(side,k.text(day.optString("side"),14,MUTED,false),8);
            if(!day.optString("sideMap").isEmpty()) k.add(side,mapLink(day.optString("sideMap")),4);
            k.tap(side,"is:transit");k.add(root,side,11);
        }
        if (index==1) returnCard();
        LinearLayout bottom=k.row();
        k.flex(bottom,k.btn("新增行程","is:add",false));k.gap(bottom,9);
        k.flex(bottom,k.btn(index==0?"看第二天":"查看返程",index==0?"is:day2":"is:return",true));
        k.add(root,bottom,13);
    }

    private View tick(boolean done,String title,String action) {
        FrameLayout touch=new FrameLayout(k.ctx);
        touch.setMinimumWidth(dp(44));touch.setMinimumHeight(dp(48));
        FrameLayout circle=new FrameLayout(k.ctx);
        GradientDrawable bg=k.shape(done?GREEN:WHITE,12);
        if (!done) bg.setStroke(Math.max(1,dp(2)),0xffbfd0e1);
        circle.setBackground(bg);
        if(done) circle.addView(k.icon("check",15,WHITE),new FrameLayout.LayoutParams(dp(15),dp(15),Gravity.CENTER));
        touch.addView(circle,new FrameLayout.LayoutParams(dp(24),dp(24),Gravity.CENTER));
        touch.setContentDescription((done?"取消完成":"完成")+title);touch.setSelected(done);
        k.tap(touch,action);
        return touch;
    }
    private void addStop(LinearLayout list,JSONObject step) {
        String key=step.optString("key"),title=step.optString("title");
        String mode=step.optString("mode"),locked=step.optString("lock");
        boolean fixed=step.optBoolean("fixed"),done=step.optBoolean("done"),terminal=step.optBoolean("terminal");
        LinearLayout item=k.col();item.setPadding(dp(14),dp(13),dp(6),dp(13));
        LinearLayout row=k.row(),copy=k.col(),time=k.row();
        int picture=step.optInt("pic",-1);
        if (picture>=0) {
            ImageView image=k.photo("is:"+picture,84);
            row.addView(image,new LinearLayout.LayoutParams(dp(72),dp(84)));
            k.gap(row,11);
        }
        if (!locked.isEmpty()) {
            k.add(time,k.icon("lock",14,BLUE));k.gap(time,4);
        }
        k.add(time,k.text(step.optString("when"),13,done?GREEN:BLUE,true));
        k.add(copy,time);
        k.add(copy,lines(title,16,done?MUTED:INK,true,2),4);
        String lead=step.optString("lead");
        String desc=mode.isEmpty()?lead:mode+(lead.isEmpty()?"":" · "+lead);
        if (!desc.isEmpty()) k.add(copy,lines(desc,13,MUTED,false,2),4);
        k.flex(row,copy);k.gap(row,4);
        k.add(row,tick(done,title,"is:done:"+key));k.add(item,row);
        String warning=step.optString("conflict"), when="";
        if (!locked.isEmpty() && fixed) when="票面 "+locked+" 发车";
        if(step.optInt("wait")>0) when=(when.isEmpty()?"":when+"  ·  ")+(terminal?"机动 ":"等候 ")+step.optInt("wait")+" 分钟";
        if (!when.isEmpty()) k.add(item,k.text(when,12,MUTED,false),6);
        if (!warning.isEmpty()) {
            TextView alert=k.text(warning,13,RED,true);
            k.bg(alert,PEACH,10);k.pad(alert,9,7);k.add(item,alert,6);
        }
        k.touch(item);item.setOnClickListener(v->showStop(step));
        makeDraggable(item,key,fixed,terminal);
        k.add(list,item);
    }

    private View mapLink(String place) {
        LinearLayout row=k.row();row.setMinimumHeight(dp(44));
        k.add(row,k.icon("pin",18,BLUE));k.gap(row,5);
        k.flex(row,k.text(place,14,BLUE,true));k.add(row,k.icon("next",16,BLUE));
        k.touch(row);
        row.setOnClickListener(v->{
            Uri uri=Uri.parse("https://ditu.amap.com/search").buildUpon()
                    .appendQueryParameter("city","440500").appendQueryParameter("query",place).build();
            try {k.ctx.startActivity(new Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE));}
            catch (ActivityNotFoundException|SecurityException unavailable) {
                Toast.makeText(k.ctx,"没有可用的地图或浏览器应用",Toast.LENGTH_SHORT).show();
            }
        });
        return row;
    }
    private void openFrom(Dialog dialog,View control,String action) {
        k.touch(control);
        control.setOnClickListener(v->{dialog.dismiss();k.act("is:"+action);});
    }
    private void showStop(JSONObject step) {
        if (k.ctx.isFinishing() || k.ctx.isDestroyed()) return;
        String key=step.optString("key");
        Dialog dialog=new Dialog(k.ctx);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        Window window=dialog.getWindow();
        if (window==null) {k.act("is:stop:"+key);return;}
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        window.setGravity(Gravity.BOTTOM);window.setDimAmount(.45f);
        LinearLayout panel=k.card();k.pad(panel,18,15);
        LinearLayout head=k.row();
        k.flex(head,k.text(step.optString("title"),20,INK,true));
        FrameLayout close=k.tool("close","收起详情",null);k.touch(close);
        close.setOnClickListener(v->dialog.dismiss());k.add(head,close);
        k.add(panel,head);
        String when=step.optString("when");
        if(step.optInt("duration")>0) when+="   ·   "+step.optInt("duration")+" 分钟";
        k.add(panel,k.text(when,14,BLUE,true),2);
        int photo=step.optInt("pic",-1);
        if(photo>=0) {
            ImageView image=k.photo("is:"+photo,158);
            image.setContentDescription("查看大图");
            openFrom(dialog,image,"photo:"+photo);k.add(panel,image,12);
            if("island1-2".equals(key)) k.add(panel,k.text("图为汕头牛肉粿条，供点餐参考。",12,MUTED,false),6);
        }
        String caption=step.optString("caption"),extra=step.optString("extra"),note=step.optString("note");
        if(!caption.isEmpty()) k.add(panel,k.text(caption,16,INK,true),12);
        if(!extra.isEmpty() && !extra.equals(caption)) {
            TextView text=k.text(extra,15,MUTED,false);text.setLineSpacing(dp(3),1.06f);k.add(panel,text,8);
        }
        if(!note.isEmpty() && !note.equals(caption)) k.add(panel,k.text(note,15,INK,false),10);
        if(!step.optString("conflict").isEmpty()) k.add(panel,k.text(step.optString("conflict"),14,RED,true),8);
        if(!step.optString("place").isEmpty()) k.add(panel,mapLink(step.optString("place")),8);
        if(!step.optString("segment").isEmpty()) {
            TextView route=k.btn("选择交通   ·   "+step.optString("segment"),null,false);
            openFrom(dialog,route,"segment:"+key);k.add(panel,route,8);
        }
        LinearLayout actions=k.row();
        TextView edit=k.btn(step.optBoolean("fixed")?"改票面":"编辑",null,false);
        openFrom(dialog,edit,"edit:"+key);k.flex(actions,edit);k.gap(actions,7);
        TextView bill=k.btn("记账",null,false);
        openFrom(dialog,bill,"bill:"+key);k.flex(actions,bill);k.gap(actions,7);
        TextView mark=k.btn(step.optBoolean("done")?"取消完成":"标记完成",null,true);
        k.pad(mark,4,10);openFrom(dialog,mark,"done:"+key);k.flex(actions,mark);
        k.add(panel,actions,13);
        ScrollView content=new ScrollView(k.ctx);
        content.addView(panel,new FrameLayout.LayoutParams(MATCH,WRAP));
        dialog.setContentView(content);dialog.setCanceledOnTouchOutside(true);
        dialog.show();window.setLayout(MATCH,WRAP);
    }

    // Drag only local itinerary rows. The JS planner checks the source, destination,
    // and fixed departure/terminal constraints again before changing the order.
    private static final class Move {
        final String key;
        Move(String value) {key=value;}
    }
    private void makeDraggable(LinearLayout item,String key,boolean fixed,boolean terminal) {
        if(!fixed && !terminal) item.setOnLongClickListener(v ->
            v.startDragAndDrop(ClipData.newPlainText("行程",""),new View.DragShadowBuilder(v),new Move(key),0));
        int[] colors={BLUE,SKY,SKY,SKY,SKY,SKY,SKY,SKY,SKY,SKY};
        GradientDrawable beforeLine=new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,colors);
        GradientDrawable afterLine=new GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP,colors);
        item.setOnDragListener((v,event)->{
            if (!(event.getLocalState() instanceof Move)) return false;
            String source=((Move)event.getLocalState()).key;
            boolean after=!terminal && event.getY()>v.getHeight()/2f;
            switch(event.getAction()) {
                case DragEvent.ACTION_DRAG_STARTED:
                    v.setAlpha(source.equals(key)?.5f:1f);return true;
                case DragEvent.ACTION_DRAG_LOCATION:
                    if (!source.equals(key)) v.setBackground(after?afterLine:beforeLine);
                    edgeScroll(v,event.getY());
                    return true;
                case DragEvent.ACTION_DROP:
                    if (!source.equals(key)) k.act("is:move:"+source+":"+key+":"+(after?"1":"0"));
                    return true;
                case DragEvent.ACTION_DRAG_EXITED:
                    v.setBackground(null);return true;
                case DragEvent.ACTION_DRAG_ENDED:
                    v.setAlpha(1f);v.setBackground(null);return true;
                default:return true;
            }
        });
    }
    private void edgeScroll(View source,float y) {
        ViewParent p=source.getParent();
        while (p!=null && !(p instanceof ScrollView)) p=p.getParent();
        if (!(p instanceof ScrollView)) return;
        ScrollView sc=(ScrollView)p;
        source.getLocationOnScreen(itemLocation);sc.getLocationOnScreen(scrollLocation);
        int spot=(int)y+itemLocation[1]-scrollLocation[1];
        if (spot<dp(52)) sc.scrollBy(0,-dp(7));
        else if (spot>sc.getHeight()-dp(52)) sc.scrollBy(0,dp(7));
    }
}
