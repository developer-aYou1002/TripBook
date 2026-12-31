package cn.niko.tripbook;

import android.app.Dialog;
import android.graphics.*;
import android.graphics.drawable.*;
import android.text.*;
import android.view.*;
import android.widget.*;
import java.util.*;
import org.json.*;
import static cn.niko.tripbook.Kit.*;

final class Deck {
    private final Kit k;
    private boolean totals;
    private Dialog dialog;
    Deck(Kit kit){k=kit;}
    private int dp(int n){return k.dp(n);}
    private TextView h(String t){return k.text(t,18,INK,true);}
    private void link(View target,String act){
        k.touch(target);
        target.setOnClickListener(v->{if(dialog!=null&&dialog.isShowing())dialog.dismiss();k.act(act);});
    }
    private boolean compact(){
        android.content.res.Configuration c=k.ctx.getResources().getConfiguration();
        return c.screenWidthDp<360||c.fontScale>1.15f;
    }
    private ImageView symbol(String icon){
        switch(icon){
            case "trash":return k.tintIcon(icon,RED,0xfffcece8);
            case "folder-error":return k.tintIcon("folder",RED,0xfffcece8);
            case "ticket":case "wallet":case "folder":case "sunrise":return k.tintIcon(icon,0xffb65023,0xfffff0e7);
            case "devices":case "spark":case "export":case "weather":return k.tintIcon(icon,0xff275697,0xffeaf2ff);
            default:return k.tintIcon(icon,BLUE,SKY);
        }
    }
    private LinearLayout line(String icon,String title,String note,String action){
        LinearLayout row=k.row();row.setMinimumHeight(dp(56));k.pad(row,0,11);
        k.add(row,symbol(icon));k.gap(row,12);
        LinearLayout names=k.col();k.add(names,k.text(title,15,icon.equals("trash")?RED:INK,true));
        if(!note.isEmpty())k.add(names,k.text(note,12,MUTED,false),4);
        k.flex(row,names);k.gap(row,6);k.add(row,k.icon("next",16,MUTED));
        if(action!=null)link(row,action);
        return row;
    }
    private LinearLayout group(LinearLayout root,String title){
        if(!title.isEmpty())k.add(root,k.text(title,16,INK,true),21);
        LinearLayout card=k.card();k.pad(card,14,2);k.add(root,card,title.isEmpty()?14:9);
        return card;
    }
    private void separate(LinearLayout group,int margin){
        if(group.getChildCount()==0)return;
        LinearLayout.LayoutParams inset=new LinearLayout.LayoutParams(MATCH,1);
        inset.leftMargin=dp(margin);group.addView(k.divider(),inset);
    }
    private void entry(LinearLayout group,String icon,String title,String note,String action){
        separate(group,48);k.add(group,line(icon,title,note,action));
    }
    private LinearLayout panel(String name){
        dialog=new Dialog(k.ctx,android.R.style.Theme_Material_Light_Dialog_NoActionBar);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout base=k.col();k.bg(base,WHITE,24);k.pad(base,18,12);
        LinearLayout heading=k.row();k.flex(heading,k.one(name,19,INK,true));FrameLayout close=k.tool("close","取消",null);
        close.setOnClickListener(v->dialog.dismiss());k.add(heading,close);k.add(base,heading);
        ScrollView scroll=new ScrollView(k.ctx);scroll.addView(base,MATCH,WRAP);scroll.setVerticalScrollBarEnabled(false);
        dialog.setContentView(scroll);dialog.setCanceledOnTouchOutside(true);
        Window w=dialog.getWindow();w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));w.setGravity(Gravity.BOTTOM);
        w.setDimAmount(.38f);w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        dialog.show();int width=Math.min(dp(500),k.ctx.getResources().getDisplayMetrics().widthPixels-dp(18));
        w.setLayout(width,WRAP);
        WindowManager.LayoutParams p=w.getAttributes();p.y=dp(9);w.setAttributes(p);
        return base;
    }
    void menu(String act,JSONObject d){
        if(act.equals("ledgerTools")){
            LinearLayout base=panel("账本工具");
            k.add(base,line("wallet","逐项对账","核对预计与实付，调整项目预算","il:tab:budget"));
            k.add(base,line("person","修改双人称呼","更新当前方案中的付款人称呼","il:rename"));
            k.add(base,line("route","调整分段交通","更新交通费和旅行预算","is:transit"));
            k.add(base,line("train","核对返程费用","比较公交与约车","is:return"));
            if(d.optJSONObject("detail")!=null&&d.optJSONObject("detail").optInt("count")>0)
                k.add(base,line("export","导出实付明细","CSV 文件","il:csv"));
            k.add(base,line("folder","备份与恢复","两套攻略及账本","is:backup"));return;
        }
        if(act.equals("quick")){
            LinearLayout base=panel("添加旅行");
            k.add(base,line("add","新建旅行","自己安排每天的路线与花费","new"));
            k.add(base,line("spark","用 AI 规划","输入偏好，生成可编辑的方案","ai"));
            k.add(base,line("import","导入攻略","从手机文件中选择 JSON、ZIP 或 HTML","import"));
            return;
        }
        JSONArray rows=d.optJSONArray("rows");if(rows==null)return;
        if(act.equals("search")){
            LinearLayout base=panel(totals?"查找账本":"搜索旅行");
            EditText edit=new EditText(k.ctx);edit.setSingleLine();edit.setHint("输入旅行名称、城市或日期");
            k.bg(edit,BG,14);k.pad(edit,14,12);edit.setTextSize(16);edit.setTextColor(INK);edit.setHintTextColor(MUTED);k.add(base,edit,6);
            LinearLayout results=k.col();k.add(base,results,10);
            edit.addTextChangedListener(new TextWatcher(){
                public void beforeTextChanged(CharSequence s,int st,int n,int m){}
                public void onTextChanged(CharSequence s,int start,int before,int count){}
                public void afterTextChanged(Editable e){
                    results.removeAllViews();String q=e.toString().trim().toLowerCase(Locale.ROOT);
                    for(int i=0;i<rows.length();i++){
                        JSONObject t=rows.optJSONObject(i);
                        String find=t.optString("title")+t.optString("destination")+t.optString("origin")+t.optString("date");
                        if(find.toLowerCase(Locale.ROOT).contains(q)){
                            k.add(results,line(totals?"wallet":"pin",t.optString("title"),(t.optBoolean("archived")?"已归档 · ":"")+t.optString("date")+(totals?" · "+t.optString("actual"):""),(totals?"bills:":"open:")+t.optString("id")));
                        }
                    }
                    if(results.getChildCount()==0)k.add(results,k.text("未找到匹配的旅行",14,MUTED,false),10);
                }
            });
            edit.setText("");edit.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
            dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE|
                    WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
            edit.requestFocus();return;
        }
        String id=act.substring(5);
        for(int i=0;i<rows.length();i++){
            JSONObject t=rows.optJSONObject(i);
            if(!id.equals(t.optString("id")))continue;
            LinearLayout base=panel(t.optString("title"));
            k.add(base,line("edit","编辑旅行","修改名称与照片","editTrip:"+id));
            k.add(base,line("wallet","打开账本",t.optString("actual")+"  ·  "+t.optInt("count")+" 笔实付","bills:"+id));
            k.add(base,line("export","导出攻略","JSON、ZIP 或离线手记","export:"+id));
            k.add(base,line("copy","复制为新旅行","清空实付和完成状态","cloneTrip:"+id));
            k.add(base,line("archive",t.optBoolean("archived")?"移回旅行库":"归档旅行","","archive:"+id));
            k.add(base,line("trash","删除旅行","","remove:"+id));break;
        }
    }
    View build(String page,JSONObject data){
        totals=page.equals("totals");
        if(page.equals("files"))return settings(data);
        if(totals)return totals(data);
        return home(data);
    }
    private String cover(JSONObject t){return t.optBoolean("cover")?"cover:"+t.optString("id"):t.optBoolean("nanao")?"pic:2":"";}
    private View hero(JSONObject t){
        String id=t.optString("id"),image=cover(t);
        int height=compact()?218:240;
        FrameLayout wrap=new FrameLayout(k.ctx);
        wrap.setBackground(k.ocean());wrap.setClipToOutline(true);
        if(!image.isEmpty()){
            ImageView shot=k.photo(image,height);shot.setClipToOutline(false);wrap.addView(shot,MATCH,MATCH);
        }else{
            ImageView art=k.icon("compass",192,0x33ffffff);art.setRotation(-17);
            FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(dp(192),dp(192),Gravity.END|Gravity.TOP);
            lp.rightMargin=-dp(24);lp.topMargin=-dp(24);wrap.addView(art,lp);
        }
        LinearLayout overlay=k.col();overlay.setMinimumHeight(dp(height));
        overlay.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{0x33041432,0x14041432,0xb1082045,0xf8081c35}));
        overlay.setPadding(dp(17),dp(11),dp(13),dp(19));
        LinearLayout top=k.row();
        TextView status=k.one(t.optString("state"),12,LINK,true);
        k.bg(status,0xf5ffffff,18);k.pad(status,12,7);k.add(top,status);
        k.flex(top,new Space(k.ctx));FrameLayout more=k.tool("more","管理旅行","more:"+id);
        ((ImageView)more.getChildAt(0)).setColorFilter(WHITE);k.bg(more,0x78081b33,22);k.add(top,more);k.add(overlay,top);
        overlay.addView(new Space(k.ctx),new LinearLayout.LayoutParams(MATCH,dp(30),1));
        LinearLayout bottom=k.row(),desc=k.col(),date=k.row();
        k.add(date,k.icon("calendar",15,WHITE));k.gap(date,6);
        k.flex(date,k.one(t.optString("date"),13,WHITE,true));k.add(desc,date);
        TextView title=k.text(t.optString("title"),compact()?22:25,WHITE,true);
        title.setMaxLines(2);title.setEllipsize(TextUtils.TruncateAt.END);k.add(desc,title,6);
        k.add(desc,k.one(t.optInt("days")+" 天   ·   "+t.optInt("people")+" 人   ·   "+t.optInt("plans")+" 套方案",13,0xffeaf2ff,false),7);
        k.flex(bottom,desc);k.gap(bottom,5);
        ImageView go=k.icon("arrow",22,BLUE);k.bg(go,WHITE,22);k.pad(go,11);bottom.addView(go,dp(44),dp(44));
        k.add(overlay,bottom);wrap.addView(overlay,MATCH,WRAP);k.tap(wrap,"open:"+id);return wrap;
    }
    private View shortcut(String icon,String label,String act){
        LinearLayout l=k.col();l.setGravity(Gravity.CENTER);k.pad(l,2,8);
        l.addView(symbol(icon),dp(36),dp(36));
        TextView name=k.one(label,compact()?12:13,INK,true);name.setGravity(Gravity.CENTER);
        k.add(l,name,6);k.tap(l,act);return l;
    }
    private View planCard(JSONObject trip,boolean a){
        String plan=a?"A":"B";
        boolean selected=PlanLock.selected(trip,plan),locked=trip.optBoolean("locked");
        LinearLayout c=k.col();k.bg(c,WHITE,18);c.setClipToOutline(true);
        int height=compact()?92:107;
        FrameLayout shot=new FrameLayout(k.ctx);ImageView photo=k.photo(a?"pic:0":"pic:3",height);
        photo.setClipToOutline(false);shot.addView(photo,MATCH,dp(height));
        TextView tag=k.text(plan+(selected?(locked?"  已锁定":"  当前"):""),13,selected?WHITE:LINK,true);
        k.bg(tag,selected?BLUE:0xf5ffffff,13);tag.setGravity(Gravity.CENTER);k.pad(tag,9,5);
        FrameLayout.LayoutParams pos=new FrameLayout.LayoutParams(WRAP,WRAP);pos.leftMargin=pos.topMargin=dp(9);shot.addView(tag,pos);
        k.add(c,shot);LinearLayout label=k.col();k.pad(label,compact()?10:13,13);
        k.add(label,k.one(a?"南澳两天一夜":"汕头＋南澳",compact()?15:16,INK,true));
        k.add(label,k.one(a?"住岛上 · 看日出":"逛骑楼 · 沿海走",12,MUTED,false),5);k.add(c,label);
        if(locked&&!selected){
            PlanLock.attach(k,c,trip,false,plan);
        }else k.tap(c,"open:"+trip.optString("id")+":"+plan);
        return c;
    }
    private View home(JSONObject d){
        LinearLayout root=k.col();JSONArray rows=d.optJSONArray("rows");boolean archive=d.optBoolean("archive");
        ArrayList<JSONObject> visible=new ArrayList<>();
        for(int n=0;n<rows.length();n++){JSONObject t=rows.optJSONObject(n);if(archive==t.optBoolean("archived"))visible.add(t);}
        if(visible.isEmpty()){
            LinearLayout blank=k.card();blank.setGravity(Gravity.CENTER);k.pad(blank,20,30);
            blank.addView(k.icon(archive?"archive":"compass",54,BLUE),dp(54),dp(54));
            TextView text=h(archive?"还没有归档的旅行":"想去哪里？");text.setGravity(Gravity.CENTER);k.add(blank,text,18);
            TextView tip=k.text(archive?"在旅行卡片右上角的菜单里可以归档。":"新建旅行，或从文件中导入一份攻略。",14,MUTED,false);tip.setGravity(Gravity.CENTER);
            k.add(blank,tip,8);k.add(blank,k.btn(archive?"返回旅行库":"添加旅行",archive?"active":"quick",true),24);
            if(!archive&&!d.optBoolean("hasIsland"))k.add(blank,k.btn("添加南澳岛攻略","restoreIsland",false),9);k.add(root,blank);return root;
        }
        JSONObject t=visible.get(0);String id=t.optString("id");
        k.add(root,hero(t));
        LinearLayout quick=k.row();k.bg(quick,WHITE,18);k.pad(quick,4,4);
        k.flex(quick,shortcut("book","看行程","open:"+id));k.flex(quick,shortcut("wallet","查账本","bills:"+id));
        k.flex(quick,shortcut("export","导出","export:"+id));k.flex(quick,shortcut("import","导入","import"));
        k.add(root,quick,12);
        if(t.optBoolean("nanao")&&visible.size()==1){
            PlanLock.add(k,root,t,false);LinearLayout two=k.row();
            k.flex(two,planCard(t,true));k.gap(two,11);k.flex(two,planCard(t,false));k.add(root,two,10);
        }else if(visible.size()==1){
            LinearLayout summary=group(root,"当前方案");
            entry(summary,"route",t.optString("plan"),t.optString("date"),"open:"+id);
            entry(summary,"wallet","已花 "+t.optString("actual"),"共 "+t.optInt("count")+" 笔实付","bills:"+id);
            PlanLock.add(k,root,t,false);
        }else{
            PlanLock.add(k,root,t,false);
            LinearLayout count=k.row();k.flex(count,h("其他旅行"));k.add(count,k.text((visible.size()-1)+" 趟",13,MUTED,false));k.add(root,count,19);
            for(int n=1;n<visible.size();n++){
                JSONObject row=visible.get(n);String ref=row.optString("id"),image=cover(row);
                LinearLayout cell=k.row();k.bg(cell,WHITE,17);k.pad(cell,10);
                ImageView thumb=image.isEmpty()?k.icon("trips",26,BLUE):k.photo(image,58);
                if(image.isEmpty()){k.bg(thumb,SKY,16);k.pad(thumb,15);}
                cell.addView(thumb,dp(58),dp(58));k.gap(cell,12);
                LinearLayout info=k.col();k.add(info,k.one(row.optString("title"),16,INK,true));
                k.add(info,k.one(row.optString("date"),12,MUTED,false),4);
                k.add(info,k.one((row.optBoolean("locked")?"已锁定 · "+row.optString("plan"):row.optInt("days")+" 天 · "+row.optInt("plans")+" 套")+"   "+row.optString("actual"),12,MUTED,false),2);
                k.flex(cell,info);k.add(cell,k.tool("more","管理旅行","more:"+ref));k.tap(cell,"open:"+ref);k.add(root,cell,10);
            }
        }
        return root;
    }

    private View totals(JSONObject d){
        LinearLayout root=k.col();JSONArray rows=d.optJSONArray("rows");
        LinearLayout summary=k.card();summary.setBackground(k.ocean());k.pad(summary,19,21);
        LinearLayout label=k.row();k.add(label,k.icon("wallet",19,WHITE));k.gap(label,8);
        k.add(label,k.text("全部旅行累计实付",14,0xffeaf2ff,true));k.add(summary,label);
        TextView total=k.text(d.optString("total"),32,WHITE,true);
        total.setMaxLines(1);total.setAutoSizeTextTypeUniformWithConfiguration(14,32,1,android.util.TypedValue.COMPLEX_UNIT_SP);
        k.add(summary,total,9);
        k.add(summary,k.text(rows.length()+" 趟旅行    /    "+d.optInt("records")+" 笔支出",13,WHITE,false),16);k.add(root,summary);
        k.add(root,h("按旅行查看"),19);k.add(root,k.text("每趟只计入已锁定或当前方案。包含归档旅行，排除同步副本。",13,MUTED,false),4);
        for(int i=0;i<rows.length();i++){
            JSONObject t=rows.optJSONObject(i);LinearLayout cell=k.card(),top=k.row();
            k.flex(top,k.one(t.optString("title"),16,INK,true));k.gap(top,6);
            k.add(top,k.text(t.optString("actual"),17,INK,true));k.add(cell,top);
            LinearLayout detail=k.row();k.flex(detail,k.one((t.optInt("plans")>1?"查看账本":t.optString("plan"))+"   ·   "+t.optInt("count")+" 笔",13,MUTED,false));
            k.add(detail,k.icon("next",16,MUTED));k.add(cell,detail,7);
            ProgressBar pb=new ProgressBar(k.ctx,null,android.R.attr.progressBarStyleHorizontal);pb.setMax(1000);
            pb.setProgressTintList(android.content.res.ColorStateList.valueOf(BLUE));
            pb.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(SKY));
            pb.setProgress((int)Math.round(t.optDouble("cents")*1000/Math.max(1,d.optDouble("cents"))));
            k.add(cell,pb,10);PlanLock.add(k,cell,t,false);
            k.tap(cell,"bills:"+t.optString("id"));k.add(root,cell,11);
        }
        if(rows.length()==0)k.add(root,k.btn("添加旅行","quick",true),14);
        return root;
    }
    private View profile(AccountStore account,JSONObject d,boolean online){
        LinearLayout card=k.card();k.pad(card,0);card.setClipToOutline(true);
        FrameLayout cover=new FrameLayout(k.ctx);cover.setBackground(k.ocean());
        ImageView bay=k.photoFrame(88);
        bay.setImageResource(R.drawable.welcome_bay);cover.addView(bay,MATCH,MATCH);
        LinearLayout identity=k.row(),name=k.col();
        identity.setBackground(new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{0xf0092249,0xd011407f,0x700d3766}));
        identity.setMinimumHeight(dp(88));k.pad(identity,compact()?13:18,17);
        TextView icon=k.text(AccountPanel.avatar(account),26,INK,false);
        icon.setGravity(Gravity.CENTER);k.bg(icon,0xfff4f8ff,27);
        identity.addView(icon,dp(54),dp(54));k.gap(identity,compact()?10:14);
        String nick=account.nickname(),id=account.profileId();
        String subtitle=!id.isEmpty()?"ID "+id:nick.equals(account.name())?"":account.name();
        k.add(name,k.one(nick,21,WHITE,true));
        if(!online||!subtitle.isEmpty()){
            LinearLayout caption=k.row();
            if(!online){
                TextView offline=k.one("离线",12,WHITE,true);k.bg(offline,0x33ffffff,6);k.pad(offline,6,2);
                k.add(caption,offline);k.gap(caption,7);
            }
            if(!subtitle.isEmpty())k.flex(caption,k.one(subtitle,13,0xfff0f6ff,false));
            k.add(name,caption,5);
        }
        k.flex(identity,name);k.gap(identity,5);
        ImageView edit=k.icon("edit",17,WHITE);
        k.bg(edit,0x83092349,19);k.pad(edit,9);identity.addView(edit,dp(36),dp(36));
        identity.setContentDescription("编辑个人资料，"+nick+(subtitle.isEmpty()?"":"，"+subtitle)+(online?"":"，离线"));
        link(identity,"account:profile");cover.addView(identity,MATCH,WRAP);k.add(card,cover);
        LinearLayout numbers=k.row();k.pad(numbers,4,10);
        String[] labels={"旅行","方案","账单"};
        int[] counts={d.optJSONArray("rows").length(),d.optInt("plans"),d.optInt("records")};
        for(int i=0;i<labels.length;i++){
            if(i>0){View rule=new View(k.ctx);rule.setBackgroundColor(LINE);numbers.addView(rule,1,dp(30));}
            LinearLayout metric=k.col();
            TextView value=k.one(""+counts[i],20,INK,true),label=k.one(labels[i],12,MUTED,false);
            value.setGravity(Gravity.CENTER);label.setGravity(Gravity.CENTER);
            k.add(metric,value);k.add(metric,label,3);k.flex(numbers,metric);
        }
        k.add(card,numbers);return card;
    }
    private LinearLayout setting(LinearLayout group,String icon,String title,String status,String action){
        separate(group,44);
        LinearLayout row=k.row();row.setMinimumHeight(dp(50));k.pad(row,0,8);
        row.addView(symbol(icon),dp(32),dp(32));k.gap(row,12);
        k.flex(row,k.text(title,15,INK,true));
        if(!status.isEmpty()){
            k.gap(row,6);
            boolean error="folder-error".equals(icon);
            k.add(row,k.one(status,13,error?RED:MUTED,error));
        }
        k.gap(row,6);k.add(row,k.icon("next",16,MUTED));k.add(group,row);
        if(action!=null)link(row,action);
        return row;
    }
    private void backupOptions(JSONObject d){
        String folder=d.optString("folder"),backup=d.optString("backup");
        boolean ready=!folder.isEmpty(),failed=ready&&d.optBoolean("failed");
        LinearLayout storage=panel("文件夹备份");
        if(ready)k.add(storage,k.text(folder,15,INK,true),8);
        String message=!ready?"建议在「文档」中新建独立文件夹。":failed?"备份未完成，请检查授权和剩余空间。":
                backup.isEmpty()?"正在准备首次备份":"上次备份  "+backup;
        k.add(storage,k.text(message,13,failed?RED:MUTED,failed),6);
        TextView privacy=k.text("备份含本账号的行程、账本和 AI 聊天，不含 API 密钥。文件未加密，请妥善保管。",13,INK,false);
        k.bg(privacy,BG,12);k.pad(privacy,12,10);k.add(storage,privacy,12);
        TextView choose=k.btn(ready?"更换文件夹":"选择备份文件夹",null,!ready);link(choose,"folder");
        if(!ready)k.add(storage,choose,14);
        else{
            TextView save=k.btn("立即备份",null,true);link(save,"backup");
            LinearLayout buttons=k.row();k.flex(buttons,save);k.gap(buttons,8);k.flex(buttons,choose);k.add(storage,buttons,14);
            k.add(storage,line("lock","解除备份授权","","unlink"),8);
        }
        k.add(storage,line("archive","恢复整库备份","核对旅行和聊天数量后再替换","restore"),5);
    }
    private View settings(JSONObject d){
        LinearLayout root=k.col();MainActivity activity=(MainActivity)k.ctx;
        AccountStore account=activity.sharing().account;
        k.add(root,profile(account,d,activity.online()));

        LinearLayout sharing=group(root,"");
        setting(sharing,"cloud","账号与云端","","account");
        setting(sharing,"companions","同行同步","","sync");
        boolean ready=!d.optString("folder").isEmpty(),failed=ready&&d.optBoolean("failed");
        String status=!ready?"未设置":failed?"备份失败":d.optString("backup").isEmpty()?"准备中":"已备份";
        LinearLayout folder=setting(sharing,failed?"folder-error":"folder","文件夹备份",status,null);
        k.touch(folder);folder.setOnClickListener(v->backupOptions(d));

        LinearLayout security=group(root,"");
        setting(security,"lock","账号安全","","account:security");
        setting(security,"devices","登录设备","","account:devices");
        if(account.admin())setting(security,"ticket","注册邀请码","","account:register");
        setting(security,"server","账号服务器",account.builtIn()?"默认":"自定义","account:server");

        LinearLayout tools=group(root,"");
        AiAccess access=((MainActivity)k.ctx).aiAccess();
        setting(tools,"devices","API 授权管理",access.warning().isEmpty()?"":"额度提醒","account:ai");
        setting(tools,"spark","DeepSeek 设置",access.available()?d.optString("model","已配置"):"未配置","aiSetup");
        LinearLayout maps=setting(tools,"weather","高德地图与天气",access.mapStatus(),null);
        k.touch(maps);maps.setOnClickListener(v->TravelTools.settings(k));

        LinearLayout files=group(root,"");
        setting(files,"import","导入旅行","","import");
        setting(files,"archive","恢复整库备份","","restore");
        setting(files,"book","体验示例攻略","","example");
        if(!d.optBoolean("hasIsland"))setting(files,"sunrise","恢复内置南澳攻略","","restoreIsland");
        setting(files,"info","关于旅行手记","3.13.0","about");
        LinearLayout actions=k.row();
        k.flex(actions,sessionAction("swap","切换账号","account:switch",LINK));k.gap(actions,10);
        k.flex(actions,sessionAction("logout","退出登录","account:logout",RED));
        k.add(root,actions,18);return root;
    }
    private View sessionAction(String icon,String label,String action,int color){
        LinearLayout button=k.row();button.setGravity(Gravity.CENTER);k.pad(button,6,10);
        button.setMinimumHeight(dp(48));k.bg(button,color==RED?WHITE:SKY,14);
        if(!compact()){k.add(button,k.icon(icon,18,color));k.gap(button,7);}
        k.add(button,k.text(label,14,color,true));k.tap(button,action);return button;
    }
}
