package cn.niko.tripbook;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/** WebView stays offline. Network clients and credentials stay on the native side. */
public final class MainActivity extends Activity {
    private String host;
    private UserSpace space;
    private FrameLayout frame;
    private boolean locking;
    UserSpace space(){if(space==null)throw new IllegalStateException();return space;}
    String homeUrl(){return "https://"+host+"/index.html";}
    boolean locked(){return space==null;}
    boolean invited(){return !incoming.isEmpty();}
    boolean online(){
        try{
            android.net.ConnectivityManager manager=getSystemService(android.net.ConnectivityManager.class);
            android.net.NetworkCapabilities caps=manager.getNetworkCapabilities(manager.getActiveNetwork());
            return caps!=null&&caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET);
        }catch(Exception unavailable){return true;}
    }
    private static final int PICK_DIR=20,IMPORT=21,RESTORE=22,EXPORT=23,PHOTO=25,ISLAND_BACKUP=26,SCAN_INVITE=27;
    private static final int SCAN_SETUP=28;
    private java.util.function.Consumer<String> setupResult;
    private static final int PAPER=Kit.BG;
    private FolderBackup data;
    private DeepSeekClient planner;
    private AiAccess access;
    AiAccess aiAccess(){return access;}
    void aiSourceChanged(){
        if(pocket!=null)pocket.aiSourceChanged();
        if(web!=null)web.evaluateJavascript("window.dispatchEvent(new Event('tripbook-ai-source'))",null);
    }
    private WebView web;
    private volatile Pocket pocket;
    private volatile SyncManager sync;
    private final ConcurrentHashMap<Integer,String> syncResults=new ConcurrentHashMap<>();
    private TextView loading;
    // Delivery is transient. Never send a link, administrator key or invitation to
    // WebView, savedInstanceState, preferences or the Android activity history.
    private String incoming="";
    private TripInvite.Registration pendingRegistration;
    private boolean inFront,changingPage,explainedWait,manualJoin;
    private long inviteReceived;
    private final Runnable invitation=this::presentInvitation;
    private long targetForm;
    private int pending;
    private String exportData;
    private boolean zipOut;
    private final AtomicInteger nextToken=new AtomicInteger();
    private final ConcurrentHashMap<Integer,String> inbox=new ConcurrentHashMap<>();

    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        if(state==null)readInvitation(getIntent());
        // No trip, WebView, AI key or sharing credential is touched here.
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        frame=new FrameLayout(this);
        frame.setBackgroundColor(PAPER);
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((view,insets)->{
                android.graphics.Insets padding=insets.getInsets(WindowInsets.Type.systemBars()|
                        WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                view.setPadding(padding.left,padding.top,padding.right,padding.bottom);
                return WindowInsets.CONSUMED;
            });
        }else{
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
        setContentView(frame);
        if(Build.VERSION.SDK_INT>=30){
            WindowInsetsController bars=getWindow().getInsetsController();
            int light=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if(bars!=null)bars.setSystemBarsAppearance(light,light);
        }
        if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0,this::back);
        loading=new TextView(this);
        loading.setGravity(Gravity.CENTER);
        loading.setTextSize(23);
        loading.setBackgroundColor(PAPER);
        loading.setTextColor(Kit.BLUE);
        loading.setText("旅行手记");
        loading.setPadding(40,40,40,40);
        frame.addView(loading,ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT);
        sync=new SyncManager(this,null);
        if(!UserSpace.inspect(getApplicationContext(),sync.account.identity())){
            loading.setText("请腾出一些存储空间，再重新打开旅行手记。");
            return;
        }
        sync.bootstrap(this::authenticated);
    }
    void relock(String notice){
        if(locking||isFinishing()||isDestroyed())return;
        locking=true;
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        if(!notice.isEmpty())toast(notice);
        incoming="";manualJoin=false;
        frame.setVisibility(View.INVISIBLE);
        sync.close();
        recreate();
    }
    void refreshProfile(){
        if(pocket!=null)pocket.refreshProfile();
    }
    void authenticated(){
        if(locking||isFinishing()||isDestroyed())return;
        AccountStore session=sync.account;
        if(pendingRegistration!=null&&session.active()){
            pendingRegistration=null;
            toast("你已登录。请先退出当前账号，再打开注册链接。");
        }
        if(session.available()&&!session.approved()&&!UserSpace.known(getApplicationContext(),session.identity())){
            if(!session.approve()){toast("未能保存服务器选择，请检查存储空间。");finish();return;}
        }
        if(!session.available()||!session.approved()||session.needsSetup()||UserSpace.needsChoice(getApplicationContext(),session.identity())){
            frame.removeAllViews();
            sync.panel.gate(frame,"");
            presentRegistration();
            return;
        }
        try{space=UserSpace.open(getApplicationContext(),session.identity());}
        catch(RuntimeException e){toast("本机资料未能打开，请检查存储空间。");finish();return;}
        sync.close();
        frame.removeAllViews();
        getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        host=space.prefix+"appassets.androidplatform.net";
        data=FolderBackup.get(space);
        data.bind(this);
        access=new AiAccess(this);
        planner=new DeepSeekClient(this,this::plannerResult);
        try{
            web=new WebView(this);
            configure();
            // The WebView is a hidden, offline computation host only. It never accepts input.
            web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            web.setFocusable(false);web.setVisibility(View.INVISIBLE);
            frame.addView(web,1,1);
            pocket=new Pocket(this,frame,web);
            sync=new SyncManager(this,data.store);
            web.loadUrl(homeUrl());
            if(inFront){sync.foreground(true);access.foreground(true);scheduleInvite(200);}
        }catch(RuntimeException error){
            loading.setTextSize(16);
            loading.setText("请在系统设置中启用或更新 Android System WebView，再重新打开旅行手记。");
        }
        frame.addView(loading,ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT);
    }

    private boolean local(Uri u){
        return u!=null && "https".equals(u.getScheme()) && host.equals(u.getEncodedAuthority());
    }
    private boolean page(Uri u){
        return local(u)&&("/index.html".equals(u.getEncodedPath())||"/nanao.html".equals(u.getEncodedPath()));
    }
    private static WebResourceResponse denied(){
        return new WebResourceResponse("text/plain","utf-8",403,"Forbidden",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
    }
    private WebResourceResponse asset(WebResourceRequest req){
        Uri uri=req.getUrl();
        if(!local(uri)||!"GET".equals(req.getMethod()))return denied();
        String path=uri.getEncodedPath();
        if(path==null||!path.matches("/[a-zA-Z0-9_/.-]+")||path.contains("..")||path.contains("//"))return denied();
        String mime;
        if(page(uri)&&req.isForMainFrame())mime="text/html";
        else if(req.isForMainFrame())return denied();
        else if(path.endsWith(".js"))mime="application/javascript";
        else if(path.endsWith(".css"))mime="text/css";
        else if(path.endsWith(".json"))mime="application/json";
        else if(path.endsWith(".jpg")||path.endsWith(".jpeg"))mime="image/jpeg";
        else if(path.endsWith(".png"))mime="image/png";
        else if(path.endsWith(".webp"))mime="image/webp";
        else if(path.endsWith(".svg"))mime="image/svg+xml";
        else if(path.endsWith(".woff2"))mime="font/woff2";
        else return denied();
        try{
            return new WebResourceResponse(mime,mime.startsWith("image/")||mime.startsWith("font/")?null:"utf-8",
                200,"OK",Collections.singletonMap("Cache-Control","no-store"),getAssets().open(path.substring(1)));
        }catch(IOException e){return denied();}
    }
    @SuppressLint("SetJavaScriptEnabled")
    private void configure(){
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setGeolocationEnabled(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setBlockNetworkLoads(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.addJavascriptInterface(new Bridge(),"Native");
        web.setWebViewClient(new WebViewClient(){
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap icon){
                changingPage=true;
                planner.resetPage();
                if(pocket!=null)pocket.pageStart();
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request){
                return asset(request);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request){
                if(!request.isForMainFrame())return true;
                Uri uri=request.getUrl();
                if(page(uri))return false;
                if(!local(uri)&&request.hasGesture()&&"https".equals(uri.getScheme())&&uri.getHost()!=null){
                    try{
                        startActivity(new Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE));
                    }catch(RuntimeException e){event("message","未找到可以打开此链接的应用。");}
                }
                return true;
            }
            @Override public void onPageFinished(WebView view,String url){
                if(!page(Uri.parse(url)))return;
                view.evaluateJavascript("typeof window.mobileAction==='function' && typeof Object.hasOwn==='function'"+
                        " && typeof Array.prototype.at==='function'",ok->{
                    if(web==null||!url.equals(view.getUrl()))return;
                    if("true".equals(ok)){
                        changingPage=false;
                        loading.setVisibility(View.GONE);
                        view.evaluateJavascript("window.refreshApp&&window.refreshApp()",null);
                        return;
                    }
                    loading.setTextSize(16);
                    loading.setText("旅行库未能启动，请点此重试。\n若仍无法打开，请更新 Android System WebView。");
                    loading.setOnClickListener(v->web.loadUrl(homeUrl()));
                    loading.setVisibility(View.VISIBLE);
                });
            }
            @Override public void onReceivedError(WebView view,WebResourceRequest request,WebResourceError error){
                if(!request.isForMainFrame())return;
                loading.setVisibility(View.VISIBLE);
                loading.setTextSize(16);
                loading.setText("暂时无法打开旅行，请点此重试。");
                loading.setOnClickListener(v->web.loadUrl(homeUrl()));
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            // These prompts are only used by the two packaged offline documents.
            @Override public boolean onJsConfirm(WebView v,String url,String message,android.webkit.JsResult result){
                if(!page(Uri.parse(url))||isFinishing()||isDestroyed()){result.cancel();return true;}
                boolean deletion=message.startsWith("删除");
                android.app.AlertDialog box=new android.app.AlertDialog.Builder(MainActivity.this)
                    .setTitle(deletion?"删除这笔支出？":"确认操作")
                    .setMessage(message).setNegativeButton("取消",(dlg,which)->result.cancel())
                    .setPositiveButton(deletion?"删除":"确定",(dlg,which)->result.confirm())
                    .setOnCancelListener(dlg->result.cancel()).show();
                if(deletion)box.getButton(android.app.AlertDialog.BUTTON_POSITIVE).setTextColor(Kit.RED);
                return true;
            }
            @Override public boolean onJsAlert(WebView v,String url,String message,android.webkit.JsResult result){
                if(!page(Uri.parse(url))||isFinishing()||isDestroyed()){result.cancel();return true;}
                new android.app.AlertDialog.Builder(MainActivity.this).setTitle("旅行手记")
                    .setMessage(message).setPositiveButton("知道了",(dlg,which)->result.confirm())
                    .setOnCancelListener(dlg->result.cancel()).show();
                return true;
            }
            @Override public boolean onJsPrompt(WebView v,String url,String message,String initial,android.webkit.JsPromptResult result){
                if(!page(Uri.parse(url))||isFinishing()||isDestroyed()){result.cancel();return true;}
                android.widget.EditText input=new android.widget.EditText(MainActivity.this);
                input.setSingleLine();input.setInputType(android.text.InputType.TYPE_CLASS_NUMBER|android.text.InputType.TYPE_NUMBER_FLAG_DECIMAL);
                input.setText(initial);input.setSelectAllOnFocus(true);
                int gap=Math.round(getResources().getDisplayMetrics().density*22);
                FrameLayout field=new FrameLayout(MainActivity.this);field.setPadding(gap,gap/2,gap,0);
                field.addView(input,ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.WRAP_CONTENT);
                new android.app.AlertDialog.Builder(MainActivity.this).setTitle("调整预算").setMessage(message)
                    .setView(field).setNegativeButton("取消",(dlg,which)->result.cancel())
                    .setPositiveButton("保存",(dlg,which)->result.confirm(input.getText().toString()))
                    .setOnCancelListener(dlg->result.cancel()).show();
                return true;
            }

        });
    }
    private void back(){
        if(locking)return;
        if(locked()){if(sync==null||!sync.panel.gateBack())finish();return;}
        if(pocket!=null&&pocket.chatBack())return;
        if(web==null||loading.getVisibility()==View.VISIBLE){finish();return;}
        web.evaluateJavascript("(function(){if(typeof window.tripBack==='function'){window.tripBack();return true;}return false;})()",ok->{
            if(!"true".equals(ok))finish();
        });
    }
    @Override public void onBackPressed(){back();}
    @Override public void onConfigurationChanged(android.content.res.Configuration c){
        super.onConfigurationChanged(c);
        if(pocket!=null)pocket.resize();
    }
    @Override protected void onNewIntent(Intent next){
        super.onNewIntent(next);
        readInvitation(next);
        presentRegistration();
        if(locked()&&invited())toast("已收到旅行邀请，请先登录。");
        scheduleInvite(0);
    }
    private void readInvitation(Intent in){
        if(in==null||!Intent.ACTION_VIEW.equals(in.getAction()))return;
        String url=in.getDataString();
        in.setData(null);
        setIntent(new Intent(this,MainActivity.class).setAction(Intent.ACTION_MAIN));
        if((in.getFlags()&Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)!=0)return;
        TripInvite.Registration invite=TripInvite.registrationView(url);
        if(invite!=null){pendingRegistration=invite;return;}
        String code=TripInvite.fromView(AccountStore.selected(getApplicationContext()),url);
        if(code.isEmpty()){toast("邀请链接不完整，请复制完整链接或使用邀请码。");return;}
        queueInvitation(code,false);
    }
    private void presentRegistration(){
        if(pendingRegistration==null||!inFront||locking||sync==null||isFinishing()||isDestroyed())return;
        if(locked()&&!sync.panel.showing())return; // Login bootstrap still in progress.
        TripInvite.Registration invite=pendingRegistration;pendingRegistration=null;
        sync.panel.offerRegistration(invite);
    }
    // Rebind the login gate to the selected service entirely in memory. No
    // draft, credential or pending travel invitation is sent to another host.
    void registerAtSelectedService(SyncManager previous,String code){
        if(!locked()||locking||sync!=previous||isFinishing()||isDestroyed())return;
        if(!previous.account.origin.equals(AccountStore.selected(getApplicationContext()))){
            incoming="";manualJoin=false;
        }
        sync.close();
        sync=new SyncManager(this,null);
        frame.removeAllViews();
        sync.panel.gate(frame,code);
        sync.foreground(inFront);
    }
    void scanInvite(){
        if(!readyForSharing(true)||sync==null||sync.panel.showing()||pending!=0)return;
        try{startActivityForResult(new Intent(this,ScanActivity.class),SCAN_INVITE);}
        catch(android.content.ActivityNotFoundException e){queueInvitation("",true);}
    }
    void scanSetup(java.util.function.Consumer<String> done){
        if(locking||pending!=0||setupResult!=null)return;
        setupResult=done;
        try{startActivityForResult(new Intent(this,ScanActivity.class).putExtra("setup",true),SCAN_SETUP);}
        catch(android.content.ActivityNotFoundException e){setupResult=null;toast("请手动粘贴服务器地址。");}
    }
    private void queueInvitation(String code,boolean manual){
        manualJoin=manual;incoming=code;explainedWait=false;
        inviteReceived=android.os.SystemClock.elapsedRealtime();
        scheduleInvite(80);
    }
    private void scheduleInvite(long delay){
        if(web==null||!inFront||(!manualJoin&&incoming.isEmpty()))return;
        web.removeCallbacks(invitation);
        web.postDelayed(invitation,delay);
    }
    private void presentInvitation(){
        if((!manualJoin&&incoming.isEmpty())||!inFront||web==null||sync==null||isFinishing()||isDestroyed())return;
        long elapsed=android.os.SystemClock.elapsedRealtime()-inviteReceived;
        if(elapsed>15*60*1000L){manualJoin=false;incoming="";toast("请向发起人索取新的邀请。");return;}
        if(!changingPage&&readyForSharing(true)&&!sync.panel.showing()){
            JSONArray rows=pocket.inviteRows();
            if(rows!=null){
                if(manualJoin?sync.panel.openManual(rows):sync.panel.openInvite(rows,incoming)){
                    incoming="";manualJoin=false;return;
                }
            }else{
                // Joining writes to the library. Leave a trip only when its editor
                // has closed and the local engine reports all operations safe.
                String action=islandId()==null?"home":"is:exit";
                web.evaluateJavascript("if(window.mobileAction&&window.tripSync?.safe())window.mobileAction('"+action+"',{})",null);
            }
        }
        if(elapsed>3500&&!explainedWait&&!changingPage){
            explainedWait=true;toast("收到同行邀请，请先完成编辑并返回旅行库。");
        }
        scheduleInvite(elapsed<4000?200:1000);
    }
    @Override protected void onResume(){
        super.onResume();inFront=true;scheduleInvite(80);presentRegistration();
        if(access!=null)access.foreground(true);
    }
    @Override protected void onPause(){
        inFront=false;if(web!=null)web.removeCallbacks(invitation);
        if(access!=null)access.foreground(false);
        super.onPause();
    }
    JSONArray accountRows(){return pocket.inviteRows();}
    SyncManager sharing(){return sync;}
    void showSync(JSONArray rows){if(sync!=null)sync.panel.open(rows);}
    String islandId(){
        Uri uri=Uri.parse(String.valueOf(web.getUrl()));
        return "/nanao.html".equals(uri.getPath())?uri.getQueryParameter("id"):null;
    }
    boolean canRecover(SyncManager owner,String id){
        return sync==owner&&!isFinishing()&&!isDestroyed()&&!locked()&&owner.account.available()
            &&owner.panel.reviewing(id)&&pocket.ledgerOpen(id);
    }
    boolean readyForSharing(boolean auto){
        return plannerPage()&&loading.getVisibility()!=View.VISIBLE&&pocket.syncReady()
            &&(!auto||hasWindowFocus());
    }
    // Pass large payloads via temporary Native.part slots. Only normalized travel data,
    // never the server address, invite, device token or administrator key, enters JS.
    void evalSync(String method,Object[] args,java.util.function.Consumer<String> callback){
        if(!method.matches("snapshot|plan|apply|review|recover")){callback.accept(null);return;}
        int token=nextToken.incrementAndGet();
        JSONArray list=new JSONArray();
        for(Object a:args)list.put(a);
        String payload=list.toString();
        inbox.put(token,payload);syncResults.put(token,"");
        boolean archive=method.equals("apply")&&args.length==4&&"".equals(args[0])&&Boolean.TRUE.equals(args[3]);
        String js="(()=>{try{const s=window.tripSync;if(!s)return;let a=[];for(let i=0;i<"+payload.length()+
            ";i+=131072)a.push(Native.part("+token+",i));const args=JSON.parse(a.join(''));if(!s.safe("+(archive?"undefined":"args[0]")+"))return;"+
            (method.equals("apply")?"if(!Native.canApplySync())return;":"")+
            "Native.syncResult("+token+",s."+method+"(...args));}catch(e){Native.syncResult("+token+
            ",'!'+String(e.message||'无法应用共享数据').slice(0,110))}})()";
        web.evaluateJavascript(js,result->{inbox.remove(token);callback.accept(syncResults.remove(token));});
    }
    @Override protected void onStart(){
        super.onStart();
        if(sync!=null)sync.foreground(true);
    }
    @Override protected void onStop(){
        if(sync!=null)sync.foreground(false);
        super.onStop();
        if(data!=null)data.flushOnStop();
    }
    @Override protected void onDestroy(){
        incoming="";pendingRegistration=null;
        if(web!=null)web.removeCallbacks(invitation);
        if(sync!=null)sync.close();
        syncResults.clear();
        if(pocket!=null)pocket.close();
        if(planner!=null)planner.close();
        if(access!=null)access.close();
        if(web!=null){
            web.removeJavascriptInterface("Native");
            if(web.getParent()!=null)((ViewGroup)web.getParent()).removeView(web);
            web.destroy();
            web=null;
        }
        inbox.clear();
        exportData=null;
        super.onDestroy();
    }
    private static String quote(String value){
        return JSONObject.quote(value).replace("\u2028","\\u2028").replace("\u2029","\\u2029");
    }
    private boolean plannerPage(){
        return !locking && web!=null && !isFinishing() && !isDestroyed() && page(Uri.parse(String.valueOf(web.getUrl())));
    }
    private void onPlannerPage(Runnable task){
        final long generation=planner.generation();
        runOnUiThread(()->{if(plannerPage() && generation==planner.generation())task.run();});
    }
    /** JSON only. The renderer never receives credentials, raw API errors or hidden reasoning. */
    private void plannerResult(String payload){
        if(!plannerPage())return;
        web.evaluateJavascript("if(typeof window.onDeepSeek==='function')window.onDeepSeek(JSON.parse("+quote(payload)+"));",null);
    }
    /** Never put an untrusted archive or user-supplied file directly into executable JS. */
    void event(String type,String payload){
        runOnUiThread(()->{
            if(web==null||isFinishing()||isDestroyed()||!page(Uri.parse(String.valueOf(web.getUrl()))))return;
            if(type.equals("restore")||type.equals("import")||type.equals("islandFile")||type.startsWith("photo/")){
                int token=nextToken.incrementAndGet();
                inbox.put(token,payload);
                String js="(function(){if(typeof window.onNative!=='function')return false;"+
                        "var chunks=[];for(var p=0;p<"+payload.length()+";p+=131072)chunks.push(Native.part("+token+",p));"+
                        "window.onNative("+quote(type)+",chunks.join(''));return true;})()";
                web.evaluateJavascript(js,result->{
                    inbox.remove(token);
                    if(!"true".equals(result))toast("导入未完成，请返回旅行库重试。");
                });
            }else{
                web.evaluateJavascript("(function(){if(typeof window.onNative!=='function')return false;window.onNative("+
                        quote(type)+","+quote(payload)+");return true;})()",ok->{
                    if(type.equals("message")&&!"true".equals(ok))toast(payload);
                });
            }
        });
    }
    private void toast(String msg){Toast.makeText(getApplicationContext(),msg,Toast.LENGTH_LONG).show();}
    private boolean open(Intent request,int code){
        if(pending!=0||isFinishing())return false;
        pending=code;
        try{startActivityForResult(request,code);return true;}
        catch(RuntimeException e){pending=0;event("message","无法打开系统文件管理器，请检查系统文件应用。");return false;}
    }
    private void pick(int code){
        Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
        if(code==RESTORE&&data.tree()!=null){
            Uri tree=data.tree();
            i.putExtra(DocumentsContract.EXTRA_INITIAL_URI,DocumentsContract.buildDocumentUriUsingTree(tree,DocumentsContract.getTreeDocumentId(tree)));
        }
        open(i,code);
    }
    private void export(String name,String mime,String content,boolean zip){
        if(content==null||content.length()>TravelStore.LIBRARY_LIMIT||name==null||name.length()>255||
                name.contains("/")||name.contains("\\")||name.contains("\0")){
            event("message","请核对文件名称和导出大小。");
            return;
        }
        String safe=name.toLowerCase(Locale.ROOT);
        String type=zip?"application/zip":safe.endsWith(".json")?"application/json":safe.endsWith(".html")?"text/html":
                safe.endsWith(".csv")?"text/csv":safe.endsWith(".txt")?"text/plain":null;
        if(type==null){event("message","不支持该导出类型。");return;}
        runOnUiThread(()->{
            Intent create=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(type).putExtra(Intent.EXTRA_TITLE,name);
            if(open(create,EXPORT)){
                exportData=content;
                zipOut=zip;
            }
        });
    }
    @Override protected void onActivityResult(int request,int result,Intent intent){
        super.onActivityResult(request,result,intent);
        if(request==SCAN_SETUP){
            java.util.function.Consumer<String> done=setupResult;setupResult=null;
            if(!locking&&done!=null&&result==RESULT_OK&&intent!=null){
                String address=TripInvite.configuration(intent.getStringExtra("address"));
                intent.removeExtra("address");
                if(!address.isEmpty())done.accept(address);
            }
            return;
        }
        if(locked()||locking)return;
        if(request==SCAN_INVITE){
            // Only this private activity can return an invite. Check the code
            // again, strip transient extras, then use the normal confirmation.
            if(result==RESULT_FIRST_USER)queueInvitation("",true);
            else if(result==RESULT_OK&&intent!=null){
                String code=intent.getStringExtra("code");
                intent.removeExtra("code");
                if(InviteDecoder.valid(code)&&sync.account.origin.equals(intent.getStringExtra("service")))queueInvitation(code,false);
                else toast("未识别到有效的旅行邀请。");
            }
            return;
        }
        if(request!=pending||pending==0)return;
        pending=0;
        Uri uri=result==RESULT_OK&&intent!=null?intent.getData():null;
        if(uri==null&&(request==PHOTO||request==ISLAND_BACKUP))return;
        if(uri==null){
            exportData=null;
            event("message","已取消，未更改任何文件。");
            return;
        }
        if(request==PICK_DIR){data.setFolder(uri,intent.getFlags());return;}
        final long photoForm=targetForm;
        final String content=exportData;
        final boolean zip=zipOut;
        exportData=null;
        data.io.execute(()->{
            try{
                if(request==PHOTO){
                    event("photo/"+photoForm,LocalPhoto.read(getContentResolver(),uri));
                }else if(request==ISLAND_BACKUP){
                    event("islandFile",TripFiles.read(getContentResolver(),uri,true));
                }else if(request==EXPORT){
                    TripFiles.export(getContentResolver(),uri,content,zip);
                    event("message","文件已保存。");
                }else{
                    String raw=TripFiles.read(getContentResolver(),uri,request==RESTORE);
                    event(request==RESTORE?"restore":"import",raw);
                }
            }catch(Exception e){
                event("message",request==EXPORT?"导出失败，请检查可用空间和保存位置。":
                    "读取失败，请检查文件格式、大小及权限。");
            }catch(OutOfMemoryError e){
                event("message","文件过大，请减小照片或分次导入。");
            }
        });
    }

    public final class Bridge {
        @JavascriptInterface public void mobile(String state){
            onPlannerPage(()->{ if(pocket!=null)pocket.render(state); });
        }
        @JavascriptInterface public void newCloudTrip(String local){
            onPlannerPage(()->{if(sync!=null&&local!=null&&local.matches("[a-zA-Z0-9_-]{1,100}"))sync.queueNew(local);});
        }
        @JavascriptInterface public void showUndo(String message){
            onPlannerPage(()->{if(pocket!=null)pocket.showUndo(message);});
        }
        @JavascriptInterface public void notice(String message){
            onPlannerPage(()->{if(message!=null&&!message.isEmpty())android.widget.Toast.makeText(MainActivity.this,message,android.widget.Toast.LENGTH_SHORT).show();});
        }
        @JavascriptInterface public boolean aiHasKey(){return planner.hasKey();}
        @JavascriptInterface public boolean aiWebSearch(){return access.webSearch();}
        @JavascriptInterface public boolean aiSetWebSearch(boolean enabled){return access.setWebSearch(enabled);}
        @JavascriptInterface public boolean aiThinking(){return access.thinking();}
        @JavascriptInterface public boolean aiSetThinking(boolean enabled){return access.setThinking(enabled);}
        @JavascriptInterface public boolean aiShared(){return access.shared();}
        @JavascriptInterface public boolean aiPersonal(){return access.personalKey();}
        @JavascriptInterface public void aiEditKey(){onPlannerPage(planner::editKey);}
        @JavascriptInterface public void aiEraseKey(){onPlannerPage(planner::eraseKey);}
        @JavascriptInterface public void aiRequest(String id,String model,String system,String user,int maxTokens){
            onPlannerPage(()->planner.request(id,model,system,user,maxTokens,false));
        }
        @JavascriptInterface public void aiTest(String id){
            onPlannerPage(()->planner.request(id,"","","",0,true));
        }
        @JavascriptInterface public void aiCancel(String id){onPlannerPage(()->planner.cancel(id));}
        // A local editor may have opened since the network response queued
        // the WebView evaluation. Read only volatile flags on this thread.
        @JavascriptInterface public boolean canApplySync(){
            Pocket current=pocket;
            return current!=null&&current.syncReady();
        }
        @JavascriptInterface public String planAccess(String id){
            SyncManager current=sync;
            return current==null?"viewer":current.planAccess(id);
        }
        @JavascriptInterface public String author(){
            SyncManager current=sync;
            if(current!=null&&current.account.available()){
                String display=current.account.nickname().trim();
                if(!display.isEmpty()&&!display.equalsIgnoreCase(current.account.name()))return display;
            }
            return "安卓用户";
        }
        @JavascriptInterface public String read(String key){return data.store.read(key);}
        @JavascriptInterface public String keys(){return data.store.keys();}
        @JavascriptInterface public boolean write(String key,String value){
            try{if(data.store.write(key,value))data.changed();return true;}
            catch(Exception e){event("message","本地保存失败，请检查存储空间或缩小文件。");return false;}
        }
        @JavascriptInterface public boolean remove(String key){
            try{if(data.store.remove(key))data.changed();return true;}
            catch(Exception e){event("message","删除失败，原始数据已保留。");return false;}
        }
        @JavascriptInterface public boolean replaceAll(String valuesJson){
            try{data.store.replace(valuesJson);data.changed();return true;}
            catch(Exception e){event("message","恢复失败，数据库未替换。");return false;}
        }
        @JavascriptInterface public boolean restoreLibrary(String values,String chats,String hash){
            if(chats==null||hash==null)return false;
            try{data.store.replace(values,chats,hash);data.changed();return true;}
            catch(Exception e){return false;}
        }
        @JavascriptInterface public String folder(){return data.folder();}
        @JavascriptInterface public boolean backupFailed(){return data.failed();}
        @JavascriptInterface public String lastBackup(){return data.last();}
        @JavascriptInterface public void clearFolder(){data.clear();}
        @JavascriptInterface public void backup(){data.backup();}
        @JavascriptInterface public void chooseFolder(){
            runOnUiThread(()->open(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION|
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION|Intent.FLAG_GRANT_PREFIX_URI_PERMISSION),PICK_DIR));
        }
        @JavascriptInterface public void exportFile(String name,String mime,String content){export(name,mime,content,false);}
        @JavascriptInterface public void exportZip(String name,String content){export(name,"application/zip",content,true);}
        @JavascriptInterface public void choosePhoto(int form){
            onPlannerPage(()->{
                if(pending!=0)return;
                targetForm=form;
                open(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"),PHOTO);
            });
        }
        @JavascriptInterface public void islandFile(){onPlannerPage(()->pick(ISLAND_BACKUP));}
        @JavascriptInterface public void importFile(){runOnUiThread(()->pick(IMPORT));}
        @JavascriptInterface public void restore(){runOnUiThread(()->pick(RESTORE));}
        @JavascriptInterface public void exit(){runOnUiThread(()->finish());}
        @JavascriptInterface public void syncResult(int token,String value){
            // A partial merge can contain four snapshots including escaped JSON.
            if(value!=null)syncResults.replace(token,value.length()<=48*1024*1024?value:"!本次合并数据过大，请先导出备份。");
        }
        @JavascriptInterface public String part(int token,int offset){
            String value=inbox.get(token);
            if(value==null||offset<0||offset>=value.length())return "";
            return value.substring(offset,Math.min(value.length(),offset+131072));
        }
    }
}
