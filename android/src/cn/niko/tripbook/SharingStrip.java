package cn.niko.tripbook;

import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONObject;
import static cn.niko.tripbook.Kit.*;

/** A narrow status strip in the current travel overview. No link metadata is
 * copied into a WebView snapshot or taken from another trip with the same name. */
final class SharingStrip extends LinearLayout {
    private final Kit k;
    private final SyncManager sync;
    private final ShareTarget target;
    private int request;
    private boolean queued;
    private final Runnable update=this::refresh;

    static void add(Kit kit,LinearLayout parent,JSONObject data){
        if(data==null||!(kit.ctx instanceof MainActivity))return;
        SyncManager sync=((MainActivity)kit.ctx).sharing();
        if(sync==null)return;
        kit.add(parent,new SharingStrip(kit,sync,new ShareTarget(data)),10);
    }
    private SharingStrip(Kit kit,SyncManager manager,ShareTarget item){
        super(kit.ctx);
        k=kit;sync=manager;target=item;
        setOrientation(HORIZONTAL);setGravity(android.view.Gravity.CENTER_VERTICAL);
        k.bg(this,WHITE,17);k.pad(this,12,6);
        setMinimumHeight(k.dp(56));
        k.add(this,k.text("同行共享",14,MUTED,true));
    }
    @Override protected void onAttachedToWindow(){
        super.onAttachedToWindow();
        sync.watch(update);
        refresh();
    }
    @Override protected void onDetachedFromWindow(){
        request++;
        sync.unwatch(update);
        super.onDetachedFromWindow();
    }
    private void refresh(){
        if(!isAttachedToWindow())return;
        int pass=++request;
        sync.submit(()->{
            org.json.JSONObject link=target.match(sync.links.list());
            ShareTarget.Action mode=link!=null&&(sync.account.foreign(link)||sync.account.unbound(link))?
                ShareTarget.Action.MANAGE:ShareTarget.action(link);
            return mode==ShareTarget.Action.CREATE&&sync.links.pending().contains(target.id)?null:mode;
        },mode->{
            if(pass!=request||!isAttachedToWindow())return;
            queued=mode==null;
            drawActions(queued?ShareTarget.Action.CREATE:mode);
        },error->{
            if(pass!=request||!isAttachedToWindow())return;
            removeAllViews();
            k.flex(this,k.one("暂时无法读取共享状态",13,MUTED,false));
            TextView retry=k.btn("重试",null,false);k.touch(retry);
            retry.setOnClickListener(v->refresh());k.add(this,retry);
        });
    }
    private void drawActions(ShareTarget.Action mode){
        removeAllViews();
        boolean owner=mode==ShareTarget.Action.INVITE;
        boolean create=mode==ShareTarget.Action.CREATE;
        boolean issue=mode==ShareTarget.Action.CONFLICT||mode==ShareTarget.Action.REVOKED;
        int tint=issue?RED:create?BLUE:GREEN;
        LinearLayout lead=k.row();
        k.add(lead,k.icon("companions",21,tint));k.gap(lead,7);
        String title=queued?"等待云同步":owner?"管理共享":create?"与旅伴同行":mode==ShareTarget.Action.CONFLICT?"待核对修改":issue?"授权已失效":
                mode==ShareTarget.Action.VIEWER?"只读 · 编辑仅本机":"我加入的旅行";
        k.flex(lead,k.one(title,14,owner?BLUE:INK,true));
        if(owner){
            k.add(lead,k.icon("next",15,BLUE));k.touch(lead);lead.setMinimumHeight(k.dp(44));
            lead.setOnClickListener(v->sync.panel.openTrip(target,ShareTarget.Action.MANAGE));
        }
        k.flex(this,lead);k.gap(this,8);
        TextView action=k.btn(queued?"仅存本机":mode.label,null,false);k.touch(action);
        action.setTextColor(tint);k.bg(action,issue?0xffffede3:create?SKY:0xffe1f6ee,14);
        action.setOnClickListener(v->{
            if(!queued){sync.panel.openTrip(target,mode);return;}
            sync.submit(()->{
                sync.links.drop(target.id);
                return target.match(sync.links.list())==null;
            },local->{
                android.widget.Toast.makeText(k.ctx,local?"已取消等待，仅保存本机。":"刚刚完成云同步，请在共享管理中核对。",android.widget.Toast.LENGTH_SHORT).show();
                refresh();
            },error->refresh());
        });
        k.add(this,action);
    }
}
