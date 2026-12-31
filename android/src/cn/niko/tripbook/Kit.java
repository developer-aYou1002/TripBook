package cn.niko.tripbook;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.*;
import android.text.TextUtils;
import android.view.*;
import android.widget.*;
import org.json.JSONObject;

final class Kit {
    static final int BLUE=0xff1764ef, LINK=0xff1557c0, INK=0xff132e42, MUTED=0xff576b82, BG=0xfff5f7f9, WHITE=Color.WHITE,
        SKY=0xffe8f1ff, ORANGE=0xffcd6037, RED=0xffae392e, GREEN=0xff08795b, LINE=0xffe3e9f0;
    static final int MATCH=-1, WRAP=-2;
    final Activity ctx;
    private final Pocket app;
    Kit(Activity a,Pocket app){ctx=a;this.app=app;}
    int dp(int n){return Math.round(ctx.getResources().getDisplayMetrics().density*n);}
    LinearLayout col(){LinearLayout l=new LinearLayout(ctx);l.setOrientation(LinearLayout.VERTICAL);return l;}
    LinearLayout row(){LinearLayout l=new LinearLayout(ctx);l.setGravity(Gravity.CENTER_VERTICAL);l.setBaselineAligned(false);return l;}
    LinearLayout card(){
        LinearLayout l=col();
        GradientDrawable d=shape(WHITE,19);
        d.setStroke(Math.max(1,dp(1)/2),LINE);
        l.setBackground(d);pad(l,15);return l;
    }
    GradientDrawable ocean(){
        GradientDrawable d=new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{INK,0xff164276,0xff1354a4});
        d.setCornerRadius(dp(20));return d;
    }
    void pad(View v,int n){pad(v,n,n);}
    void pad(View v,int x,int y){v.setPadding(dp(x),dp(y),dp(x),dp(y));}
    GradientDrawable shape(int color,int radius){
        GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(radius));return d;
    }
    void bg(View v,int color,int radius){v.setBackground(shape(color,radius));}
    void add(LinearLayout p,View v){add(p,v,0);}
    void add(LinearLayout p,View v,int topDp){
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(p.getOrientation()==LinearLayout.VERTICAL?MATCH:WRAP,WRAP);
        lp.topMargin=dp(topDp);p.addView(v,lp);
    }
    void flex(LinearLayout p,View v){p.addView(v,new LinearLayout.LayoutParams(0,WRAP,1));}
    void gap(LinearLayout p,int n){
        boolean vert=p.getOrientation()==LinearLayout.VERTICAL;
        p.addView(new Space(ctx),vert?1:dp(n),vert?dp(n):1);
    }
    TextView text(String value,int sp,int color,boolean bold){
        TextView t=new TextView(ctx);t.setText(value);t.setTextSize(sp);t.setTextColor(color);
        t.setIncludeFontPadding(false);t.setLineSpacing(dp(1),1.03f);
        if(bold)t.setTypeface(Typeface.create("sans-serif",Typeface.BOLD));
        return t;
    }
    TextView one(String value,int sp,int color,boolean bold){
        TextView t=text(value,sp,color,bold);t.setMaxLines(1);t.setEllipsize(TextUtils.TruncateAt.END);return t;
    }
    ImageView icon(String name,int size,int color){
        ImageView iv=new ImageView(ctx);
        int id=ctx.getResources().getIdentifier("tb_"+name.toLowerCase(java.util.Locale.US),"drawable",ctx.getPackageName());
        if(id!=0){
            Drawable d=ctx.getDrawable(id).mutate();d.setTint(color);
            iv.setImageDrawable(d);iv.setAdjustViewBounds(true);iv.setMaxWidth(dp(size));iv.setMaxHeight(dp(size));
        }
        iv.setMinimumWidth(dp(size));iv.setMinimumHeight(dp(size));iv.setScaleType(ImageView.ScaleType.FIT_CENTER);
        iv.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        return iv;
    }
    ImageView tintIcon(String name,int color,int background){
        ImageView iv=icon(name,20,color);
        iv.setMinimumWidth(dp(36));iv.setMinimumHeight(dp(36));
        iv.setMaxWidth(dp(36));iv.setMaxHeight(dp(36));
        bg(iv,background,12);pad(iv,8);
        return iv;
    }
    void touch(View v){
        v.setFocusable(true);v.setClickable(true);
        if(v.getForeground()==null)v.setForeground(new RippleDrawable(ColorStateList.valueOf(0x24134da6),null,shape(WHITE,14)));
    }
    void tap(View v,String action){
        if(action==null||action.isEmpty())return;
        touch(v);v.setOnClickListener(x->act(action));
    }
    void guardLocalEditor(View body){if(app!=null)app.guardLocalEditor(body);}
    void act(String action){send(action,null);}
    void send(String action,JSONObject payload){app.command(action,payload);}
    TextView btn(String label,String action,boolean primary){
        TextView v=text(label,14,primary?WHITE:LINK,true);
        v.setGravity(Gravity.CENTER);pad(v,12,10);v.setMinHeight(dp(43));bg(v,primary?BLUE:SKY,14);tap(v,action);
        return v;
    }
    TextView pill(String label,boolean active,String action){
        TextView v=text(label,13,active?WHITE:INK,active);v.setGravity(Gravity.CENTER);pad(v,12,7);v.setMinHeight(dp(38));
        bg(v,active?BLUE:0xffeef2f7,20);tap(v,action);return v;
    }
    ImageView photoFrame(int heightDp){
        ImageView iv=new ImageView(ctx);
        iv.setMinimumHeight(dp(heightDp));iv.setMaxHeight(dp(heightDp));
        // Android resets the scale type when adjustViewBounds is enabled.
        iv.setAdjustViewBounds(true);
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        return iv;
    }
    ImageView photo(String key,int heightDp){
        ImageView iv=photoFrame(heightDp);
        iv.setLayoutParams(new LinearLayout.LayoutParams(MATCH,dp(heightDp)));bg(iv,SKY,16);iv.setClipToOutline(true);app.image(iv,key);
        return iv;
    }
    FrameLayout tool(String icon,String label,String action){
        FrameLayout box=new FrameLayout(ctx);box.setMinimumWidth(dp(44));box.setMinimumHeight(dp(44));
        box.addView(icon(icon,22,INK),new FrameLayout.LayoutParams(dp(22),dp(22),Gravity.CENTER));box.setContentDescription(label);
        tap(box,action);return box;
    }
    View divider(){View v=new View(ctx){@Override protected void onMeasure(int w,int h){setMeasuredDimension(MeasureSpec.getSize(w),1);}};v.setVisibility(View.VISIBLE);v.setBackgroundColor(LINE);return v;}
}
