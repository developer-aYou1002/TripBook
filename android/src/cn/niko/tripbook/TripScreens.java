package cn.niko.tripbook;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Paint;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.DragEvent;
import android.view.Gravity;
import android.view.View;
import android.view.ViewParent;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import static android.view.ViewGroup.LayoutParams.MATCH_PARENT;
import static android.view.ViewGroup.LayoutParams.WRAP_CONTENT;
import static cn.niko.tripbook.Kit.*;

/** Native travel workspace. Changes always go through the planner's action dispatcher. */
final class TripScreens {
    private static final int PALE=0xFFD4E4F4, WARM=0xFFFFF0E6, MINT=0xFFE4F6EF;
    private final Kit k;
    private final JSONObject d;
    private final LinearLayout root;

    private TripScreens(Kit kit, JSONObject data) {
        k=kit;
        d=data;
        root=k.col();
    }
    static View build(Kit k,String page,JSONObject data) {
        TripScreens screen=new TripScreens(k,data);
        switch(page) {
            case "overview": screen.overview(); break;
            case "day": screen.day(); break;
            case "ledger": screen.ledger(); break;
            case "checks": screen.checks(); break;
        }
        return screen.root;
    }
    private String str(String key) {return d.optString(key,"");}
    private int num(String key) {return d.optInt(key);}
    private boolean yes(String key) {return d.optBoolean(key);}
    private static JSONArray array(JSONObject o,String key) {
        JSONArray v=o.optJSONArray(key);
        return v!=null?v:new JSONArray();
    }
    private int dp(int n) {return k.dp(n);}
    private TextView label(String s,int size,int color,boolean strong) {
        return k.text(s,size,color,strong);
    }
    private TextView clip(TextView t,int lines) {
        t.setMaxLines(lines);
        t.setEllipsize(TextUtils.TruncateAt.END);
        return t;
    }
    private TextView amount(String value,int sp,int color) {
        TextView t=label(value,sp,color,true);
        t.setMaxLines(1);
        t.setAutoSizeTextTypeUniformWithConfiguration(Math.min(11,sp),sp,1,TypedValue.COMPLEX_UNIT_SP);
        t.setMinHeight(dp(sp+6));
        return t;
    }
    private LinearLayout iconButton(String icon,String description,String action,int size,int color) {
        LinearLayout b=k.row();
        b.setGravity(Gravity.CENTER);
        b.setMinimumWidth(dp(42));b.setMinimumHeight(dp(42));
        k.add(b,k.icon(icon,size,color));b.setContentDescription(description);
        k.tap(b,action);
        return b;
    }
    private LinearLayout tool(String icon,String title,String action,int color) {
        LinearLayout b=k.row();
        b.setGravity(Gravity.CENTER);
        k.pad(b,5,4);b.setMinimumHeight(dp(42));
        k.add(b,k.icon(icon,16,color));k.gap(b,5);
        k.add(b,label(title,13,color,true));
        k.tap(b,action);
        return b;
    }
    private LinearLayout heading(String title) {
        LinearLayout row=k.row();
        k.flex(row,label(title,18,INK,true));
        row.setMinimumHeight(dp(42));k.add(root,row,12);
        return row;
    }
    private TextView tag(String value,int color,int bg) {
        TextView t=label(value,12,color,true);
        k.bg(t,bg,9); k.pad(t,9,5);
        return t;
    }
    private void divider(LinearLayout parent,int margin) {
        View v=new View(k.ctx);
        v.setBackgroundColor(LINE);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(MATCH_PARENT,Math.max(1,dp(1)));
        lp.setMargins(0,dp(margin),0,dp(margin));
        parent.addView(v,lp);
    }
    private void history(LinearLayout row) {
        for(String key:new String[]{"undo","redo"}) {
            LinearLayout b=iconButton(key,"undo".equals(key)?"撤销":"重做",key,19,INK);
            b.setEnabled(yes(key));b.setAlpha(yes(key)?1f:.27f);k.add(row,b);
        }
    }
    private void progress(LinearLayout box,double n,int color,int light,int top) {
        LinearLayout row=k.row();
        k.bg(row,light,6);row.setClipToOutline(true);row.setWeightSum(1f);
        if(n>0){
            View v=new View(k.ctx);
            k.bg(v,color,6);
            row.addView(v,new LinearLayout.LayoutParams(0,MATCH_PARENT,(float)Math.min(1,n)));
        }
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(MATCH_PARENT,dp(6));
        lp.topMargin=dp(top);box.addView(row,lp);
    }
    private void stat(LinearLayout row,String value,String name,boolean dark) {
        LinearLayout col=k.col();
        k.add(col,label(name,12,dark?PALE:MUTED,false));
        k.add(col,amount(value,17,dark?WHITE:INK),3);
        k.flex(row,col);
    }
    private void gradient(View target) {
        target.setBackground(k.ocean());
    }
    private void photo(LinearLayout box,String key,int height,String desc,String action) {
        ImageView v=k.photo(key,height);
        v.setContentDescription(desc);k.tap(v,action);
        box.addView(v,new LinearLayout.LayoutParams(MATCH_PARENT,dp(height)));
    }
    /** Touch-scrollable native chips. Center a distant active day, plan or mode on redraw. */
    private void strip(LinearLayout parent,LinearLayout list,int selected,int margin) {
        HorizontalScrollView sc=new HorizontalScrollView(k.ctx);
        sc.setHorizontalScrollBarEnabled(false);
        sc.addView(list,new FrameLayout.LayoutParams(WRAP_CONTENT,WRAP_CONTENT));
        k.add(parent,sc,margin);
        View active=list.getChildAt(selected);
        if(active!=null)sc.post(()->sc.scrollTo(Math.max(0,active.getLeft()-(sc.getWidth()-active.getWidth())/2),0));
    }
    private void empty(String title,String hint,String action,String btn) {
        LinearLayout box=k.card();k.pad(box,18,23);
        k.add(box,label(title,17,INK,true));
        k.add(box,label(hint,14,MUTED,false),7);
        if(action!=null)k.add(box,k.btn(btn,action,true),16);
        k.add(root,box,10);
    }
    private void note(LinearLayout parent,String text,boolean warning) {
        TextView v=label(text,13,warning?0xFFA34520:MUTED,false);
        k.bg(v,warning?WARM:BG,12);k.pad(v,11,9);k.add(parent,v,9);
    }

