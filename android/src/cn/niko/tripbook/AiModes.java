package cn.niko.tripbook;

import android.content.SharedPreferences;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import static cn.niko.tripbook.Kit.*;

/** Account-scoped controls. Taps only update the chips, never rebuild a draft or dismiss the IME. */
final class AiModes extends LinearLayout implements SharedPreferences.OnSharedPreferenceChangeListener {
    private final Kit k;
    private final AiAccess access;
    private final Chip thought,web;
    private final TextView note;

    AiModes(Kit kit,boolean explain){
        super(kit.ctx);
        k=kit;access=((MainActivity)k.ctx).aiAccess();
        setOrientation(VERTICAL);
        LinearLayout row=k.row();k.add(this,row);
        thought=new Chip("深度思考","think",true);
        web=new Chip("联网搜索","web",false);
        k.flex(row,thought);k.gap(row,8);k.flex(row,web);
        note=explain?k.text("",13,MUTED,false):null;
        if(note!=null)k.add(this,note,8);
        refresh();
    }
    @Override protected void onAttachedToWindow(){
        super.onAttachedToWindow();access.observeModes(this,true);refresh();
    }
    @Override protected void onDetachedFromWindow(){
        access.observeModes(this,false);super.onDetachedFromWindow();
    }
    @Override public void onSharedPreferenceChanged(SharedPreferences prefs,String key){
        if(key==null||key.equals("webSearch")||key.equals("thinking"))refresh();
    }
    private void refresh(){
        boolean deep=access.thinking(),online=access.webSearch();
        thought.active(deep);web.active(online);
        if(note!=null){
            note.setText(online?(deep?"先由 Flash 查资料，再深入规划。耗时和用量可能增加。":"先由 Flash 查询地点和日期，可能增加用量。"):
                deep?"深度思考可能增加耗时和用量。":"");
            note.setVisibility(deep||online?VISIBLE:GONE);
        }
    }
    void busy(boolean busy){
        thought.setEnabled(!busy);web.setEnabled(!busy);setAlpha(busy?.6f:1f);
    }
    private final class Chip extends LinearLayout {
        private final TextView title;
        private final android.widget.ImageView icon;
        Chip(String label,String name,boolean deep){
            super(k.ctx);
            setGravity(Gravity.CENTER);setMinimumHeight(k.dp(44));k.pad(this,5,6);
            setContentDescription(label);setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
            icon=k.icon(name,17,MUTED);addView(icon,k.dp(17),k.dp(17));k.gap(this,5);
            title=k.text(label,13,MUTED,true);title.setGravity(Gravity.CENTER);
            title.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);k.add(this,title);
            k.touch(this);
            setOnClickListener(v->{
                boolean ok=deep?access.setThinking(!access.thinking()):access.setWebSearch(!access.webSearch());
                if(!ok)Toast.makeText(k.ctx,"未能保存设置，请重试",Toast.LENGTH_SHORT).show();
                refresh();
            });
        }
        void active(boolean on){
            if(getBackground()!=null&&isSelected()==on)return;
            int ink=on?0xff1055c3:0xff3d506c;
            GradientDrawable chip=k.shape(on?0xffe5f0ff:WHITE,24);
            chip.setStroke(k.dp(1),on?0xff94bcfa:0xffcfdae8);
            setBackground(new android.graphics.drawable.InsetDrawable(chip,0,k.dp(4),0,k.dp(4)));
            setSelected(on);title.setTextColor(ink);icon.setColorFilter(ink);
        }
        @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info){
            super.onInitializeAccessibilityNodeInfo(info);
            info.setClassName("android.widget.Switch");info.setCheckable(true);info.setChecked(isSelected());
        }
    }
}
