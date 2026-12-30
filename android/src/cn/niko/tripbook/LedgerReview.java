package cn.niko.tripbook;

import java.util.Date;
import java.util.Locale;
import java.text.SimpleDateFormat;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import static cn.niko.tripbook.Kit.*;

/** The same offline entry on the regular and Nan'ao ledger. Never infer a
 * successful server update from network availability or from the UI totals. */
final class LedgerReview extends LinearLayout {
    private static final String[] TABS={"duplicates","history","trash"};
    private static final String[] NAMES={"重复核对","修改历史","回收站"};
    private static final String[] EMPTY={"没有发现疑似重复消费","还没有记录，之后的修改会出现在这里","还没有可恢复的账目"};
    private static final String[] HINTS={
        "同一方案内，日期、类别或项目以及金额相同的账目可能重复。所有记录都保留，请核对后在账本中修改。",
        "包含各方案最近的修改，按设备记录时间排列。这里的名称来自各自设备的展示昵称。",
        "可恢复近期删除的账目，恢复后重新计入原方案。请先核对是否已另记一笔。"
    };
    private final Kit k;
    private final SyncManager sync;
    private final ShareTarget target;
    private int generation;
    private final Runnable update=this::refresh;

    static void add(Kit k,LinearLayout root,JSONObject row){
        if(row==null||!(k.ctx instanceof MainActivity))return;
        SyncManager sync=((MainActivity)k.ctx).sharing();
        if(sync!=null)k.add(root,new LedgerReview(k,sync,new ShareTarget(row)),9);
    }
    private LedgerReview(Kit k,SyncManager sync,ShareTarget target){
        super(k.ctx);this.k=k;this.sync=sync;this.target=target;
        setOrientation(VERTICAL);
        k.bg(this,WHITE,16);k.pad(this,12,9);
        k.add(this,k.text("正在读取本机账本…",13,MUTED,false));
    }
    @Override protected void onAttachedToWindow(){
        super.onAttachedToWindow();
        sync.watch(update);refresh();
    }
    @Override protected void onDetachedFromWindow(){
        generation++;sync.unwatch(update);
        super.onDetachedFromWindow();
    }
    private void refresh(){
        if(!isAttachedToWindow())return;
        int pass=++generation;
        sync.dispatch(true,()->sync.review(target),data->{
            if(pass!=generation||!isAttachedToWindow())return;
            removeAllViews();
            LinearLayout status=k.row();
            boolean attention=data.optBoolean("attention");
            k.flex(status,k.text(data.optString("status"),13,attention?RED:GREEN,true));
            if(data.optBoolean("linked")){
                TextView manage=k.pill("同步管理",false,null);
                k.touch(manage);manage.setOnClickListener(v->sync.panel.openTrip(target,ShareTarget.Action.MANAGE));
                k.add(status,manage);
            }
            k.add(this,status);
            int matches=data.optJSONArray("duplicates").length();
            if(matches>0){
                TextView alert=button("疑似重复消费 · "+matches+" 组，点此核对",0);
                alert.setTextColor(RED);k.bg(alert,0xfffff0e9,12);k.add(this,alert,6);
            }
            LinearLayout tools=k.row();
            k.flex(tools,button(NAMES[1]+" · "+data.optJSONArray("history").length(),1));
            k.gap(tools,8);k.flex(tools,button(NAMES[2]+" · "+data.optJSONArray("trash").length(),2));
            k.add(this,tools,7);
        },error->{
            if(pass!=generation||!isAttachedToWindow())return;
            removeAllViews();
            TextView retry=k.btn("重新读取修改历史和回收站",null,false);k.touch(retry);
            retry.setOnClickListener(v->refresh());k.add(this,retry);
        });
    }
    private TextView button(String name,int tab){
        TextView b=k.btn(name,null,false);k.touch(b);
        b.setOnClickListener(v->sync.panel.openReview(target,tab));
        return b;
    }

    /** Reuse the native protected dialog, including its foreground lock and
     * operation guard. Only restore reads fresh data again and writes SQLite. */
    static final class Panel {
        private static final int PAGE=12;
        private final ShareTarget target;
        private final SyncManager sync;
        private final SyncPanel ui;
        private final LinearLayout body;
        private final Kit k;
        private JSONObject data;

        Panel(ShareTarget target,SyncManager sync,SyncPanel ui,LinearLayout body){
            this.target=target;this.sync=sync;this.ui=ui;this.body=body;k=ui.k;
        }
        void start(int tab){
            ui.section(NAMES[tab],true);
            ui.task("正在核对本机记录…",()->sync.review(target),report->{data=report;draw(tab,0);});
        }
        private void draw(int tab,int start){
            ui.section(NAMES[tab],true);
            LinearLayout tabs=k.row();k.add(body,tabs);
            for(int i=0;i<NAMES.length;i++){
                int pos=i;
                if(i>0)k.gap(tabs,5);
                TextView b=ui.button(NAMES[i],i==tab,()->draw(pos,0));b.setTextSize(13);k.pad(b,4,11);
                b.setSelected(i==tab);k.flex(tabs,b);
            }
            LinearLayout intro=k.card();
            k.add(intro,k.text(data.optString("status"),14,data.optBoolean("attention")?RED:GREEN,true));
            ui.note(intro,HINTS[tab]);k.add(body,intro,10);
            JSONArray records=data.optJSONArray(TABS[tab]);
            int end=Math.min(records.length(),start+PAGE);
            if(records.length()==0)k.add(body,k.text(EMPTY[tab],15,INK,true),24);
            SimpleDateFormat date=new SimpleDateFormat("yyyy-MM-dd HH:mm",Locale.CHINA);
            for(int i=start;i<end;i++){
                JSONObject row=records.optJSONObject(i);
                LinearLayout card=k.card();k.add(body,card,9);
                if(tab==1){
                    k.add(card,k.text(row.optString("text"),15,INK,true));
                    ui.note(card,row.optString("who")+" · "+date.format(new Date(row.optLong("at"))));
                }else{
                    k.add(card,k.text(row.optString("title"),15,INK,true));
                    ui.note(card,row.optString("detail"));
                    if(tab==2)k.add(card,ui.button("恢复这笔账",false,()->restore(row)),9);
                }
            }
            if(records.length()>PAGE){
                LinearLayout pages=k.row();k.add(body,pages,12);
                if(start>0)k.flex(pages,ui.button("上一页",false,()->draw(tab,start-PAGE)));
                k.gap(pages,8);k.add(pages,k.text((start+1)+"–"+end+" / "+records.length(),13,MUTED,true));k.gap(pages,8);
                if(end<records.length())k.flex(pages,ui.button("下一页",false,()->draw(tab,end)));
            }
        }
        private void restore(JSONObject row){
            String detail=row.optString("title")+"\n"+row.optString("detail")+"\n\n"+
                (data.optBoolean("viewer")?"当前为只读，恢复的账目仅在本机保留。":"恢复到原方案并重新计算花费。");
            ui.confirm("恢复这笔账？",detail,"确认恢复",()->ui.task("正在恢复账目…",()->{
                sync.engine("",false).call("recover",target.id,row.getString("key"));
                return true;
            },ok->{
                ui.close();
                android.widget.Toast.makeText(k.ctx,"账目已恢复到原方案。",android.widget.Toast.LENGTH_SHORT).show();
            }));
        }
    }
}