    private void overview() {
        if(yes("cover")){
            photo(root,"cover:"+str("id"),156,str("title")+" · 查看封面","zoom");
            k.gap(root,12);
        }
        LinearLayout header=k.card();gradient(header);k.pad(header,18,16);
        LinearLayout route=k.row();
        k.add(route,k.icon("route",21,PALE));k.gap(route,8);
        k.flex(route,clip(label(str("route"),21,WHITE,true),2));
        k.add(header,route);
        k.add(header,label(str("range")+"   ·   "+num("people")+" 人",13,PALE,false),6);
        LinearLayout h=k.row();
        k.flex(h,label("完成进度",13,PALE,false));
        k.add(h,label(num("done")+" / "+num("total")+" 段",13,WHITE,true));
        k.add(header,h,17);
        progress(header,(double)num("done")/Math.max(1,num("total")),0xFF75EAD7,0x44FFFFFF,8);
        k.tap(header,"editTrip:"+str("id")); k.add(root,header);
        SharingStrip.add(k,root,d);
        k.add(root,TravelTools.bar(k,str("destination"),str("dateISO")),10);

        JSONArray plans=array(d,"plans");
        LinearLayout tabs=k.row();
        for(int i=0;i<plans.length();i++){
            TextView b=k.pill(plans.optString(i),i==num("active"),"switchPlan:"+i);
            if(yes("locked"))PlanLock.attach(k,b,d,false,String.valueOf(i));
            b.setMaxWidth(dp(196));b.setMinimumHeight(dp(40));
            k.add(tabs,clip(b,1));k.gap(tabs,7);
        }
        if(plans.length()<8)k.add(tabs,iconButton("add","添加方案","newPlan",20,BLUE));
        LinearLayout planRow=k.row();
        LinearLayout viewport=k.col();strip(viewport,tabs,num("active")*2,0);
        k.flex(planRow,viewport);
        k.add(planRow,iconButton("more","管理方案","planOptions",22,INK));k.add(root,planRow,12);
        PlanLock.add(k,root,d,false);
        LinearLayout money=k.card(),stats=k.row();
        stat(stats,str("budget"),"总预算",false);
        stat(stats,str("forecast"),"预计花费",false);
        stat(stats,str("paid"),"已付",false);
        k.add(money,stats);
        if(d.optDouble("progress",-1)>=0)
            progress(money,d.optDouble("progress",0),yes("over")?ORANGE:BLUE,SKY,10);
        LinearLayout balance=k.row();
        k.flex(balance,label(str("balance"),13,yes("over")?RED:MUTED,false));
        k.add(balance,tool("wallet","看账本","ledger",BLUE));
        k.add(money,balance,4); k.tap(money,"ledger");k.add(root,money,9);
        if(yes("ai")||plans.length()>1){
            LinearLayout opts=k.row();
            if(yes("ai")){
                LinearLayout ai=tool("spark","AI 调整","aiRevise",BLUE);
                k.bg(ai,SKY,13);k.flex(opts,ai);
            }
            if(plans.length()>1){
                if(yes("ai"))k.gap(opts,10);
                LinearLayout cmp=tool("compare","对比方案","comparePlans",INK);
                k.bg(cmp,WHITE,13);k.flex(opts,cmp);
            }
            k.add(root,opts,10);
        }
        JSONArray days=array(d,"days");
        LinearLayout title=heading("每日安排");
        if(days.length()<60)k.add(title,tool("add","加一天","addDay",BLUE));
        for(int i=0;i<days.length();i++){
            JSONObject day=days.optJSONObject(i);
            LinearLayout card=k.card(),row=k.row(),date=k.col();
            k.pad(card,13,13);k.pad(date,9,8);
            boolean done=day.optBoolean("done");
            k.bg(date,done?MINT:SKY,13);
            date.setMinimumWidth(dp(57));date.setGravity(Gravity.CENTER);
            TextView dayNo=label("D"+(i+1),17,done?GREEN:LINK,true);
            dayNo.setGravity(Gravity.CENTER);k.add(date,dayNo);
            TextView stamp=label(day.optString("date"),12,done?GREEN:LINK,false);
            stamp.setGravity(Gravity.CENTER);k.add(date,stamp,1);
            k.add(row,date);k.gap(row,12);
            LinearLayout col=k.col();
            k.add(col,label(day.optString("when"),16,INK,true));
            String detail=day.optString("label");
            k.add(col,clip(label(detail.isEmpty()?"添加当天行程":detail,13,MUTED,false),2),4);
            if(day.optInt("issues")>0)k.add(col,label(day.optInt("issues")+" 处时间提醒",12,RED,true),4);
            k.flex(row,col);k.gap(row,7);
            String image=day.optString("photo");
            if(!image.isEmpty())row.addView(k.photo("item:"+image,54),new LinearLayout.LayoutParams(dp(54),dp(54)));
            else k.add(row,k.icon(done?"check":"next",18,done?GREEN:MUTED));
            k.add(card,row);k.tap(card,"day:"+i);k.add(root,card,7);
        }
        returnCard();
        LinearLayout bottom=k.row();
        k.flex(bottom,k.btn("清单 "+num("checked")+"/"+num("checks"),"checks",false));
        k.gap(bottom,10);k.flex(bottom,k.btn("记一笔","bill",true));k.add(root,bottom,12);
        LinearLayout edits=k.row();edits.setGravity(Gravity.END);history(edits);k.add(root,edits,6);
    }
    private void returnCard(){
        JSONObject info=d.optJSONObject("train");
        LinearLayout box=k.card(),top=k.row();
        k.add(top,k.icon("train",20,BLUE));k.gap(top,9);
        String title=info==null?"设置返程倒推":info.optString("station")+" · "+info.optString("departure");
        k.flex(top,clip(label(title,16,INK,true),2));
        k.add(top,k.icon(info==null?"next":"edit",17,MUTED));k.add(box,top);
        if(info==null)k.add(box,label("按固定发车时间倒推最晚到站时刻",13,MUTED,false),6);
        else{
            int spare=info.optInt("spare");
            boolean missing=info.optString("title").isEmpty();
            k.add(box,label(info.optString("target")+" 前到达 · 预留 "+info.optInt("buffer")+" 分钟",14,INK,false),10);
            if(!missing)k.add(box,clip(label("末段 "+info.optString("end")+" 结束 · "+info.optString("title"),13,MUTED,false),2),6);
            note(box,missing?"最后一天请加上去车站或机场的路程":(spare<0?"需提前 "+(-spare):"可机动 "+spare)+" 分钟 · 未计实时路况",missing||spare<0);
        }
        k.tap(box,"train");k.add(root,box,14);
    }

