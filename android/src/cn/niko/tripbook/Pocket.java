package cn.niko.tripbook;

import android.app.Activity;
import android.graphics.*;
import android.util.*;
import android.view.*;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;
import android.widget.*;
import org.json.*;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.concurrent.*;
import static cn.niko.tripbook.Kit.*;

/** Android owns the screen hierarchy. The offline engine publishes tab-specific view models. */
final class Pocket {
    private final Activity ctx;
    private final Kit k;
    private final WebView web;
    private final LinearLayout root;
    private final FrameLayout body;
    private final Deck deck;
    private final LinearLayout bar,nav;
    private final HashMap<String,Integer> positions=new HashMap<>();
    private String lastKey="",lastData="";
    private volatile boolean modal,dead;
    private volatile int localEditors;
    private final NativePanels panels;
    private volatile Chat chat;
    boolean ledgerOpen(String id){
        if(state==null||!syncReady())return false;
        if(lastKey.startsWith("ledger/"))return id.equals(state.optString("id"));
        JSONObject island=state.optJSONObject("sharing");
        return lastKey.startsWith("islandBudget/")&&island!=null&&id.equals(island.optString("id"));
    }
    boolean syncReady(){return !dead&&!modal&&localEditors==0&&(chat==null||!chat.visible());}
    // Local sheets (including Nan'ao expenses and plan choices) do not open
    // WebView dialogs. Guard them explicitly during a foreground sync.
    void guardLocalEditor(View body){
        body.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener(){
            public void onViewAttachedToWindow(View v){localEditors++;}
            public void onViewDetachedFromWindow(View v){localEditors--;}
        });
    }
    JSONArray inviteRows(){
        if(state==null||!(lastKey.equals("home")||lastKey.startsWith("home/")||
                lastKey.equals("files")||lastKey.equals("totals")))return null;
        return state.optJSONArray("rows");
    }
    boolean chatBack(){return chat!=null&&chat.back();}
    private int photoVersion;
    private int generation;
    private final ExecutorService decoder=Executors.newSingleThreadExecutor();
    private final LruCache<String,Bitmap> cache=new LruCache<String,Bitmap>(20*1024*1024){
        @Override protected int sizeOf(String key,Bitmap b){return b.getAllocationByteCount();}
    };
    private final HashMap<String,ArrayList<ImageView>> pending=new HashMap<>();
    private JSONObject state;

    Pocket(Activity ctx,FrameLayout frame,WebView w){
        this.ctx=ctx;web=w;k=new Kit(ctx,this);deck=new Deck(k);panels=new NativePanels(k);
        root=k.col();root.setBackgroundColor(BG);root.setVisibility(View.GONE);
        bar=k.row();nav=k.row();body=new FrameLayout(ctx);
        bar.setPadding(k.dp(9),0,k.dp(9),0);nav.setBackgroundColor(WHITE);nav.setElevation(k.dp(4));
        bar.setMinimumHeight(k.dp(54));root.addView(bar,MATCH,WRAP);
        root.addView(body,new LinearLayout.LayoutParams(MATCH,0,1));
        nav.setMinimumHeight(k.dp(66));root.addView(nav,MATCH,WRAP);
        frame.addView(root,MATCH,MATCH);
    }
    private static String quote(String s){return JSONObject.quote(s).replace("\u2028","\\u2028").replace("\u2029","\\u2029");}
    void command(String action,JSONObject data){
        if(dead||action==null||action.isEmpty())return;
        if(action.equals("chat")){if(chat==null)chat=new Chat(k,web,(FrameLayout)root.getParent());chat.open(data==null?"":data.optString("draft"));return;}
        if(action.equals("scanInvite")){((MainActivity)ctx).scanInvite();return;}
        if(action.equals("account")||action.startsWith("account:")){
            ((MainActivity)ctx).sharing().panel.openAccount(state.optJSONArray("rows"),action.length()>8?action.substring(8):"");return;
        }
        if(action.equals("sync")){((MainActivity)ctx).showSync(state.optJSONArray("rows"));return;}
        if(action.equals("new")){NewTravel.show(k);return;}
        if(action.equals("ledgerTools")||action.equals("quick")||action.equals("search")||action.startsWith("more:")){
            deck.menu(action,state);return;
        }
        String payload=quote(data!=null?data.toString():"{}");
        boolean planChoice=action.startsWith("planLock:")||action.startsWith("planUnlock:")||
                action.startsWith("islandPlanLock:")||action.equals("islandPlanUnlock");
        web.evaluateJavascript("window.mobileAction && window.mobileAction("+quote(action)+",JSON.parse("+payload+"))",result->{
            if(!dead&&planChoice)((MainActivity)ctx).sharing().planChanged();
        });
    }
    void aiSourceChanged(){
        if(dead)return;
        if(chat!=null&&chat.visible()){chat.sourceChanged();return;}
        refreshProfile();
    }
    void refreshProfile(){
        if(dead||!"files".equals(lastKey))return;
        lastData="";
        web.evaluateJavascript("window.refreshApp&&window.refreshApp()",null);
    }
    private void clearKeyboard(){
        View v=ctx.getCurrentFocus();
        if(v==null)return;
        InputMethodManager manager=(InputMethodManager)ctx.getSystemService(Activity.INPUT_METHOD_SERVICE);
        if(manager!=null)manager.hideSoftInputFromWindow(v.getWindowToken(),0);
        v.clearFocus();
    }
    private View snackbar;
    private void dismissNotice(){
        if(snackbar!=null&&snackbar.getParent()!=null)((ViewGroup)snackbar.getParent()).removeView(snackbar);
        snackbar=null;
    }
    void showUndo(String message){
        dismissNotice();
        LinearLayout bubble=k.row();k.bg(bubble,INK,15);k.pad(bubble,14,3);bubble.setElevation(k.dp(4));
        k.flex(bubble,k.text(message,14,WHITE,false));
        TextView undo=k.text("撤销",14,0xff97c7ff,true);k.pad(undo,12,11);k.touch(undo);
        undo.setOnClickListener(v->{dismissNotice();k.act("is:undo");});k.add(bubble,undo);
        FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(MATCH,WRAP,Gravity.BOTTOM);
        lp.setMargins(k.dp(14),0,k.dp(14),k.dp(72));
        snackbar=bubble;((FrameLayout)root.getParent()).addView(bubble,lp);
        bubble.postDelayed(()->{if(snackbar==bubble)dismissNotice();},4000);
    }
    void pageStart(){
        if(chat!=null)chat.close();
        dismissNotice();
        generation++;pending.clear();lastData="";modal=false;panels.close();
        root.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
    }
    void close(){if(chat!=null)chat.destroy();panels.close();dead=true;generation++;pending.clear();cache.evictAll();decoder.shutdownNow();}
    void resize(){panels.resize();}
    private View recovery(){
        LinearLayout card=k.card();
        k.add(card,k.text("暂时无法显示旅行",19,INK,true));
        k.add(card,k.text("本机记录不会被清除。可以重新打开旅行库，或核对已有备份。",14,MUTED,false),9);
        TextView retry=k.btn("返回旅行库",null,true);
        retry.setOnClickListener(v->web.loadUrl(((MainActivity)ctx).homeUrl()));
        k.add(card,retry,18);
        if(String.valueOf(web.getUrl()).contains("/index.html"))k.add(card,k.btn("从备份恢复","restore",false),9);
        return card;
    }
    private void fallback(){
        panels.close();lastData="";bar.removeAllViews();nav.removeAllViews();
        nav.setVisibility(View.GONE);root.setVisibility(View.VISIBLE);
        body.removeAllViews();body.addView(recovery(),MATCH,WRAP);
    }
    void render(String value){
        if(dead)return;
        try{
            JSONObject snap=new JSONObject(value);
            String page=snap.getString("name");
            if("fallback".equals(page)){fallback();return;}
            String key=snap.getString("key");
            boolean changed=!lastKey.equals(key);
            JSONObject d=snap.getJSONObject("data");
            JSONObject panel=snap.optJSONObject("panel");
            boolean dialog=panel!=null;
            String serialized=d.toString();
            boolean rebuild=changed||!lastData.equals(serialized);
            if(changed||dialog)dismissNotice();
            if(changed||dialog!=modal)clearKeyboard();
            root.setVisibility(View.VISIBLE);
            if(rebuild){
                if(body.getChildCount()>0&&!lastKey.isEmpty())positions.put(lastKey,body.getChildAt(0).getScrollY());
                bar.removeAllViews();nav.removeAllViews();body.removeAllViews();
                state=d;lastKey=key;lastData=serialized;
                header(page,d);navigation(page,d);
                {
                    View content;
                    if(page.equals("recovery")){content=recovery();nav.setVisibility(View.GONE);}
                    else if(d.optBoolean("advanced"))content=AdvancedSchedule.build(k,d.getJSONObject("detail"));
                    else if(page.equals("islandReturn"))content=IslandReturn.build(k,d.getJSONObject("detail"));
                    else if(page.equals("islandBudget"))content=IslandLedger.build(k,d);
                    else if(page.equals("islandChecklist"))content=IslandChecklist.build(k,d.getJSONObject("detail"));
                    else if(page.startsWith("island"))content=IslandScreens.build(k,page,d);
                    else if(page.equals("ai"))content=PlannerScreens.build(k,page,d);
                    else if(page.equals("home")||page.equals("totals")||page.equals("files"))content=deck.build(page,d);
                    else content=TripScreens.build(k,page,d);
                    ScrollView scroll=new ScrollView(ctx);
                    scroll.setVerticalScrollBarEnabled(false);scroll.setOverScrollMode(View.OVER_SCROLL_IF_CONTENT_SCROLLS);
                    scroll.setClipToPadding(false);scroll.setFillViewport(true);
                    LinearLayout inner=k.col();inner.setPadding(k.dp(16),k.dp(7),k.dp(16),k.dp(25));
                    k.add(inner,content);scroll.addView(inner,MATCH,WRAP);
                    body.addView(scroll,MATCH,MATCH);
                    int offset=changed&&(!page.equals("home")&&!page.equals("totals")&&!page.equals("files"))?0:positions.getOrDefault(key,0);
                    if(offset>0)scroll.post(()->scroll.scrollTo(0,offset));
                    if(changed){
                        scroll.setAlpha(.55f);scroll.setTranslationY(k.dp(7));
                        scroll.animate().alpha(1).translationY(0).setDuration(175).start();
                    }
                }
            }
            if(panel!=null)photoVersion=panel.optInt("photoRevision");
            panels.render(panel);modal=dialog;
        }catch(Exception e){
            Log.e("Tripbook","Cannot create native view: "+e.getClass().getSimpleName());
            fallback();
        }
    }
    private void tool(String name,String title,String action){k.add(bar,k.tool(name,title,action));}
    private void header(String page,JSONObject d){
        String title=d.optString("title");
        boolean main=page.equals("home")||page.equals("totals")||page.equals("files");
        boolean sea=page.startsWith("island");
        if(main){
            k.gap(bar,8);
            if(page.equals("home")){
                ImageView logo=k.icon("sunrise",24,BLUE);
                bar.addView(logo,k.dp(24),k.dp(24));k.gap(bar,8);title=d.optBoolean("archive")?"已归档":"旅行手记";
            }else title=page.equals("files")?"我的":"旅行总账";
        }else{
            tool("back","返回","sysBack");
            if(sea){
                switch(page){
                    case "island":title="汕头 · 南澳岛";break;
                    case "islandDay":title="第 "+d.optInt("day")+" 天  ·  "+(d.optBoolean("compact")?"编排行程":"方案 "+d.optString("active"));break;
                    case "islandBudget":title="旅行账本";break;
                    case "islandReturn":title=d.optBoolean("advanced")?"返程编排":"返程安排";break;
                    default:title="出行清单";
                }
            }else if("ledger".equals(page))title="旅行账本";
            else if("checks".equals(page))title="出行清单";
            else if("day".equals(page))title="每日行程";
        }
        TextView heading=k.one(title,main?21:18,INK,true);
        k.flex(bar,heading);
        if(sea||page.matches("overview|day|checks|ledger"))tool("spark","AI 旅行助手","chat");
        switch(page){
            case "home":
                LinearLayout scan=k.row();
                android.content.res.Configuration config=ctx.getResources().getConfiguration();
                if(config.screenWidthDp>=360&&config.fontScale<=1.1f){
                    k.bg(scan,SKY,16);k.pad(scan,10,7);
                    k.add(scan,k.icon("scan",18,BLUE));k.gap(scan,5);
                    k.add(scan,k.one("扫一扫",13,LINK,true));
                }else{
                    scan.addView(k.icon("scan",22,BLUE),k.dp(22),k.dp(22));
                }
                FrameLayout scanHit=new FrameLayout(ctx);
                scanHit.setMinimumWidth(k.dp(44));scanHit.setMinimumHeight(k.dp(44));scanHit.setContentDescription("扫一扫加入旅行");
                scanHit.addView(scan,new FrameLayout.LayoutParams(WRAP,WRAP,Gravity.CENTER));
                k.tap(scanHit,"scanInvite");k.add(bar,scanHit);
                tool("search","搜索旅行","search");
                tool(d.optBoolean("archive")?"trips":"archive",d.optBoolean("archive")?"返回旅行库":"已归档",d.optBoolean("archive")?"active":"archived");
                break;
            case "totals":tool("search","查找旅行账本","search");break;
            case "files":tool("info","关于旅行手记","about");break;
            case "ai":if(!d.optString("stage").equals("busy"))tool("settings","DeepSeek 设置","aiSetup");break;
            case "overview":tool("export","导出攻略","export:"+d.optString("id"));tool("edit","编辑旅行","editTrip:"+d.optString("id"));break;
            case "day":tool("settings","当天设置","daySetup");tool("add","新增行程","add");break;
            case "ledger":tool("export","导出明细","billCSV");tool("add","记一笔","bill");break;
            case "checks":tool("add","加一项","ckAdd");break;
            case "islandReturn":if(d.optBoolean("advanced")){tool("check","结束编排","sysBack");tool("add","新增返程段","ret:add");}else{tool("edit","返程编排","is:advanced");tool("list","清单","is:check");}break;
            case "islandDay":tool(d.optBoolean("compact")?"book":"edit","切换编排模式","is:view");tool("add","增加安排","is:add");break;
            case "islandBudget":tool("export","导出账本 CSV","il:csv");tool("list","清单","is:check");break;
            case "islandChecklist":tool("export","备份与恢复","is:backup");break;
            case "island":tool("list","出行清单","is:check");tool("export","备份与导出","is:backup");break;
            default:if(sea){tool("list","清单","is:check");tool("export","备份与导出","is:backup");}
        }
    }
    private void navigation(String page,JSONObject d){
        nav.setVisibility(View.VISIBLE);
        if(page.startsWith("island")){
            int day=d.optInt("day");
            tab("home","总览","is:top",page.equals("island"));
            tab("sunrise","第一天","is:day1",day==1);
            tab("compass","第二天","is:day2",day==2);
            tab("train","返程","is:return",page.equals("islandReturn"));
            tab("wallet","账本","is:budget",page.equals("islandBudget"));return;
        }
        if(page.equals("ai")&&(!d.optString("stage").equals("form")||d.optInt("step")!=0)){
            nav.setVisibility(View.GONE);return;
        }
        if(page.equals("home")||page.equals("totals")||page.equals("files")||page.equals("ai")){
            tab("trips","旅行","home",page.equals("home"));
            tab("spark","AI 助手","chat",page.equals("ai"));
            FrameLayout box=new FrameLayout(ctx);
            ImageView add=k.icon("add",25,WHITE);
            android.graphics.drawable.GradientDrawable disc=k.ocean();
            disc.setCornerRadius(k.dp(17));add.setBackground(disc);k.pad(add,10);add.setElevation(k.dp(2));
            box.addView(add,new FrameLayout.LayoutParams(k.dp(45),k.dp(45),Gravity.CENTER));
            box.setContentDescription("添加旅行");k.tap(box,"quick");
            nav.addView(box,new LinearLayout.LayoutParams(0,MATCH,1));
            tab("wallet","总账","totals",page.equals("totals"));
            tab("person","我的","files",page.equals("files"));
        }else{
            tab("home","总览","overview",page.equals("overview"));
            tab("calendar","日程","day",page.equals("day"));
            tab("wallet","账本","ledger",page.equals("ledger"));
            tab("list","清单","checks",page.equals("checks"));
        }
    }
    private void tab(String icon,String label,String act,boolean selected){
        LinearLayout item=k.col();item.setGravity(Gravity.CENTER);
        int c=selected?BLUE:MUTED;
        k.pad(item,1,7);
        FrameLayout mark=new FrameLayout(ctx);
        if(selected)k.bg(mark,SKY,15);
        mark.addView(k.icon(icon,21,c),new FrameLayout.LayoutParams(k.dp(21),k.dp(21),Gravity.CENTER));
        item.addView(mark,k.dp(46),k.dp(29));k.gap(item,3);
        TextView text=k.one(label,12,c,selected);
        text.setGravity(Gravity.CENTER);k.add(item,text);
        item.setSelected(selected);item.setContentDescription(label);
        if(selected){
            item.setTooltipText("回到顶部");
            k.touch(item);item.setOnClickListener(v->{
                View child=body.getChildAt(0);
                if(child instanceof ScrollView)((ScrollView)child).smoothScrollTo(0,0);
            });
        }else k.tap(item,act);
        nav.addView(item,new LinearLayout.LayoutParams(0,MATCH,1));
    }
    void image(ImageView target,String id){
        if(id==null||id.isEmpty())return;
        boolean custom=id.startsWith("cover:")||id.startsWith("item:");
        String key=custom?id+"@"+(state==null?"":state.optString("id")+":"+state.optString("modified")):id;
        if(id.startsWith("modal:"))key=generation+":"+id+":"+photoVersion;
        if(id.startsWith("cover:")&&state!=null&&state.has("rows")){
            JSONArray rows=state.optJSONArray("rows");
            for(int i=0;i<rows.length();i++){
                JSONObject t=rows.optJSONObject(i);
                if(id.equals("cover:"+t.optString("id"))){key=id+"@"+t.optString("modified");break;}
            }
        }
        Bitmap cached=cache.get(key);
        if(cached!=null){target.setImageBitmap(cached);return;}
        if(pending.containsKey(key)){pending.get(key).add(target);return;}
        ArrayList<ImageView> waiting=new ArrayList<>();waiting.add(target);pending.put(key,waiting);
        final String ref=key;int token=generation;
        web.evaluateJavascript("window.mobilePhoto&&window.mobilePhoto("+quote(id)+")",res->{
            if(dead||generation!=token)return;
            decoder.execute(()->{
                Bitmap photo=decode(res);
                ctx.runOnUiThread(()->{
                    if(dead||token!=generation)return;
                    pending.remove(ref);
                    if(photo==null)return;
                    cache.put(ref,photo);
                    for(ImageView v:waiting)v.setImageBitmap(photo);
                });
            });
        });
    }
    private static Bitmap decode(String json){
        try{
            if(json==null||json.length()>21000000)return null;
            Object raw=new JSONTokener(json).nextValue();
            if(!(raw instanceof String)||!((String)raw).startsWith("data:image/"))return null;
            String str=(String)raw;
            byte[] bytes=Base64.decode(str.substring(str.indexOf(',')+1),Base64.DEFAULT);
            BitmapFactory.Options op=new BitmapFactory.Options();op.inJustDecodeBounds=true;
            BitmapFactory.decodeByteArray(bytes,0,bytes.length,op);
            if(op.outWidth<1||op.outHeight<1)return null;
            op.inJustDecodeBounds=false;op.inSampleSize=1;
            while(Math.max(op.outWidth,op.outHeight)/op.inSampleSize>1500)op.inSampleSize*=2;
            return BitmapFactory.decodeByteArray(bytes,0,bytes.length,op);
        }catch(Exception e){return null;}
    }
}
