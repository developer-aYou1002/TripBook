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
    private LinearLayout line(String icon,String title,String note,String action){
        LinearLayout row=k.row();row.setMinimumHeight(dp(51));k.pad(row,0,7);
        int color=icon.equals("trash")?RED:BLUE;
        ImageView symbol=k.icon(icon,20,color);k.bg(symbol,color==RED?0xfffff0e9:SKY,12);k.pad(symbol,8);
        row.addView(symbol,dp(36),dp(36));k.gap(row,12);
        LinearLayout names=k.col();k.add(names,k.text(title,15,color==RED?RED:INK,true));
        if(!note.isEmpty())k.add(names,k.text(note,12,MUTED,false),3);
        k.flex(row,names);k.add(row,k.icon("next",17,MUTED));link(row,action);return row;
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
            });edit.setText("");return;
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
    private GradientDrawable gradient(int start,int end){
        GradientDrawable g=new GradientDrawable(GradientDrawable.Orientation.TL_BR,new int[]{start,end});g.setCornerRadius(dp(21));return g;
    }
    private View hero(JSONObject t){
        String id=t.optString("id"),image=cover(t);
        FrameLayout wrap=new FrameLayout(k.ctx);
        wrap.setBackground(gradient(0xff4886f7,0xff12398b));wrap.setClipToOutline(true);
        if(!image.isEmpty())wrap.addView(k.photo(image,208),MATCH,MATCH);
        else{
            ImageView art=k.icon("compass",172,0x37ffffff);art.setRotation(-17);
            FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(dp(172),dp(172),Gravity.END|Gravity.TOP);
            lp.rightMargin=-dp(22);lp.topMargin=-dp(15);wrap.addView(art,lp);
        }
        LinearLayout overlay=k.col();overlay.setMinimumHeight(dp(208));
        overlay.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{0x24041432,0x04041432,0x7511223e,0xf4081c35}));
        overlay.setPadding(dp(17),dp(10),dp(12),dp(17));
        LinearLayout top=k.row();
        TextView status=k.one(t.optString("state"),12,INK,true);k.bg(status,0xf5ffffff,18);k.pad(status,11,6);k.add(top,status);
        k.flex(top,new Space(k.ctx));FrameLayout more=k.tool("more","管理旅行","more:"+id);
        ((ImageView)more.getChildAt(0)).setColorFilter(WHITE);k.bg(more,0x58081b33,22);k.add(top,more);k.add(overlay,top);
        overlay.addView(new Space(k.ctx),new LinearLayout.LayoutParams(MATCH,dp(32),1));
        LinearLayout bottom=k.row(),desc=k.col();
        k.add(desc,k.one(t.optString("date"),13,WHITE,false));
        k.add(desc,k.one(t.optString("title"),24,WHITE,true),4);
        k.add(desc,k.one(t.optInt("days")+" 天  ·  "+t.optInt("people")+" 人  ·  "+t.optInt("plans")+" 套方案",13,0xffdfecff,false),5);
        k.flex(bottom,desc);ImageView go=k.icon("arrow",22,WHITE);k.bg(go,BLUE,22);k.pad(go,10);bottom.addView(go,dp(42),dp(42));
        k.add(overlay,bottom);wrap.addView(overlay,MATCH,WRAP);k.tap(wrap,"open:"+id);return wrap;
    }
    private View shortcut(String icon,String label,String act){
        LinearLayout l=k.col();l.setGravity(Gravity.CENTER);k.pad(l,2,7);
        l.addView(k.icon(icon,22,BLUE),dp(22),dp(22));
        TextView name=k.one(label,12,INK,true);name.setGravity(Gravity.CENTER);k.add(l,name,5);k.tap(l,act);return l;
    }
    private View planCard(String id,boolean a){
        LinearLayout c=k.col();k.bg(c,WHITE,17);c.setClipToOutline(true);
        FrameLayout shot=new FrameLayout(k.ctx);ImageView photo=k.photo(a?"pic:0":"pic:3",91);
        photo.setClipToOutline(false);shot.addView(photo,MATCH,dp(91));
        TextView tag=k.text(a?"A":"B",13,WHITE,true);k.bg(tag,0xb8132e42,8);tag.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams pos=new FrameLayout.LayoutParams(dp(25),dp(25));pos.leftMargin=pos.topMargin=dp(8);shot.addView(tag,pos);
        k.add(c,shot);LinearLayout label=k.col();k.pad(label,11,11);
        k.add(label,k.one(a?"南澳两天一夜":"汕头＋南澳",15,INK,true));
        k.add(label,k.one(a?"住青澳湾 · 等日出":"逛骑楼 · 沿海走",12,MUTED,false),4);k.add(c,label);
        k.tap(c,"open:"+id+(a?":A":":B"));return c;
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
        LinearLayout quick=k.row();k.bg(quick,WHITE,18);k.pad(quick,4,5);
        k.flex(quick,shortcut("book","看行程","open:"+id));k.flex(quick,shortcut("wallet","查账本","bills:"+id));
        k.flex(quick,shortcut("export","导出","export:"+id));k.flex(quick,shortcut("import","导入","import"));
        k.add(root,quick,12);
        if(t.optBoolean("nanao")&&visible.size()==1){
            k.add(root,h("选择走法"),18);LinearLayout two=k.row();
            k.flex(two,planCard(id,true));k.gap(two,11);k.flex(two,planCard(id,false));k.add(root,two,10);
        }else if(visible.size()==1){
            k.add(root,h("当前方案"),18);
            LinearLayout summary=k.card();k.add(summary,line("route",t.optString("plan"),t.optString("date"),"open:"+id));
            k.add(summary,k.divider(),4);k.add(summary,line("wallet","已花 "+t.optString("actual"),"共 "+t.optInt("count")+" 笔实付","bills:"+id),4);k.add(root,summary,10);
        }else{
            LinearLayout count=k.row();k.flex(count,h("其他旅行"));k.add(count,k.text((visible.size()-1)+" 趟",13,MUTED,false));k.add(root,count,19);
            for(int n=1;n<visible.size();n++){
                JSONObject row=visible.get(n);String ref=row.optString("id"),image=cover(row);
                LinearLayout cell=k.row();k.bg(cell,WHITE,17);k.pad(cell,10);
                ImageView thumb=image.isEmpty()?k.icon("trips",26,BLUE):k.photo(image,58);
                if(image.isEmpty()){k.bg(thumb,SKY,16);k.pad(thumb,15);}
                cell.addView(thumb,dp(58),dp(58));k.gap(cell,12);
                LinearLayout info=k.col();k.add(info,k.one(row.optString("title"),16,INK,true));
                k.add(info,k.one(row.optString("date"),12,MUTED,false),4);
                k.add(info,k.one(row.optInt("days")+" 天 · "+row.optInt("plans")+" 套   "+row.optString("actual"),12,MUTED,false),2);
                k.flex(cell,info);k.add(cell,k.tool("more","管理旅行","more:"+ref));k.tap(cell,"open:"+ref);k.add(root,cell,10);
            }
        }
        return root;
    }

    private View totals(JSONObject d){
        LinearLayout root=k.col();JSONArray rows=d.optJSONArray("rows");
        LinearLayout summary=k.card();summary.setBackground(gradient(0xff1764ef,0xff153788));k.pad(summary,19,21);
        k.add(summary,k.text("累计实付  ·  全部旅行",14,0xffeaf2ff,false));
        k.add(summary,k.text(d.optString("total"),32,WHITE,true),8);
        k.add(summary,k.text(rows.length()+" 趟旅行    /    "+d.optInt("records")+" 笔支出",13,WHITE,false),16);k.add(root,summary);
        k.add(root,h("按旅行查看"),19);k.add(root,k.text("每趟只计当前方案。含已归档旅行，排除新版自动保留的同步归档副本。",13,MUTED,false),4);
        for(int i=0;i<rows.length();i++){
            JSONObject t=rows.optJSONObject(i);LinearLayout cell=k.card(),top=k.row();
            k.flex(top,k.one(t.optString("title"),16,INK,true));k.gap(top,6);
            k.add(top,k.text(t.optString("actual"),17,INK,true));k.add(cell,top);
            LinearLayout detail=k.row();k.flex(detail,k.one(t.optString("plan")+"   ·   "+t.optInt("count")+" 笔",13,MUTED,false));
            k.add(detail,k.icon("next",16,MUTED));k.add(cell,detail,7);
            ProgressBar pb=new ProgressBar(k.ctx,null,android.R.attr.progressBarStyleHorizontal);pb.setMax(1000);
            pb.setProgress((int)Math.round(t.optDouble("cents")*1000/Math.max(1,d.optDouble("cents"))));
            k.add(cell,pb,10);k.tap(cell,"bills:"+t.optString("id"));k.add(root,cell,11);
        }
        if(rows.length()==0)k.add(root,k.btn("添加旅行","quick",true),14);
        return root;
    }
    private View settings(JSONObject d){
        LinearLayout root=k.col(),status=k.card();
        String folder=d.optString("folder"),backup=d.optString("backup");boolean failed=d.optBoolean("failed");
        MainActivity activity=(MainActivity)k.ctx;
        AccountStore account=activity.sharing().account;
        status.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,new int[]{0xff113b58,0xff17698b}));
        ((GradientDrawable)status.getBackground()).setCornerRadius(dp(22));
        LinearLayout identity=k.row(),name=k.col();
        TextView icon=k.text(AccountPanel.avatar(account),28,WHITE,false);
        icon.setGravity(Gravity.CENTER);k.bg(icon,0xffedf7fd,30);
        identity.addView(icon,dp(58),dp(58));k.gap(identity,14);
        k.add(name,k.one(account.nickname(),21,WHITE,true));
        String id=account.profileId().isEmpty()?account.name():"ID "+account.profileId();
        k.add(name,k.one(id+"  ·  "+(activity.online()?"已登录":"离线使用"),13,0xffc4eafa,false),6);
        k.flex(identity,name);k.add(identity,k.icon("edit",19,WHITE));link(identity,"account:profile");
        k.add(status,identity);
        LinearLayout numbers=k.row();
        String[] labels={"本机旅行","行程方案","账本记录"};
        int[] counts={d.optJSONArray("rows").length(),d.optInt("plans"),d.optInt("records")};
        for(int i=0;i<3;i++){
            LinearLayout metric=k.col();
            TextView value=k.text(""+counts[i],20,WHITE,true),label=k.text(labels[i],12,0xffc4eafa,false);
            value.setGravity(Gravity.CENTER);label.setGravity(Gravity.CENTER);
            k.add(metric,value);k.add(metric,label,3);k.flex(numbers,metric);
        }
        k.add(status,numbers,18);k.add(root,status);
        LinearLayout sharing=k.card();k.pad(sharing,14,6);
        k.add(sharing,line("cloud","账号与云端","旅行同步、历史备份与换机恢复","account"));
        k.add(sharing,k.divider());
        k.add(sharing,line("companions","同行同步","邀请旅伴，管理旅行与设备权限","sync"));
        k.add(sharing,k.divider());
        k.add(sharing,line("lock","账号安全","修改密码、更新恢复码","account:security"));
        k.add(sharing,k.divider());
        k.add(sharing,line("person","登录设备","查看或撤销设备登录","account:devices"));
        k.add(sharing,line("lock","账号服务器",account.builtIn()?"默认服务 · 扫码或粘贴地址":"已配置私人服务","account:server"));
        if(account.admin()){
            k.add(sharing,k.divider());
            k.add(sharing,line("add","注册邀请码","生成或撤销注册码","account:register"));
        }
        k.add(root,sharing,11);
        LinearLayout ai=k.card();k.pad(ai,14,7);
        k.add(ai,line("spark","DeepSeek 设置",d.optBoolean("hasKey")?d.optString("model")+" · 密钥已保存":"设置密钥、模型和连接测试","aiSetup"));k.add(root,ai,11);
        TextView maps=k.btn("高德地图与天气  ·  接口设置",null,false);
        maps.setOnClickListener(v->TravelTools.settings(k));k.add(root,maps,10);
        k.add(root,h("文件夹备份"),19);
        LinearLayout storage=k.card();
        k.add(storage,k.text("整库备份包含本账号当前旅行库的行程、账本和 AI 聊天。文件未加密，不含 API Key。",13,MUTED,false),3);
        k.gap(storage,10);
        k.add(storage,k.text(folder.isEmpty()?"尚未选择备份文件夹":folder,15,INK,true));
        k.add(storage,k.text(folder.isEmpty()?"建议在「文档」里新建独立文件夹。":failed?"备份未完成，请检查授权与剩余空间。":backup.isEmpty()?"正在准备首次备份":"上次备份  "+backup,13,failed?RED:MUTED,false),6);
        if(folder.isEmpty())k.add(storage,k.btn("选择备份文件夹","folder",true),13);
        else{
            LinearLayout buttons=k.row();k.flex(buttons,k.btn("立即备份","backup",true));k.gap(buttons,8);k.flex(buttons,k.btn("更换文件夹","folder",false));k.add(storage,buttons,13);
            k.add(storage,line("lock","解除备份授权","","unlink"),7);
        }
        k.add(root,storage,10);
        LinearLayout files=k.card();k.pad(files,14,6);
        k.add(files,line("archive","恢复整库备份","先核对旅行和聊天数量，再确认替换","restore"));
        k.add(files,line("import","导入旅行","JSON、ZIP、离线 HTML 或旧版南澳备份","import"));
        k.add(files,line("book","体验示例攻略","两天一夜 · 晴雨两种走法","example"));
        if(!d.optBoolean("hasIsland"))k.add(files,line("sunrise","恢复内置南澳攻略","","restoreIsland"));
        k.add(files,line("info","关于旅行手记","3.7.0 · 使用说明与图片来源","about"));k.add(root,files,12);
        LinearLayout actions=k.row();
        k.flex(actions,k.btn("切换账号","account:switch",false));k.gap(actions,10);
        TextView logout=k.btn("退出登录","account:logout",false);k.bg(logout,WHITE,14);logout.setTextColor(RED);
        k.flex(actions,logout);k.add(root,actions,18);return root;
    }
}