    private void day(){
        JSONArray tabs=array(d,"tabs"),rows=array(d,"rows");
        LinearLayout dates=k.row();
        for(int i=0;i<tabs.length();i++){
            boolean selected=i==num("dayIndex");
            LinearLayout tab=k.col();
            k.bg(tab,selected?BLUE:WHITE,16);k.pad(tab,14,10);
            TextView title=label("第 "+(i+1)+" 天",14,selected?WHITE:INK,true);
            title.setGravity(Gravity.CENTER);k.add(tab,title);
            TextView stamp=label(tabs.optString(i),12,selected?WHITE:MUTED,false);
            stamp.setGravity(Gravity.CENTER);k.add(tab,stamp,3);
            k.tap(tab,"day:"+i);k.add(dates,tab);k.gap(dates,7);
        }
        if(tabs.length()<60)k.add(dates,iconButton("add","加一天","addDay",22,BLUE));
        strip(root,dates,num("dayIndex")*2,0);
        k.add(root,TravelTools.bar(k,str("destination"),str("dateISO")),10);
        LinearLayout bar=k.row();
        k.add(bar,tool("clock",str("start")+" 出发","daySetup",BLUE));
        k.flex(bar,new View(k.ctx));history(bar);k.add(root,bar,5);

        LinearLayout line=k.row();
        String summary=rows.length()+" 段 · "+str("end")+" 结束 · "+str("estimate");
        k.flex(line,label(rows.length()==0?"当天还没有安排":summary,14,INK,true));
        if(yes("ai"))k.add(line,tool("spark","AI 调整","aiRevise",BLUE));
        k.add(root,line);
        JSONArray issues=array(d,"issues");
        if(issues.length()>0){
            StringBuilder ss=new StringBuilder();
            for(int i=0;i<issues.length();i++){
                if(i>0)ss.append('\n');
                ss.append(issues.optString(i));
            }
            note(root,ss.toString(),true);
        }
        if(rows.length()==0){
            empty("第一站去哪儿？","填写时间和预计花费，下一站会跟着调整。","add","添加第一站");
        }else{
            k.add(root,label("点时间可锁定 · 长按右侧六点拖动排序",12,MUTED,false),4);
            for(int i=0;i<rows.length();i++)step(rows.optJSONObject(i),i);
            if(rows.length()<100)k.add(root,k.btn("添加一段行程","add",false),14);
        }
        if(yes("last"))returnCard();
        else k.add(root,k.btn("下一天","day:"+(num("dayIndex")+1),false),10);
    }

