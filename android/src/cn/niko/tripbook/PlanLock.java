package cn.niko.tripbook;

import android.app.Dialog;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;
import static cn.niko.tripbook.Kit.*;

/** Tapping a candidate only previews the ledger scope. The offline engine owns
 * the actual choice. Access is read from the account's current local link. */
final class PlanLock {
    private final Kit k;
    private final JSONArray plans;
    private final boolean locked,island,shared,legacy;
    private final String id;
    private final LinearLayout choices;
    private final TextView hint,apply;
    private final int current;
    private int selected;

    private static int active(JSONArray list){
        if(list!=null)for(int i=0;i<list.length();i++)if(list.optJSONObject(i).optBoolean("selected"))return i;
        return -1;
    }
    private static String trip(JSONObject data,boolean island){
        JSONObject source=island?data.optJSONObject("sharing"):data;
        return source==null?"":source.optString("id");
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
        boolean locked=data.optBoolean("locked"),common=data.optBoolean("sharedChoice");
        String title=plans.optJSONObject(current).optString("title"),other=data.optString("other");
        SyncManager sync=((MainActivity)k.ctx).sharing();
        LinearLayout strip=k.col(),row=k.row();
        k.bg(strip,SKY,14);k.pad(strip,11,0);
        row.setMinimumHeight(k.dp(46));k.add(row,k.icon(locked?"lock":"route",17,LINK));k.gap(row,7);
        TextView label=k.one((locked?"已锁定":"当前")+" · "+title,13,LINK,true),action=k.text("",13,LINK,true);
        k.flex(row,label);k.gap(row,6);k.add(row,action);k.gap(row,3);
        View arrow=k.icon("next",14,LINK);k.add(row,arrow);k.add(strip,row);
        if(!other.isEmpty()){
            k.add(strip,k.text(other,12,INK,false));k.gap(strip,11);
        }
        // Role changes need not increment the trip revision. Refresh alongside
        // SharingStrip and LedgerReview, even if the itinerary did not redraw.
        String id=trip(data,island);
        Runnable update=()->sync.dispatch(true,()->sync.planAccess(id),access->{
            if(!strip.isAttachedToWindow())return;
            boolean viewer="viewer".equals(access),linked=!"local".equals(access);
            boolean personal=locked&&linked&&!common;
            String state=!locked?"当前":personal?"本机锁定":linked?"同行锁定":"已锁定";
            String button=viewer?(personal?"解锁本机":"只读"):personal?"同步当前锁定":locked?"更换或解锁":"锁定方案";
            label.setText(state+" · "+title);
            action.setText(button);
            arrow.setVisibility(viewer&&!personal?View.GONE:View.VISIBLE);
            strip.setContentDescription(state+"，"+title+"。"+(other.isEmpty()?"":other+"。")+button);
        },e->{});
        strip.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener(){
            public void onViewAttachedToWindow(View v){sync.watch(update);update.run();}
            public void onViewDetachedFromWindow(View v){sync.unwatch(update);}
        });
        attach(k,strip,data,island,null);
        k.add(parent,strip,10);
    }

    /** The plan tabs use the same access check as the ledger action. */
    static void attach(Kit k,View target,JSONObject data,boolean island,String key){
        k.touch(target);
        target.setOnClickListener(v->{
            SyncManager sync=((MainActivity)k.ctx).sharing();
            sync.dispatch(true,()->sync.planAccess(trip(data,island)),access->{
                if(!v.isAttachedToWindow()||!v.hasWindowFocus())return;
                PlanLock picker=new PlanLock(k,data,island,access);
                if("viewer".equals(access)){
                    if(picker.legacy)picker.releasePersonal(v);
                    else Toast.makeText(k.ctx,"当前只读，方案由可编辑的同行人锁定。",Toast.LENGTH_SHORT).show();
                }else picker.open(v,key);
            },e->Toast.makeText(k.ctx,"暂时无法核对同行权限，请重试。",Toast.LENGTH_SHORT).show());
        });
    }

    private PlanLock(Kit kit,JSONObject data,boolean sea,String access){
        k=kit;island=sea;plans=data.optJSONArray("planChoices");id=trip(data,sea);
        locked=data.optBoolean("locked");current=active(plans);
        shared="shared".equals(access);
        legacy=locked&&!data.optBoolean("sharedChoice")&&!"local".equals(access);
        choices=k.col();hint=k.text("",13,INK,false);apply=k.btn("",null,true);
    }
    private void releasePersonal(View anchor){
        LinearLayout body=k.col();
        k.add(body,k.text("这套方案是以前在本机锁定的。解锁只影响自己，当前只读，不能更改同行人的锁定。",14,MUTED,false));
        apply.setText("解除本机锁定");
        present(anchor,"解锁本机方案",body,apply,this::unlock);
    }
    private void unlock(){k.act(island?"islandPlanUnlock":"planUnlock:"+id);}
    private void open(View anchor,String key){
        if(current<0||id.isEmpty())return;
        LinearLayout body=k.col();
        String intro=!shared?"本机总账和新支出按所选方案计算，各方案已有账目保留。":
            legacy?"原锁定仅在本机生效。确认后，同行人会在下次同步时跟随选择。":
            "同行人同步后会跟随锁定、更换和解锁。各方案已有账目保留。";
        k.add(body,k.text(intro,14,MUTED,false));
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
        LinearLayout buttons=k.col();
        k.add(buttons,apply);
        TextView release=legacy?k.btn("仅解除本机锁定",null,false):null;
        if(legacy)k.add(buttons,release,8);
        Dialog sheet=present(anchor,legacy?"同步出行方案":locked?"更换或解锁方案":"锁定出行方案",body,buttons,()->{
            if(locked&&!legacy&&selected==current)unlock();
            else k.act((island?"islandPlanLock:":"planLock:"+id+":")+plans.optJSONObject(selected).optString("key"));
        });
        if(legacy)release.setOnClickListener(v->{
            if(!sheet.isShowing()||!anchor.isAttachedToWindow())return;
            sheet.dismiss();unlock();
        });
    }
    private Dialog present(View anchor,String title,LinearLayout body,View footer,Runnable save){
        Dialog sheet=NativePanels.local(k,title,body,footer);
        k.touch(apply);apply.setOnClickListener(v->{
            if(!sheet.isShowing()||!anchor.isAttachedToWindow())return;
            sheet.dismiss();save.run();
        });
        View.OnAttachStateChangeListener guard=new View.OnAttachStateChangeListener(){
            public void onViewAttachedToWindow(View v){}
            public void onViewDetachedFromWindow(View v){sheet.dismiss();}
        };
        anchor.addOnAttachStateChangeListener(guard);
        sheet.setOnDismissListener(d->anchor.removeOnAttachStateChangeListener(guard));
        return sheet;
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
            String mark=i==current?(legacy?"本机锁定 · ":locked?"已锁定 · ":"当前 · "):"";
            k.add(details,k.text(mark+spending(i),13,MUTED,false),4);k.flex(row,details);
            if(chosen){k.gap(row,7);k.add(row,k.icon("check",21,BLUE));}
            row.setContentDescription(name+"，"+mark+spending(i));
        }
        if(selected!=current){
            hint.setText("这趟旅行计入总账的实付将从 "+spending(current)+" 改为 "+spending(selected)+"。");
            apply.setText(locked?"确认更换并锁定":"确认切换并锁定");
        }else if(legacy){
            hint.setText("按当前方案记账，已记支出不会移动。");
            apply.setText("同步当前锁定");
        }else if(locked){
            hint.setText(shared?"解锁将同步给同行人，之后可各自选择方案。":"解锁后保留当前选择，可以再次切换方案。");
            apply.setText("解锁当前方案");
        }else{
            hint.setText("锁定后，临时点到其他方案也不会直接切换。");
            apply.setText("锁定当前方案");
        }
    }
}
