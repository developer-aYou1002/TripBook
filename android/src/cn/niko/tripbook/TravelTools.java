package cn.niko.tripbook;
import android.app.*;
import android.content.*;
import android.graphics.Bitmap;
import android.net.Uri;
import android.text.*;
import android.view.*;
import android.widget.*;
import org.json.*;
import java.util.concurrent.*;
import java.util.function.Consumer;
import static cn.niko.tripbook.Kit.*;
import static cn.niko.tripbook.AmapClient.field;

final class TravelTools {
    private static final ExecutorService io=Executors.newFixedThreadPool(2);
    private final Kit k;
    private final DeepSeekVault vault;
    private final AiPolicy policy;
    private final TextView source;
    private AiPolicy.State displayed;
    private final LinearLayout box,result;
    private final EditText city,query;
    private Dialog dialog;
    private final String target;
    private int seq;
    static View bar(Kit k,String region,String date){
        LinearLayout row=k.row();k.bg(row,WHITE,16);k.pad(row,5,4);
        for(int i=0;i<2;i++){
            boolean weather=i==0;
            LinearLayout b=k.row();b.setGravity(Gravity.CENTER);k.pad(b,0,11);
            k.add(b,k.icon(weather?"sunrise":"pin",19,weather?ORANGE:BLUE));k.gap(b,6);
            k.add(b,k.text(weather?"天气预报":"地图与导航",14,INK,true));k.touch(b);
            b.setOnClickListener(v->new TravelTools(k,region,date,weather?null:""));
            k.flex(row,b);
        }
        return row;
    }
    static void place(Kit k,String city,String place){new TravelTools(k,city,"",place);}
    static void open(Kit k,Uri uri){
        try{k.ctx.startActivity(new Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE));}
        catch(Exception e){Toast.makeText(k.ctx,"没有可用的地图或浏览器应用",Toast.LENGTH_SHORT).show();}
    }
    private static EditText input(Kit k,String hint,String value){
        EditText e=new EditText(k.ctx);e.setSingleLine();e.setHint(hint);e.setTextSize(16);
        e.setTextColor(INK);e.setHintTextColor(MUTED);k.bg(e,BG,12);k.pad(e,12,13);
        e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(160)});e.setText(value);return e;
    }
    private static TextView button(Kit k,String name,boolean blue,Runnable click){
        TextView b=k.btn(name,null,blue);b.setOnClickListener(v->click.run());return b;
    }
    static void settings(Kit k){settings(k,()->((MainActivity)k.ctx).refreshProfile());}
    static void settings(Kit k,Runnable done){
        AiAccess access=((MainActivity)k.ctx).aiAccess();
        DeepSeekVault keys=new DeepSeekVault(UserSpace.of(k.ctx),true);
        LinearLayout box=k.col();boolean has=keys.hasKey();
        android.content.SharedPreferences prefs=UserSpace.of(k.ctx).getSharedPreferences("smart.planner",0);
        android.widget.Switch toggle=new android.widget.Switch(k.ctx);
        toggle.setText("高德联查");toggle.setTextSize(17);toggle.setTextColor(INK);
        toggle.setChecked(access.mapEnabled());toggle.setMinHeight(k.dp(46));
        k.add(box,toggle);
        TextView label=k.text("",14,LINK,true);k.add(box,label,4);
        Runnable updateLabel=()->{
            label.setText("联查 · "+access.mapStatus()+"   /   "+(access.mapShared()?"管理员提供":"自行配置"));
            toggle.setThumbTintList(android.content.res.ColorStateList.valueOf(toggle.isChecked()?BLUE:MUTED));
            toggle.setTrackTintList(android.content.res.ColorStateList.valueOf(toggle.isChecked()?0xffb3d1ff:LINE));
        };
        toggle.setOnCheckedChangeListener((button,on)->{prefs.edit().putBoolean("enabled",on).apply();updateLabel.run();done.run();});
        updateLabel.run();
        k.add(box,k.text(access.mapShared()?"查询经账号服务器转发，使用管理员额度。个人密钥保留，当前不会使用。":"联查仅控制 AI 自动查询。手动查询与联网搜索可独立使用。",13,MUTED,false),7);
        k.add(box,k.text(has?"个人高德 Key · 已保存":"个人高德 Key",16,INK,true),20);
        k.add(box,k.text("在高德开放平台创建应用，添加「Web 服务」类型的 Key。天气、地点搜索和地图预览共用此密钥，调用会消耗高德配额。",14,MUTED,false),8);
        EditText secret=input(k,has?"输入新 Key 可替换":"粘贴高德 Web 服务 Key","");
        secret.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);
        secret.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);secret.setSaveEnabled(false);
        k.add(box,secret,14);
        TextView status=k.text("仅在本机加密保存。密钥不加入备份。",13,GREEN,false);k.add(box,status,7);
        k.add(box,button(k,"打开高德开放平台",false,()->open(k,Uri.parse("https://console.amap.com/dev/key/app"))),14);
        LinearLayout footer=k.row();TextView save=k.btn("保存密钥",null,true);
        TextView erase=k.btn("移除",null,false);if(has){k.add(footer,erase);k.gap(footer,8);}k.flex(footer,save);
        Dialog dialog=NativePanels.local(k,"天气与地图设置",box,footer);
        dialog.setOnDismissListener(d->done.run());
        Consumer<String> update=value->{
            save.setEnabled(false);erase.setEnabled(false);
            io.execute(()->{
                try{
                    if(value==null)keys.erase();else keys.put(value);
                    k.ctx.runOnUiThread(()->{if(dialog.isShowing())dialog.dismiss();Toast.makeText(k.ctx,value==null?"已移除高德密钥":"已保存，请在旅行中查询天气或地点",Toast.LENGTH_SHORT).show();});
                }catch(Exception e){k.ctx.runOnUiThread(()->{save.setEnabled(true);erase.setEnabled(true);status.setText("保存失败，请检查系统密钥库和存储空间。");});}
            });
        };
        save.setOnClickListener(v->{
            String value=secret.getText().toString().trim();
            if(!value.matches("[A-Za-z0-9]{32}")){secret.setError("请检查 32 位高德 Web 服务 Key");return;}
            update.accept(value);
        });
        erase.setOnClickListener(v->new AlertDialog.Builder(k.ctx).setTitle("移除本机高德密钥？").setNegativeButton("取消",null).setPositiveButton("移除",(a,b)->update.accept(null)).show());
    }
    private TravelTools(Kit kit,String region,String date,String place){
        k=kit;target=date;vault=new DeepSeekVault(UserSpace.of(k.ctx),true);
        policy=AiPolicy.forSession(k.ctx);source=k.text("",13,MUTED,false);
        showSource();
        boolean weather=place==null;
        box=k.col();result=k.col();
        city=input(k,"城市或区县，如南澳县",region);
        query=input(k,"输入景点、车站或餐厅名称",weather?"":place);
        k.add(box,k.text(weather?"查询地区":"搜索城市 · 可选",13,MUTED,true));k.add(box,city,6);
        if(!weather)k.add(box,query,8);
        k.add(box,source,9);
        LinearLayout row=k.row();
        k.flex(row,button(k,weather?"查询天气":"搜索地点",true,()->{
            String c=city.getText().toString().trim(),q=query.getText().toString().trim();
            if(weather&&c.isEmpty()){city.setError("请输入城市");return;}
            if(!weather&&q.isEmpty()){query.setError("请输入地点");return;}
            if(weather)load(result,api->api.weather(c),this::weather);
            else load(result,api->api.places(c,q),this::places);
        }));
        k.gap(row,8);k.add(row,button(k,"接口设置",false,()->settings(k,this::showSource)));k.add(box,row,12);
        if(!weather)k.add(box,button(k,"直接用高德搜索 · 无需 Key",false,()->{
            String q=query.getText().toString().trim();
            if(q.isEmpty()){query.setError("请输入地点");return;}
            open(k,Uri.parse("https://uri.amap.com/search").buildUpon().appendQueryParameter("keyword",q)
                .appendQueryParameter("city",city.getText().toString().trim()).appendQueryParameter("src","tripbook").appendQueryParameter("callnative","1").build());
        }),9);
        k.add(box,result,10);
        dialog=NativePanels.local(k,weather?"目的地天气":"地图与导航",box,null);
        dialog.setOnDismissListener(d->seq++);
    }
    private void showSource(){
        displayed=policy.cached();
        source.setText(displayed.mapShared?"高德 · "+displayed.mapLabel()+"，查询条件和坐标会经过账号服务器。":
            (vault.hasKey()?"高德 · 个人密钥，直接发送查询条件或坐标。":"高德 · 自行配置。请在接口设置中填写密钥。"));
    }
    interface Task<T>{T run(AmapClient api)throws Exception;}
    private <T> void load(LinearLayout container,Task<T> task,Consumer<T> done){
        AiPolicy.State selected=displayed;
        int id=container==result?++seq:seq;
        container.removeAllViews();TextView loading=k.text("正在查询高德…",14,BLUE,false);k.add(container,loading,8);
        io.execute(()->{
            try{
                AmapClient api=AmapClient.manual(policy,vault,selected);
                T value=task.run(api);
                k.ctx.runOnUiThread(()->{
                    if(id!=seq||!dialog.isShowing()||!policy.current())return;
                    container.removeAllViews();done.accept(value);
                    if(!api.warning().isEmpty())k.add(container,k.text(api.warning(),13,RED,true),8);
                });
            }catch(Exception e){
                String error=e instanceof AmapClient.Problem?e.getMessage():"查询失败，请检查网络、密钥或稍后重试。";
                k.ctx.runOnUiThread(()->{if(id==seq&&dialog.isShowing()){showSource();loading.setTextColor(RED);loading.setText(error);}});
            }
        });
    }
    private void weather(JSONObject[] data){
        JSONObject live=data[0],forecast=data[1];
        String region=field(live,"province")+" "+field(live,"city");
        LinearLayout card=k.col();k.pad(card,15);card.setBackground(k.ocean());
        k.add(card,k.text(region+"  ·  实况",14,0xffcbe3fb,true));
        String now=field(live,"temperature")+"℃   "+field(live,"weather");
        k.add(card,k.text(now,26,WHITE,true),8);
        String wind=field(live,"winddirection")+"风 "+field(live,"windpower")+" 级    湿度 "+field(live,"humidity")+"%";
        k.add(card,k.text(wind,14,WHITE,false),6);
        k.add(card,k.text("高德  ·  "+field(live,"reporttime"),12,0xffcbe3fb,false),10);k.add(result,card);
        StringBuilder report=new StringBuilder(region+" "+field(live,"reporttime")+" 实况 "+now+" "+wind);
        JSONArray days=forecast==null?null:forecast.optJSONArray("casts");boolean match=false;
        if(days!=null){
            k.add(result,k.text("近期预报  ·  "+field(forecast,"reporttime"),13,MUTED,true),15);
            report.append("\n预报发布于 ").append(field(forecast,"reporttime"));
            for(int i=0;i<days.length();i++){
                JSONObject d=days.optJSONObject(i);if(d==null)continue;
                String date=field(d,"date"),detail=field(d,"dayweather")+" / "+field(d,"nightweather")+"    "+field(d,"nighttemp")+" – "+field(d,"daytemp")+"℃";
                boolean exact=date.equals(target);match|=exact;
                LinearLayout line=k.row();k.pad(line,10,11);k.bg(line,exact?SKY:BG,12);
                k.flex(line,k.text(date+(exact?" · 行程日":""),13,exact?LINK:INK,true));k.add(line,k.text(detail,13,INK,false));k.add(result,line,6);
                report.append("\n").append(date).append(" 昼夜 ").append(detail);
            }
        }
        if(!match)k.add(result,k.text("暂无 "+target+" 的预报，请临近出行再查。",13,RED,false),10);
        ask(result,"这是我查询的高德天气，请只针对日期匹配的行程给出建议。\n"+report);
    }
    private void places(JSONArray rows){
        k.add(result,k.text("高德地点  ·  请核对区县和地址",13,MUTED,true),4);
        for(int i=0;i<rows.length();i++){
            JSONObject p=rows.optJSONObject(i);if(p==null)continue;
            String name=field(p,"name"),addr=field(p,"cityname")+field(p,"adname")+field(p,"address"),pos=AmapClient.coordinates(field(p,"location"));
            LinearLayout card=k.col();k.pad(card,12);k.bg(card,BG,15);
            k.add(card,k.text(name,16,INK,true));k.add(card,k.text(addr,13,MUTED,false),5);
            if(!pos.isEmpty()){
                LinearLayout buttons=k.row(),map=k.col();
                k.flex(buttons,button(k,"地图预览",false,()->load(map,api->api.preview(pos),(Bitmap bitmap)->{
                    ImageView image=new ImageView(k.ctx);image.setAdjustViewBounds(true);image.setImageBitmap(bitmap);image.setContentDescription(name+" · 高德地图");k.add(map,image,8);
                })));
                k.gap(buttons,7);k.flex(buttons,button(k,"去这里",true,()->route(name,pos)));k.add(card,buttons,10);k.add(card,map);
            }
            ask(card,"高德搜索到 "+name+"（"+addr+"），适合安排在哪一段？");k.add(result,card,10);
        }
    }
    private void ask(LinearLayout parent,String draft){
        k.add(parent,button(k,"带入 AI 助手 · 发送前可编辑",false,()->{
            dialog.dismiss();try{k.send("chat",new JSONObject().put("draft",draft));}catch(JSONException ignored){}
        }),9);
    }
    private void route(String name,String pos){
        new AlertDialog.Builder(k.ctx).setTitle("从当前位置出发").setItems(new String[]{"公交","步行","驾车","骑行"},(d,i)->{
            Uri u=Uri.parse("https://uri.amap.com/navigation").buildUpon()
                .appendQueryParameter("to",pos+","+name.replace(',','，')).appendQueryParameter("mode",new String[]{"bus","walk","car","ride"}[i])
                .appendQueryParameter("src","tripbook").appendQueryParameter("callnative","1").build();
            open(k,u);
        }).show();
    }
}