    private void step(JSONObject item,int index){
        String id=item.optString("id"),title=item.optString("title"),lock=item.optString("lock");
        boolean done=item.optBoolean("done"),locked=!lock.isEmpty();
        int conflict=item.optInt("conflict");
        LinearLayout box=k.card();k.pad(box,14,9);
        LinearLayout row=k.row();
        LinearLayout when=tool(locked?"lock":"clock",item.optString("when"),"lock:"+index,
            conflict>0?RED:locked?BLUE:INK);
        when.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);
        when.setContentDescription((locked?"修改锁定时间 ":"锁定时间 ")+item.optString("when"));
        k.flex(row,when);
        k.add(row,label(item.optInt("duration")+" 分",13,MUTED,false));
        LinearLayout handle=iconButton("drag","移动行程，长按可拖动","move:"+index,21,MUTED);
        k.add(row,handle); k.add(box,row);
        if(conflict>0)note(box,"已锁定 "+lock+"，预计迟到 "+conflict+" 分钟",true);
        else if(item.optInt("wait")>0)
            k.add(box,label("前一段后空出 "+item.optInt("wait")+" 分钟",12,MUTED,false),2);

        LinearLayout names=k.row();
        TextView name=label(title,18,done?GREEN:INK,true);
        k.flex(names,name);k.gap(names,7);
        TextView cost=label(item.optString("estimate"),15,INK,true);cost.setMaxWidth(dp(115));
        k.add(names,cost);k.tap(names,"edit:"+index);k.add(box,names,6);
        String place=item.optString("place");
        if(!place.isEmpty()){
            LinearLayout map=k.row();map.setMinimumHeight(dp(36));k.add(map,k.icon("pin",15,BLUE));k.gap(map,6);
            k.flex(map,clip(label(place,13,BLUE,false),2));
            k.add(map,k.icon("next",14,BLUE));
            k.touch(map);map.setOnClickListener(v->TravelTools.place(k,str("destination"),place));k.add(box,map,1);
        }
        if(item.optBoolean("photo")){
            k.gap(box,9);photo(box,"item:"+id,154,title+" · 查看照片","zoom:"+index);
        }
        String memo=item.optString("note");
        if(!memo.isEmpty()){
            TextView txt=label(memo,14,MUTED,false);
            txt.setLineSpacing(dp(3),1);k.add(box,txt,8);
        }
        JSONArray options=array(item,"options");
        if(options.length()>0){
            LinearLayout list=k.row();
            for(int j=0;j<options.length();j++){
                JSONObject opt=options.optJSONObject(j);
                boolean selected=j==item.optInt("selected");
                LinearLayout button=k.col();
                k.pad(button,12,9);k.bg(button,selected?BLUE:BG,13);
                TextView mode=label(opt.optString("title"),14,selected?WHITE:INK,true);
                mode.setMaxWidth(dp(180));k.add(button,clip(mode,2));
                k.add(button,label(opt.optString("detail"),12,selected?WHITE:MUTED,false),3);
                if(!selected)k.tap(button,"mode:"+index+":"+j);
                button.setSelected(selected);
                k.add(list,button);k.gap(list,7);
            }
            strip(box,list,item.optInt("selected")*2,11);
        }
        if(!item.optString("paid").isEmpty()){
            String detail="实付 "+item.optString("paid")+(item.optBoolean("closed")?" · 已结清":"");
            k.add(box,label(detail,13,GREEN,true),9);
        }
        k.gap(box,12);divider(box,0);
        LinearLayout tools=k.row();
        k.flex(tools,tool("check",done?"已完成":"完成","finish:"+index,done?GREEN:MUTED));
        k.flex(tools,tool("edit","编辑","edit:"+index,MUTED));
        k.flex(tools,tool("wallet","记账","bill:"+id,BLUE));
        k.add(tools,iconButton("more","更多操作","stepMore:"+index,19,MUTED));k.add(box,tools,2);
        enableDrag(box,handle,index,id);
        k.add(root,box,11);
    }

    private void map(String place){
        Uri url=Uri.parse("https://ditu.amap.com/search").buildUpon().appendQueryParameter("query",place).build();
        try{k.ctx.startActivity(new Intent(Intent.ACTION_VIEW,url));}
        catch(ActivityNotFoundException|SecurityException e){
            Toast.makeText(k.ctx,"未找到地图或浏览器应用",Toast.LENGTH_SHORT).show();
        }
    }

    private static final class Reorder {
        final int index,day;
        final String id;
        Reorder(int i,int d,String key){index=i;day=d;id=key;}
    }
    private void enableDrag(LinearLayout box,View handle,int index,String id){
        handle.setOnLongClickListener(v->v.startDragAndDrop(
            ClipData.newPlainText("reorder",""),new View.DragShadowBuilder(v),
            new Reorder(index,num("dayIndex"),id),0));
        box.setOnDragListener((v,event)->{
            if(!(event.getLocalState() instanceof Reorder))return false;
            Reorder src=(Reorder)event.getLocalState();
            switch(event.getAction()){
                case DragEvent.ACTION_DRAG_STARTED:
                    if(src.index==index)v.setAlpha(.48f);
                    break;
                case DragEvent.ACTION_DRAG_LOCATION:
                    if(src.index!=index&&!v.isActivated()){
                        GradientDrawable bg=k.shape(SKY,20);
                        bg.setStroke(dp(2),BLUE);
                        v.setActivated(true);v.setBackground(bg);
                    }
                    autoScroll(v,event.getY());
                    break;
                case DragEvent.ACTION_DROP:
                    if(src.index!=index)k.act("tripDrag:"+src.index+":"+index+":"+src.day+":"+src.id);
                    break;
                case DragEvent.ACTION_DRAG_EXITED:
                case DragEvent.ACTION_DRAG_ENDED:
                    if(v.isActivated()){v.setActivated(false);k.bg(v,WHITE,20);}
                    if(event.getAction()==DragEvent.ACTION_DRAG_ENDED)v.setAlpha(1);
                    break;
            }
            return true;
        });
    }
    private void autoScroll(View v,float y){
        for(ViewParent p=v.getParent();p!=null;p=p.getParent()){
            if(!(p instanceof ScrollView))continue;
            ScrollView sc=(ScrollView)p;
            int[] origin=new int[2],offset=new int[2];
            sc.getLocationOnScreen(origin);v.getLocationOnScreen(offset);
            float pos=offset[1]-origin[1]+y;
            if(pos<dp(66))sc.scrollBy(0,-dp(9));
            else if(pos>sc.getHeight()-dp(66))sc.scrollBy(0,dp(9));
            break;
        }
    }

    private void ledger(){
        LinearLayout hero=k.card();gradient(hero);k.pad(hero,17,12);
        LinearLayout top=k.row();
        k.flex(top,clip(label(str("plan")+" · 实付 "+num("count")+" 笔",14,PALE,true),2));
        k.add(top,tool("edit","改预算","billBudget",WHITE));k.add(hero,top);
        k.add(hero,amount(str("paid"),32,WHITE));
        k.add(hero,label(num("people")+" 人 · 人均约 "+str("each"),13,PALE,false),3);
        LinearLayout stats=k.row();
        stat(stats,str("forecast"),"预计花费",true);
        stat(stats,str("budget"),"全程预算",true);
        stat(stats,str("left"),"预计还需",true);
        k.add(hero,stats,20);
        double pct=d.optDouble("progress",-1);
        if(pct>=0)progress(hero,pct,yes("over")?0xFFFFAE85:0xFF6EE8CD,0x44FFFFFF,9);
        k.add(hero,label(str("balance"),13,yes("over")?0xFFFFCEBA:WHITE,true),9);
        k.add(root,hero);k.add(root,k.btn("记一笔","bill",true),11);
        PlanLock.add(k,root,d,false);
        LedgerReview.add(k,root,d);
        LinearLayout tabs=k.row();k.pad(tabs,4);k.bg(tabs,0xFFE7EDF4,16);
        String[] keys={"entries","budget","aa"},names={"实付明细","预算对照","AA 分摊"};
        for(int i=0;i<keys.length;i++){
            boolean sel=keys[i].equals(str("tab"));
            TextView b=label(names[i],14,sel?BLUE:MUTED,sel);
            b.setGravity(Gravity.CENTER);b.setMinHeight(dp(40));b.setSelected(sel);
            if(sel)k.bg(b,WHITE,13);else k.tap(b,"tripLedger:"+keys[i]);
            k.flex(tabs,b);
        }
        k.add(root,tabs,12);
        switch(str("tab")){
            case "budget": budget();break;
            case "aa": split();break;
            default: entries();
        }
    }
    private int categoryColor(String key){
        switch(key){
            case "rail":return BLUE;
            case "room":return 0xFF7D62BC;
            case "bus":return GREEN;
            case "food":return ORANGE;
            case "spot":return 0xFFDC628E;
            default:return MUTED;
        }
    }
    private void entries(){
        JSONArray cats=array(d,"cats"),days=array(d,"days");
        if(cats.length()==0){
            empty("还没有实付记录","记账时可关联行程，临时购买的物品选「额外支出」。",null,null);
            return;
        }
        LinearLayout catbox=k.card(),line=k.row(),tabs=k.row();
        LinearLayout header=k.row();
        k.flex(header,label("分类实付",15,INK,true));k.add(catbox,header);
        k.bg(line,BG,8);line.setClipToOutline(true);
        int selected=0;
        k.add(tabs,k.pill("全部",str("filter").isEmpty(),"tripFilter"));
        for(int i=0;i<cats.length();i++){
            JSONObject cat=cats.optJSONObject(i);
            String key=cat.optString("key");
            View segment=new View(k.ctx);segment.setBackgroundColor(categoryColor(key));
            line.addView(segment,new LinearLayout.LayoutParams(0,dp(8),(float)cat.optDouble("ratio",0)));
            k.gap(tabs,6);
            boolean active=key.equals(str("filter"));
            if(active)selected=tabs.getChildCount();
            TextView chip=k.pill(cat.optString("label")+" "+cat.optString("value"),active,"tripFilter:"+key);
            GradientDrawable dot=k.shape(active?WHITE:categoryColor(key),6);
            dot.setBounds(0,0,dp(8),dp(8));
            chip.setCompoundDrawablePadding(dp(5));
            chip.setCompoundDrawables(dot,null,null,null);
            k.add(tabs,chip);
        }
        k.add(catbox,line,8);strip(catbox,tabs,selected,12);
        LedgerLookup.add(k,header,catbox,d.optJSONObject("lookup"));
        k.add(root,catbox,11);
        for(int i=0;i<days.length();i++){
            JSONObject day=days.optJSONObject(i);
            LinearLayout h=heading(day.optString("label"));
            k.add(h,label("合计 "+day.optString("total"),14,MUTED,true));
            LinearLayout group=k.card();k.pad(group,14,2);
            JSONArray rows=array(day,"rows");
            for(int j=0;j<rows.length();j++){
                JSONObject e=rows.optJSONObject(j);
                if(j>0)divider(group,0);
                LinearLayout row=k.row(),info=k.col();k.pad(row,0,13);
                View bar=new View(k.ctx);k.bg(bar,categoryColor(e.optString("category")),3);
                row.addView(bar,new LinearLayout.LayoutParams(dp(4),dp(32)));
                k.gap(row,10);
                k.add(info,label(e.optString("title"),15,INK,true));
                k.add(info,clip(label(e.optString("detail"),12,MUTED,false),2),4);
                if(!e.optString("memo").isEmpty())k.add(info,clip(label(e.optString("memo"),13,MUTED,false),3),5);
                k.flex(row,info);k.gap(row,8);k.add(row,label(e.optString("amount"),16,INK,true));
                k.gap(row,3);k.add(row,k.icon("next",14,MUTED));
                k.tap(row,"billEdit:"+e.optString("id"));k.add(group,row);
            }
            k.add(root,group,4);
        }
        if(num("more")>0)k.add(root,k.btn("再看 "+num("more")+" 笔","tripMore",false),12);
    }
    private void budget(){
        JSONArray categories=array(d,"cats"),days=array(d,"days");
        k.add(root,label("未结清时按实付与预估较高值计算，结清后只计实付。额外支出直接计入预计总额。",13,MUTED,false),13);
        if(categories.length()>0){
            LinearLayout summary=k.card(),head=k.row();
            k.flex(head,label("分类对照",16,INK,true));k.add(head,label("实付 / 预计",13,MUTED,false));
            k.add(summary,head);
            for(int i=0;i<categories.length();i++){
                JSONObject cat=categories.optJSONObject(i);
                LinearLayout row=k.row();
                k.add(row,label(cat.optString("label"),14,INK,false));k.gap(row,8);
                TextView value=amount(cat.optString("value"),14,INK);value.setGravity(Gravity.END|Gravity.CENTER_VERTICAL);
                k.flex(row,value);k.add(summary,row,14);
                progress(summary,cat.optDouble("ratio",0),categoryColor(cat.optString("key")),BG,6);
            }
            if(!str("extra").isEmpty())k.add(summary,label("已包含额外支出 "+str("extra"),13,MUTED,false),12);
            k.add(root,summary,12);
        }
        if(days.length()==0){
            empty("还没有行程","添加行程和预计费用后，可以在这里逐项核对。","day","去日程");
            return;
        }
        k.add(heading("逐项核对"),tag(num("closed")+" / "+num("total")+" 已结清",GREEN,MINT));
        for(int i=0;i<days.length();i++){
            JSONObject day=days.optJSONObject(i);
            LinearLayout group=k.card(),title=k.row();k.pad(group,14,7);title.setMinimumHeight(dp(46));
            k.flex(title,label(day.optString("label"),16,INK,true));
            k.add(title,label(day.optInt("count")+" 段",13,MUTED,false));k.gap(title,8);
            k.add(title,k.icon(day.optBoolean("open")?"chevronDown":"next",17,MUTED));
            k.tap(title,"tripBudgetDay:"+day.optInt("index"));k.add(group,title);
            JSONArray rows=array(day,"rows");
            for(int j=0;j<rows.length();j++){
                JSONObject a=rows.optJSONObject(j);String id=a.optString("id");
                boolean closed=a.optBoolean("closed");
                divider(group,0);
                LinearLayout row=k.row(),body=k.col(),actions=k.col();k.pad(row,0,10);
                k.add(body,label(a.optString("title"),15,INK,true));
                k.add(body,label(a.optString("detail"),13,a.optBoolean("over")?RED:MUTED,false),5);
                k.add(body,label(a.optString("status"),13,closed?GREEN:a.optBoolean("over")?RED:MUTED,false),4);
                k.flex(row,body);k.gap(row,6);
                k.add(actions,k.pill("记账",false,"bill:"+id));
                k.add(actions,k.pill(closed?"取消结清":"结清",!closed,"billClose:"+id),5);
                k.add(row,actions);k.add(group,row);
            }
            k.add(root,group,8);
        }
    }
    private void split(){
        JSONArray transfers=array(d,"transfers"),members=array(d,"members");
        LinearLayout top=k.card(),numbers=k.row();
        stat(numbers,str("common"),"共同支付",false);stat(numbers,str("net"),"个人垫付合计",false);
        k.add(top,numbers);
        k.add(top,label("共同支付视为已分摊。垫付款由全员均分，不足一分的尾差按名单顺序分配。",13,MUTED,false),10);
        k.add(root,top,10);heading("转账建议");
        LinearLayout suggestions=k.card();
        if(transfers.length()==0)
            k.add(suggestions,label(num("people")==1?"单人旅行无需转账":"目前无需转账",14,GREEN,true));
        else{
            for(int i=0;i<transfers.length();i++){
                JSONObject tx=transfers.optJSONObject(i);LinearLayout row=k.row();
                if(i>0)divider(suggestions,13);
                k.flex(row,label(tx.optString("label"),15,INK,true));k.gap(row,9);
                k.add(row,label(tx.optString("amount"),16,BLUE,true));k.add(suggestions,row);
            }
            k.add(suggestions,label("按全部实付一次结算，转账无需重复记账。",13,MUTED,false),12);
        }
        k.add(root,suggestions,4);
        k.add(heading("分摊明细"),tool("person","同行人","editTrip:"+str("id"),BLUE));
        LinearLayout box=k.card();
        for(int i=0;i<members.length();i++){
            JSONObject m=members.optJSONObject(i);LinearLayout row=k.row(),info=k.col();
            if(i>0)divider(box,13);
            k.add(info,label(m.optString("name"),15,INK,true));
            k.add(info,label(m.optString("detail"),13,MUTED,false),4);
            k.flex(row,info);k.gap(row,8);
            k.add(row,label(m.optString("status"),14,m.optBoolean("owes")?RED:GREEN,true));
            k.add(box,row);
        }
        k.add(root,box,4);
    }

    private void checks(){
        JSONArray items=array(d,"checks");int count=items.length(),checked=num("checked");
        LinearLayout box=k.card(),title=k.row();
        k.flex(title,clip(label(str("plan"),17,INK,true),2));
        k.add(title,tag(checked+" / "+count,GREEN,MINT));k.add(box,title);
        progress(box,(double)checked/Math.max(count,1),GREEN,MINT,14);
        String text=count==0?"还没列清单":count==checked?"已全部准备好":"还需准备 "+(count-checked)+" 项";
        k.add(box,label(text,13,MUTED,false),9);k.add(root,box);
        LinearLayout heading=heading("行前准备");history(heading);
        if(count==0){
            empty("准备好再出发","记下证件、行李和出发前要确认的事。","ckAdd","添加清单项");
            return;
        }
        LinearLayout list=k.card();k.pad(list,10,4);
        for(int i=0;i<count;i++){
            if(i>0)divider(list,0);
            JSONObject entry=items.optJSONObject(i);boolean done=entry.optBoolean("done");
            LinearLayout row=k.row(),toggle=k.row(),mark=k.row();
            row.setMinimumHeight(dp(58));toggle.setMinimumHeight(dp(54));k.pad(toggle,4,8);
            mark.setGravity(Gravity.CENTER);
            GradientDrawable circle=k.shape(done?GREEN:WHITE,14);
            if(!done)circle.setStroke(dp(2),0xFFB4C4D5);
            mark.setBackground(circle);
            if(done)k.add(mark,k.icon("check",15,WHITE));
            toggle.addView(mark,new LinearLayout.LayoutParams(dp(23),dp(23)));
            k.gap(toggle,11);TextView titleText=label(entry.optString("title"),15,done?MUTED:INK,false);
            if(done)titleText.setPaintFlags(titleText.getPaintFlags()|Paint.STRIKE_THRU_TEXT_FLAG);
            k.flex(toggle,titleText);k.tap(toggle,"ckToggle:"+i);
            toggle.setContentDescription((done?"已完成，点击取消 ":"未完成，点击完成 ")+entry.optString("title"));
            k.flex(row,toggle);
            k.add(row,iconButton("edit","编辑清单项","ckEdit:"+i,17,MUTED));
            k.add(row,iconButton("trash","删除清单项","ckRemove:"+i,17,MUTED));
            k.add(list,row);
        }
        k.add(root,list,5);
        if(count<500)k.add(root,k.btn("添加清单项","ckAdd",false),12);
    }
}
