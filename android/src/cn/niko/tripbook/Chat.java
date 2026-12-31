package cn.niko.tripbook;
import android.app.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.text.*;
import android.text.style.StyleSpan;
import android.view.*;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;
import android.widget.*;
import java.util.*;
import org.json.*;
import static cn.niko.tripbook.Kit.*;

final class Chat {
    private final Kit k;
    private final Activity ctx;
    private final WebView web;
    private final FrameLayout host;
    private final ChatBook db;
    private final DeepSeekVault vault;
    private final AiAccess access;
    private TextView source,keyButton;
    private volatile LinearLayout screen;
    private volatile boolean opening;
    private LinearLayout feed,footer;
    private ScrollView scroll;
    private EditText editor;
    private AiModes modes;
    private TextView send,heading;
    private String scope,label,model;
    private long thread;
    private int generation;
    private boolean busy,confirming,applying;
    private DeepSeekTransport request;
    private final android.content.SharedPreferences settings;
    private final DeepSeekVault amap;
    private final AiPolicy policy;
    private TextView services;
    private JSONObject proposal;
    private int reserve;
    private void updateService(){
        if(services==null)return;
        boolean enabled=access.mapEnabled(),ready=enabled&&access.mapAvailable();
        String label=ready?"✓ 高德联查 · 已开":enabled?"高德 · "+access.mapStatus():"高德联查 · 关";
        services.setText(label);
        services.setContentDescription("高德联查，"+access.mapStatus()+"。点按调整");
        services.setTextColor(ready?WHITE:enabled?0xff8d4a0c:MUTED);
        k.bg(services,ready?BLUE:enabled?0xffffefd8:LINE,20);
        k.pad(services,10,8);
        services.setTextSize(13);
        services.setMinHeight(k.dp(39));
    }
    private void configure(){
        if(!idle())return;
        LinearLayout panel=k.col();
        k.add(panel,k.text("高德联查  ·  "+access.mapStatus(),18,access.mapEnabled()&&access.mapAvailable()?LINK:INK,true));
        k.add(panel,k.text(access.mapShared()?"管理员提供，查询条件会经过账号服务器。":"高德由本机直连。未配置时可单独使用联网搜索。",14,LINK,true),7);
        k.add(panel,k.text("开启后，助手按问题自动查询。公共地名、城市和线路坐标会发送给高德，查询结果会返回给 DeepSeek。请勿输入私人地址。两个平台均可能计费。",14,MUTED,false),8);
        k.add(panel,k.text("每条消息最多 3 轮工具查询、24 次高德请求。同一条消息内复用相同结果。地图预览另计。",13,MUTED,false),10);
        k.add(panel,k.text("本次打开助手期间的到站预留下限",15,INK,true),18);
        RadioGroup group=new RadioGroup(ctx);
        int[] mins={0,60,90,120};String[] choices={"沿用当前行程","至少 60 分钟","至少 90 分钟","至少 120 分钟"};
        for(int i=0;i<mins.length;i++){
            RadioButton r=new RadioButton(ctx);r.setId(101+i);r.setText(choices[i]);r.setTextColor(INK);r.setTextSize(14);group.addView(r);
            if(mins[i]==reserve)group.check(101+i);
        }
        k.add(panel,group,5);k.add(panel,k.text("始终保留原行程中更长的缓冲时间。",13,GREEN,false),4);
        TextView manage=button("高德密钥与来源",()->{});k.add(panel,manage,5);
        LinearLayout footer=k.row();
        TextView off=k.btn("关闭联查",null,false),on=k.btn("同意并开启",null,true);
        k.flex(footer,off);k.gap(footer,8);k.flex(footer,on);
        Dialog dlg=NativePanels.local(k,"智能规划设置",panel,footer);
        manage.setOnClickListener(v->{dlg.dismiss();TravelTools.settings(k,this::updateService);});
        for(TextView b:new TextView[]{on,off})b.setOnClickListener(v->{
            reserve=mins[group.getCheckedRadioButtonId()-101];
            settings.edit().putBoolean("enabled",b==on).apply();updateService();dlg.dismiss();
            if(b==on&&!access.mapAvailable()){TravelTools.settings(k,this::updateService);return;}
            toast(b==on?"已开启，发送问题时按需查询":"已关闭自动查询");
        });
    }
    private void map(SmartTools.Trace trace){
        LinearLayout body=k.col();
        AiPolicy.State displayed=policy.cached();
        TextView status=k.text("正在加载高德地图 · "+displayed.mapLabel(),14,MUTED,false);k.add(body,status);
        ImageView image=new ImageView(ctx);image.setAdjustViewBounds(true);image.setContentDescription(trace.title);k.add(body,image);
        k.add(body,k.text(trace.legend,15,INK,true),12);
        k.add(body,k.text("标记按查询顺序排列，实际路线以导航为准。",13,MUTED,false),8);
        Dialog dlg=NativePanels.local(k,trace.title,body,null);
        new Thread(()->{
            try{
                Bitmap bitmap=AmapClient.manual(policy,amap,displayed).overview(trace.markers);
                ctx.runOnUiThread(()->{if(dlg.isShowing()){status.setVisibility(View.GONE);image.setImageBitmap(bitmap);}});
            }catch(Exception ex){ctx.runOnUiThread(()->{
                access.publish();status.setText(ex instanceof AmapClient.Problem?ex.getMessage():"地图不可用，请核对高德权限或配额。");
            });}
        },"route-map").start();
    }
    private void facts(SmartTools tools){
        if(tools==null||tools.tools==0)return;
        String summary="高德 · "+tools.count+" 次请求 · 复用 "+tools.hits+" 次";
        LinearLayout card=k.card();TextView text=k.text(tools.details.toString().trim(),14,INK,false);text.setTextIsSelectable(true);text.setVisibility(View.GONE);
        TextView toggle=button(summary+"  ▾",()->{});toggle.setOnClickListener(v->{boolean expanded=text.getVisibility()==View.VISIBLE;text.setVisibility(expanded?View.GONE:View.VISIBLE);toggle.setText(summary+(expanded?"  ▾":"  ▴"));});
        k.add(card,toggle);k.add(card,text);
        for(SmartTools.Trace trace:tools.traces)k.add(card,button(trace.title+" · 查看点位图",()->map(trace)),4);
        if(!tools.api.warning().isEmpty())k.add(card,k.text(tools.api.warning(),13,RED,true),4);
        if(tools.missing)k.add(card,k.text("部分路线未查到，请核对后再出发。",13,RED,true),4);
        k.add(feed,card,12);append("note",summary+"\n"+tools.details.toString().trim());
    }
    private static final String TAG="@@TRIP@@";
    Chat(Kit kit,WebView w,FrameLayout h){
        k=kit;ctx=k.ctx;web=w;host=h;
        settings=UserSpace.of(ctx).getSharedPreferences("smart.planner",0);amap=new DeepSeekVault(UserSpace.of(ctx),true);
        access=((MainActivity)ctx).aiAccess();policy=AiPolicy.forSession(ctx);
        db=new ChatBook(UserSpace.of(ctx));vault=new DeepSeekVault(UserSpace.of(ctx));
    }
    interface Reply{void receive(JSONObject data)throws Exception;}
    private void port(String op,String arg,Reply reply){
        int token=generation;
        String quoted=JSONObject.quote(arg).replace("\u2028","\\u2028").replace("\u2029","\\u2029");
        web.evaluateJavascript("window.chatPort('"+op+"',JSON.parse("+quoted+"))",s->{
            if(token!=generation)return;
            try{
                JSONObject value=new JSONObject(s);
                if(value.has("error")){fail(value.getString("error"));return;}
                reply.receive(value);
            }catch(Exception ex){fail("无法处理数据，请检查本机空间并核对行程。");}
        });
    }
    private void toast(String message){Toast.makeText(ctx,message,Toast.LENGTH_SHORT).show();}
    void open(String draft){
        if(visible())return;
        opening=true;generation++;
        port("read","{}",data->{
            scope=data.getString("scope");label=data.getString("label");model=data.getString("model");
            ArrayList<String[]> threads=db.threads(scope);
            thread=threads.isEmpty()?0:Long.parseLong(threads.get(0)[0]);
            build();opening=false;
            if(!draft.isEmpty()){editor.setText(draft);editor.setSelection(editor.length());}
        });
    }
    private boolean general(){return "general".equals(scope);}
    private TextView button(String title,Runnable click){
        TextView v=k.text(title,14,BLUE,true);k.pad(v,9,12);v.setGravity(Gravity.CENTER);k.touch(v);v.setOnClickListener(x->click.run());return v;
    }
    private TextView primary(String title,Runnable click){
        TextView v=k.btn(title,null,true);v.setOnClickListener(x->click.run());return v;
    }
    private void build(){
        screen=k.col();screen.setBackgroundColor(BG);
        LinearLayout bar=k.row();bar.setBackgroundColor(WHITE);k.pad(bar,6,4);
        FrameLayout back=k.tool("back","返回",null);back.setContentDescription("返回");back.setOnClickListener(v->back());k.add(bar,back);
        heading=k.one("AI 旅行助手",17,INK,true);k.flex(bar,heading);
        k.add(bar,button("历史",this::history));k.add(bar,button("新对话",()->select(0)));
        k.add(screen,bar);
        LinearLayout tools=k.row();k.pad(tools,14,0);
        TextView context=k.one(label,12,GREEN,true);
        context.setEllipsize(TextUtils.TruncateAt.MIDDLE);
        context.setOnClickListener(v->privacy());k.flex(tools,context);
        services=button("高德联查",this::configure);updateService();k.add(tools,services);
        k.add(tools,button(general()?"表单规划":"查看行程",()->{if(idle()){close();if(general())k.act("ai");}}));
        k.add(screen,tools);
        scroll=new ScrollView(ctx);scroll.setVerticalScrollBarEnabled(false);
        feed=k.col();k.pad(feed,15,10);scroll.addView(feed,MATCH,WRAP);
        screen.addView(scroll,new LinearLayout.LayoutParams(MATCH,0,1));
        footer=k.col();footer.setBackgroundColor(WHITE);k.pad(footer,12,7);
        editor=new EditText(ctx);editor.setHint("查天气、优化路线、记账…");editor.setTextSize(16);editor.setTextColor(INK);
        editor.setMaxLines(4);editor.setMinHeight(k.dp(46));editor.setFilters(new InputFilter[]{new InputFilter.LengthFilter(4000)});
        editor.setBackground(k.shape(BG,15));k.pad(editor,12,10);k.add(footer,editor);
        LinearLayout line=k.row();modes=new AiModes(k,false);k.flex(line,modes);k.gap(line,10);
        send=primary("发送",()->{if(busy)stop();else submit();});k.add(line,send);k.add(footer,line,8);
        TextView caption=source=k.text("",12,MUTED,false);sourceChanged();
        caption.setGravity(Gravity.CENTER);k.pad(caption,0,6);caption.setOnClickListener(v->privacy());k.add(footer,caption,2);
        k.add(screen,footer);host.addView(screen,MATCH,MATCH);
        scroll.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{if(ob-ot>b-t)bottom();});
        display();
    }
    void sourceChanged(){
        updateService();
        if(source!=null){
            boolean warn=!access.warning().isEmpty();
            source.setText((model.contains("pro")?"V4 Pro":"Flash")+"  ·  "+access.label()+"  /  "+(warn?"额度提醒":"数据与费用"));
            source.setTextColor(warn?RED:MUTED);
        }
        if(keyButton!=null)keyButton.setVisibility(access.available()||access.shared()?View.GONE:View.VISIBLE);
    }
    private void privacy(){
        AlertDialog.Builder b=new AlertDialog.Builder(ctx).setTitle("DeepSeek · 本机会话")
          .setMessage(disclosure()+"\n\n聊天记录随整库文件夹备份保存，单次攻略导出不含聊天。备份文件未加密，请妥善保管。清除应用数据或卸载会删除记录。请勿在聊天中填写密钥、证件号等敏感信息。")
          .setPositiveButton("知道了",null);
        if(general())b.setNeutralButton("模型与密钥",(d,i)->{if(idle()){close();k.act("aiSetup");}});
        else if(!access.shared())b.setNeutralButton("配置密钥",(d,i)->{if(idle())web.evaluateJavascript("DS.editKey()",null);});
        b.show();
    }
    private String disclosure(){
        return (access.warning().isEmpty()?"":"共享额度提醒\n"+access.warning()+"\n\n")+(access.shared()?"管理员付费，内容经过账号服务器转发。":"个人密钥直连，费用由你承担。")+"发送时将问题和最近最多 16 条对话"+(general()?"":"、本方案的行程标题、时间、交通选项、预算及分类支出汇总")+"提交给 DeepSeek，可能产生 API 费用。"+(access.thinking()?"深度思考可能增加耗时和用量。":"")+(access.webSearch()?"开启联网搜索后，会额外用 Flash 查询当前问题、目的地和日期，可能增加用量。":"")+"开启联查时，高德会接收查询条件，DeepSeek 会接收查询结果。照片、账目备注及同行人姓名字段不发送。";
    }
    private void display(){
        feed.removeAllViews();editor.setText("");
        if(thread==0){
            heading.setText("AI 旅行助手");
            LinearLayout hero=k.card();
            hero.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,new int[]{0xffe0eeff,0xfff3f8ff}));
            ((GradientDrawable)hero.getBackground()).setCornerRadius(k.dp(22));k.pad(hero,19,19);
            k.add(hero,k.icon("spark",30,BLUE));
            k.add(hero,k.text(general()?"下一站，想去哪里？":"一起优化这趟行程",22,INK,true),14);
            k.add(hero,k.text(general()?"聊聊目的地，或告诉我日期和人数，生成一份可编辑的旅行。":"联网搜索可查天气与公告，高德联查可查天气与路线。改动由你确认。",14,0xff375671,false),8);
            k.add(feed,hero);
            k.add(feed,k.text("试试这样问",13,MUTED,true),20);
            String[] prompts=general()?new String[]{"从深圳出发，周末两天去哪看海？","帮我新建一次旅行，出发日期是","两个人出发，怎么分配交通和住宿预算？"}:new String[]{"查天气和交通，优化路线并保留返程时间","我比计划晚了 30 分钟，帮我重排剩余行程","把第一天的午饭时间缩短 10 分钟","记一笔，第一天午饭 128 元，我付的","按类别分析目前的花费"};
            for(String prompt:prompts){
                TextView chip=button(prompt,()->{editor.setText(prompt);editor.setSelection(prompt.length());editor.requestFocus();});
                chip.setGravity(Gravity.START);chip.setTextColor(INK);k.bg(chip,WHITE,14);k.pad(chip,14,13);k.add(feed,chip,8);
            }
            k.add(feed,k.text(general()?"需要修改已有行程？进入旅行后，点右上角的星光图标。":"按旅行和方案分别保存对话。点击顶部名称了解数据范围。",13,MUTED,false),16);
            keyButton=button("配置个人密钥",()->web.evaluateJavascript("DS.editKey()",null));
            k.add(feed,keyButton,6);sourceChanged();
        }else{
            for(String[] t:db.threads(scope))if(Long.parseLong(t[0])==thread){heading.setText(t[1]);break;}
            page(0);bottom();
        }
    }
    private void page(int offset){
        ArrayList<String[]> lines=db.rows(thread,offset);
        int count=feed.getChildCount();
        for(String[] row:lines)bubble(row[0],row[1]);
        if(lines.size()==40){
            TextView more=button("查看更早的消息",()->{feed.removeViewAt(0);page(offset+40);});
            feed.addView(more,0);
        }
        if(count>0)for(int i=0;i<count;i++){View v=feed.getChildAt(lines.size()==40?1:0);feed.removeView(v);feed.addView(v);}
    }
    private void bottom(){if(scroll!=null)scroll.post(()->{if(scroll!=null)scroll.scrollTo(0,feed.getHeight());});}
    private void history(){
        if(!idle())return;
        ArrayList<String[]> ts=db.threads(scope);
        if(ts.isEmpty()){toast("还没有聊天记录");return;}
        String[] names=new String[ts.size()];for(int i=0;i<names.length;i++)names[i]=ts.get(i)[1];
        new AlertDialog.Builder(ctx).setTitle(label+" · 本机历史").setItems(names,(dialog,i)->{
            long id=Long.parseLong(ts.get(i)[0]);
            new AlertDialog.Builder(ctx).setTitle(names[i]).setItems(new String[]{"继续对话","重命名","删除对话"},(d,j)->{
                if(j==0)select(id);
                if(j==1){
                    EditText name=new EditText(ctx);name.setText(names[i]);name.setSingleLine();name.setFilters(new InputFilter[]{new InputFilter.LengthFilter(50)});
                    new AlertDialog.Builder(ctx).setTitle("重命名").setView(name).setNegativeButton("取消",null).setPositiveButton("保存",(a,b)->{
                        String value=name.getText().toString().trim();if(!value.isEmpty()){db.rename(id,value);if(thread==id)heading.setText(value);}
                    }).show();
                }
                if(j==2)new AlertDialog.Builder(ctx).setTitle("删除这段本机对话？").setMessage("已确认的行程和账目将保留。").setNegativeButton("取消",null).setPositiveButton("删除",(a,b)->{db.delete(id);if(thread==id)select(0);}).show();
            }).show();
        }).show();
    }
    private boolean idle(){if(busy||confirming){toast("请先结束当前回复或处理建议");return false;}return true;}
    private void select(long id){if(idle()){generation++;thread=id;display();}}
    private CharSequence styled(String text){
        SpannableStringBuilder b=new SpannableStringBuilder();
        java.util.regex.Matcher m=java.util.regex.Pattern.compile("(?m)^#{1,4} (.+)$|\\*\\*([^*\\n]+)\\*\\*").matcher(text);
        int prev=0;while(m.find()){
            b.append(text,prev,m.start());int from=b.length();b.append(m.group(1)!=null?m.group(1):m.group(2));
            b.setSpan(new StyleSpan(Typeface.BOLD),from,b.length(),Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);prev=m.end();
        }
        return b.append(text,prev,text.length());
    }
    private void tables(TextView v,String text){
        if(!text.contains("|")||!text.contains("---"))return;
        String[] lines=text.split("\n");
        if(lines.length>300)return;
        LinearLayout group=k.card();boolean found=false;
        for(int i=0;i<lines.length;i++){
            if(i+1<lines.length&&lines[i].trim().startsWith("|")&&lines[i+1].matches("[| :\\-]+")&&lines[i+1].contains("---")){
                found=true;
                HorizontalScrollView sc=new HorizontalScrollView(ctx);
                TableLayout table=new TableLayout(ctx);
                int first=i;
                while(i<lines.length&&lines[i].trim().startsWith("|")){
                    if(i!=first+1){
                        TableRow row=new TableRow(ctx);
                        row.setBackgroundColor(i==first?SKY:(i-first)%2==0?BG:WHITE);
                        for(String cell:lines[i].trim().substring(1).split("\\|",10)){
                            TextView t=k.text("",14,INK,i==first);t.setText(styled(cell.trim()));k.pad(t,10,8);t.setMaxWidth(k.dp(210));row.addView(t);
                        }
                        table.addView(row);
                    }
                    i++;
                }
                i--;sc.addView(table);k.add(group,sc,6);
            }else if(!lines[i].trim().isEmpty()){
                TextView t=k.text("",16,INK,false);t.setText(styled(lines[i]));t.setTextIsSelectable(true);k.add(group,t,5);
            }
        }
        if(found){
            LinearLayout row=(LinearLayout)v.getParent();row.removeView(v);row.addView(group,MATCH,WRAP);
        }
    }
    private TextView bubble(String role,String text){
        boolean user="user".equals(role),note="note".equals(role);
        LinearLayout row=k.row();
        TextView v=k.text("",note?13:16,user?WHITE:note?MUTED:INK,false);
        if(note&&text.startsWith("联网搜索 · 参考来源"))SearchLinks.show(v,text);
        else{v.setText(user?text:styled(text));v.setTextIsSelectable(true);}
        v.setLineSpacing(k.dp(3),1.07f);
        k.pad(v,14,12);k.bg(v,user?BLUE:note?SKY:WHITE,17);
        if(user){row.setGravity(Gravity.END);k.gap(row,30);}
        else if(!note)k.add(feed,k.text("✦  DeepSeek",12,BLUE,true),13);
        k.add(row,v);k.add(feed,row,user?16:7);if(!user&&!note)tables(v,text);return v;
    }
    private void append(String role,String text){
        try{thread=db.append(scope,thread,role,text);}catch(Exception e){toast("聊天保存失败，请检查存储空间");}
    }
    private void busy(boolean value){
        busy=value;modes.busy(value);send.setText(value?"停止":"发送");k.bg(send,value?INK:BLUE,14);
    }
    private void submit(){
        String question=editor.getText().toString().trim();if(question.isEmpty()||!idle())return;
        if(!access.available()){privacy();return;}
        if(question.matches("(?s).*[0-9A-Fa-f]{32}.*")||question.matches("(?s).*sk-[a-zA-Z0-9_-]{16,}.*")){toast("请勿在对话中发送密钥");return;}
        if(thread==0)new AlertDialog.Builder(ctx).setTitle("在此会话中使用 DeepSeek？").setMessage(disclosure()).setNegativeButton("取消",null).setPositiveButton("同意并发送",(d,i)->start(question)).show();
        else start(question);
    }
    private void start(String q){
        ((InputMethodManager)ctx.getSystemService(Activity.INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(editor.getWindowToken(),0);
        editor.clearFocus();busy(true);generation++;
        final boolean search=access.webSearch(),thinking=access.thinking();
        port("read","{}",data->{
            if(!scope.equals(data.getString("scope"))){fail("方案已变化，请重新打开助手。");return;}
            model=data.getString("model");
            JSONObject place=data.optJSONObject("context");
            List<String[]> history=db.rows(thread,0);
            int buffer=reserve;
            if(thread==0){feed.removeAllViews();heading.setText(q);}
            append("user",q);bubble("user",q);editor.setText("");
            TextView live=bubble("assistant",search?(thinking?"正在联网检索并思考…":"正在核对联网资料…"):thinking?"正在深度思考…":"正在连接…");bottom();
            DeepSeekTransport job=new DeepSeekTransport(thinking);request=job;
            access.authorize(job,access.mapEnabled(),mapSource->new Thread(()->{
                DeepSeekTransport.Result result;
                SmartTools session=null;
                try{
                    if(mapSource!=null)try{
                        session=new SmartTools(new AmapClient(policy,amap,mapSource),job,step->ctx.runOnUiThread(()->{if(request==job){live.setText(step);bottom();}}));
                    }catch(Exception unavailable){
                        ctx.runOnUiThread(()->{if(request==job)toast("高德暂不可用，本次继续对话。");});
                    }
                    JSONArray prompt=ChatPrompt.compose(place,q,history,search,session!=null,buffer);
                    result=job.assistant(job.relayed()?null:vault.read(),model,prompt,text->ctx.runOnUiThread(()->{
                        if(request!=job)return;
                        boolean follow=feed.getHeight()-scroll.getHeight()-scroll.getScrollY()<k.dp(70);
                        int end=text.indexOf("@@");live.setText(end<0?text:text.substring(0,end)+"\n正在整理建议…");if(follow)bottom();
                    }),session,place,search?q:null);
                }catch(Exception e){result=DeepSeekTransport.Result.fail("请检查密钥配置，或缩小查询范围后重试。");}
                final SmartTools used=session;
                final DeepSeekTransport.Result response=result;
                ctx.runOnUiThread(()->{if(request==job){request=null;finish(response,live,q,used,job.searchReport());}});
            },"trip-chat").start(),message->{
                if(request==job){request=null;finish(DeepSeekTransport.Result.fail(message),live,q,null,null);}
            });
        });
    }
    private void finish(DeepSeekTransport.Result result,TextView live,String question,SmartTools tools,JSONObject search){
        busy(false);
        if(!result.ok){
            facts(tools);
            live.setText(result.message);append("note",result.message);
            k.add(feed,button("重新填入问题",()->editor.setText(question)));bottom();return;
        }
        String[] parts=result.content.split(TAG,2);
        String answer=parts[0].trim();if(answer.isEmpty())answer="请核对以下建议。";
        live.setText(styled(answer));tables(live,answer);append("assistant",answer);
        if(search!=null){
            String note=DeepSeekSearch.note(search);
            append("note",note);bubble("note",note);
        }
        facts(tools);bottom();
        if(parts.length==1)return;
        try{
            String raw=parts[1].trim().replaceFirst("^"+fence()+"(json)?","").replaceFirst(fence()+"$","").trim();
            JSONObject x=new JSONObject(raw);confirming=true;
            x.remove("_legs");x.put("_missing",tools!=null&&tools.missing);x.put("_reserve",reserve);
            if(tools!=null)x.put("_legs",tools.legs);
            proposal=x;
            port("preview",x.toString(),this::preview);
        }catch(Exception e){fail("未识别完整建议，未更改数据。");}
    }
    private String fence(){return String.valueOf((char)96)+(char)96+(char)96;}
    private void preview(JSONObject data)throws JSONException{
        String action=data.getString("title"),detail=data.getString("detail");
        LinearLayout card=k.card();
        k.add(card,k.text("待确认  /  "+action,17,BLUE,true));
        k.add(card,k.text(label,13,MUTED,false),6);
        TextView body=k.text(detail,15,INK,false);body.setLineSpacing(k.dp(4),1.08f);k.add(card,body,12);
        JSONArray selection=data.optJSONArray("options");
        if(selection!=null&&selection.length()>0){
            k.add(card,button("选择要采纳的调整 · 重新核对",()->choose(selection,card)),8);
        }
        LinearLayout row=k.row();TextView no=button("放弃",()->{});
        TextView yes=primary("确认"+action,()->{});
        k.flex(row,no);k.flex(row,yes);k.add(card,row,13);k.add(feed,card,10);
        Runnable disable=()->{yes.setEnabled(false);no.setEnabled(false);row.setVisibility(View.GONE);};
        no.setOnClickListener(v->{disable.run();feed.removeView(card);finishNote("已放弃建议，未修改数据。");});
        yes.setOnClickListener(v->{
            disable.run();applying=true;
            port("apply","{}",ok->{
                feed.removeView(card);finishNote("已确认"+action+"\n"+detail);
                if(general()){close();toast("已新建旅行，点右上角星光继续规划");}
            });
        });
        scroll.post(()->{if(scroll!=null)scroll.scrollTo(0,Math.max(0,Math.min(card.getTop()-k.dp(8),feed.getHeight()-scroll.getHeight())));});
    }
    private void choose(JSONArray selection,LinearLayout card){
        boolean[] keep=new boolean[selection.length()];
        String[] names=new String[keep.length];
        for(int i=0;i<keep.length;i++){names[i]=selection.optString(i);keep[i]=true;}
        new AlertDialog.Builder(ctx).setTitle("选择调整 · 顺序与续排整体保留")
            .setMultiChoiceItems(names,keep,(d,i,v)->keep[i]=v).setNegativeButton("取消",null)
            .setPositiveButton("重新预览",(d,i)->{
                try{
                    JSONObject reduced=new JSONObject(proposal.toString());
                    JSONArray changes=proposal.getJSONArray("changes"),selected=new JSONArray();
                    for(int j=0;j<keep.length;j++)if(keep[j])selected.put(changes.get(j));
                    if(selected.length()==0&&!proposal.has("order")&&!proposal.has("resume")&&!proposal.has("buffer")){toast("请至少保留一项调整");return;}
                    reduced.put("changes",selected);applying=true;card.setEnabled(false);
                    for(int n=0;n<card.getChildCount();n++)card.getChildAt(n).setVisibility(View.GONE);
                    port("preview",reduced.toString(),value->{applying=false;proposal=reduced;feed.removeView(card);preview(value);});
                }catch(Exception ex){fail("无法重新预览，请重新提问。");}
            }).show();
    }
    private void finishNote(String message){
        applying=confirming=false;append("note",message);bubble("note",message);bottom();
    }
    private void fail(String message){
        opening=false;
        if(screen==null){toast(message);return;}
        busy(false);finishNote(message);
    }
    private void stop(){
        generation++;if(request!=null){request.cancel();request=null;}
        busy(false);finishNote("已停止生成，未执行任何修改。");
    }
    boolean visible(){return opening||screen!=null;}
    boolean back(){
        if(screen==null)return false;
        if(applying)return true;
        if(busy||confirming)new AlertDialog.Builder(ctx).setTitle("退出本次对话？").setMessage("正在生成的回复和未确认的建议将丢弃。").setNegativeButton("继续查看",null).setPositiveButton("退出",(a,b)->close()).show();
        else close();return true;
    }
    void close(){
        opening=false;generation++;
        if(request!=null){request.cancel();request=null;}
        if(screen!=null){
            ((InputMethodManager)ctx.getSystemService(Activity.INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(screen.getWindowToken(),0);
            host.removeView(screen);screen=feed=footer=null;scroll=null;editor=null;modes=null;heading=send=null;
        }
        source=keyButton=null;proposal=null;services=null;reserve=0;applying=busy=confirming=false;
    }
    void destroy(){close();db.close();}
}
