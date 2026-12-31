package cn.niko.tripbook;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.Gravity;
import android.view.TextureView;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.io.IOException;
import java.io.InputStream;
import static cn.niko.tripbook.Kit.*;

/** Local-only scanner. The main activity always asks for confirmation before joining. */
public final class ScanActivity extends Activity implements ScanCamera.Listener {
    private static final int PHOTO=31,PERMISSION=32;
    private static final int PINE=0xff132e42,SOFT=0xffe8f1ff,MINT=0xff9bd2ff;
    private final HandlerThread thread=new HandlerThread("TripBookScan");
    private Handler worker;
    private Kit kit;
    private TextureView surface;
    private View guide;
    private ScrollView fallback;
    private TextView lamp,retry,info,status;
    private ScanCamera camera;
    private boolean active,choosing,reading,done,requested,asking,torch;
    private long warningUntil;
    private String pending;
    private boolean setup;
    private String origin;
    private String guide(){return setup?"请扫描注册链接或服务器配置二维码":"把旅伴的邀请二维码放入框内";}
    private String alternative(){return setup?"也可以选择配置截图，或手动粘贴地址":"也可以选择邀请截图，或粘贴邀请链接";}
    private boolean permitted(){return checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED;}

    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        setup=getIntent().getBooleanExtra("setup",false);
        origin=AccountStore.selected(getApplicationContext());
        if(setup)getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        thread.start();worker=new Handler(thread.getLooper());
        kit=new Kit(this,null);
        requested=state!=null&&state.getBoolean("requested");
        choosing=state!=null&&state.getBoolean("choosing");
        LinearLayout root=kit.col();root.setBackgroundColor(PINE);
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v,insets)->{
                android.graphics.Insets pad=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
                v.setPadding(pad.left,pad.top,pad.right,pad.bottom);
                return WindowInsets.CONSUMED;
            });
        }else{
            getWindow().setStatusBarColor(PINE);
            getWindow().setNavigationBarColor(PINE);
        }
        setContentView(root);
        if(Build.VERSION.SDK_INT>=30){
            WindowInsetsController bars=getWindow().getInsetsController();
            if(bars!=null)bars.setSystemBarsAppearance(0,WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|
                    WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
        }else getWindow().getDecorView().setSystemUiVisibility(0);

        LinearLayout top=kit.row();kit.pad(top,9,4);
        TextView cancel=button("返回",PINE,WHITE,this::finish);
        TextView title=kit.text(setup?"导入服务器":"扫一扫",18,WHITE,true);title.setGravity(Gravity.CENTER);
        lamp=button("补光灯",PINE,MINT,this::toggle);
        lamp.setVisibility(View.INVISIBLE);
        top.addView(cancel,kit.dp(82),WRAP);kit.flex(top,title);top.addView(lamp,kit.dp(82),WRAP);kit.add(root,top);

        FrameLayout area=new FrameLayout(this);area.setBackgroundColor(0xff0a1d34);
        surface=new TextureView(this);area.addView(surface,MATCH,MATCH);
        guide=new FrameGuide();guide.setVisibility(View.GONE);area.addView(guide,MATCH,MATCH);
        fallback=new ScrollView(this);fallback.setFillViewport(true);fallback.setBackgroundColor(0xff0a1d34);
        LinearLayout controls=kit.col();controls.setGravity(Gravity.CENTER);kit.pad(controls,22,10);
        controls.addView(kit.icon("camera",36,MINT),kit.dp(38),kit.dp(38));
        info=kit.text("准备相机…",15,SOFT,true);info.setGravity(Gravity.CENTER);kit.add(controls,info,12);
        retry=button("开启相机",SOFT,PINE,this::request);retry.setVisibility(View.GONE);kit.add(controls,retry,13);
        fallback.addView(controls,MATCH,WRAP);area.addView(fallback,MATCH,MATCH);
        root.addView(area,new LinearLayout.LayoutParams(MATCH,0,1));
        LinearLayout bottom=kit.col();kit.pad(bottom,18,14);
        status=kit.text(guide(),14,WHITE,false);status.setGravity(Gravity.CENTER);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        kit.add(bottom,status);
        LinearLayout options=kit.row();
        kit.flex(options,button("相册识别",MINT,PINE,this::selectPicture));
        kit.gap(options,12);
        kit.flex(options,button("手动粘贴",0xff284a76,WHITE,()->finishWith(RESULT_FIRST_USER,null)));
        kit.add(bottom,options,13);kit.add(root,bottom);
    }
    private TextView button(String title,int bg,int color,Runnable action){
        TextView btn=kit.btn(title,null,false);
        btn.setTextColor(color);kit.bg(btn,bg,14);kit.pad(btn,6,10);btn.setMinHeight(kit.dp(46));
        kit.touch(btn);btn.setOnClickListener(v->action.run());return btn;
    }
    @Override protected void onSaveInstanceState(Bundle state){
        state.putBoolean("requested",requested);
        state.putBoolean("choosing",choosing);
        super.onSaveInstanceState(state);
    }
    @Override public void onConfigurationChanged(Configuration config){
        super.onConfigurationChanged(config);
        surface.post(()->{if(camera!=null)camera.transform();});
    }
    @Override protected void onResume(){
        super.onResume();active=true;
        if(pending!=null){
            String result=pending;pending=null;decoded(result);
        }
        update();
    }
    @Override protected void onPause(){
        active=false;stop();super.onPause();
    }
    @Override protected void onDestroy(){
        done=true;stop();thread.quitSafely();super.onDestroy();
    }
    private void stop(){
        if(camera!=null){camera.close();camera=null;}
        torch=false;lamp.setText("补光灯");lamp.setVisibility(View.INVISIBLE);
        guide.setVisibility(View.GONE);
    }
    private void update(){
        if(!active||done||choosing||reading||asking||camera!=null)return;
        if(permitted()){
            fallback.setVisibility(View.VISIBLE);retry.setVisibility(View.GONE);info.setText("正在打开相机…");
            camera=new ScanCamera(surface,worker,this,new InviteDecoder(origin,setup));
            camera.start();
        }else if(!requested)request();
        else unavailable("未获得相机权限",shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)?"开启相机":"前往设置");
    }
    private void request(){
        if(asking||reading||done)return;
        if(permitted()){update();return;}
        if(requested&&!shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)){
            try{
                startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package",getPackageName(),null)));return;
            }catch(RuntimeException ignored){/* Fall back to the standard permission request. */}
        }
        requested=asking=true;
        requestPermissions(new String[]{Manifest.permission.CAMERA},PERMISSION);
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] grants){
        super.onRequestPermissionsResult(code,permissions,grants);
        if(code==PERMISSION){asking=false;update();}
    }
    private void unavailable(String message,String button){
        stop();
        fallback.setVisibility(View.VISIBLE);info.setText(message);
        retry.setText(button);retry.setVisibility(View.VISIBLE);
        setHint(alternative());
    }
    private void toggle(){
        if(camera!=null&&camera.torch(!torch)){
            torch=!torch;lamp.setText(torch?"关闭灯":"补光灯");
        }else warn("暂时无法开启补光灯");
    }
    @Override public void available(boolean flash){
        fallback.setVisibility(View.GONE);guide.setVisibility(View.VISIBLE);
        lamp.setVisibility(flash?View.VISIBLE:View.INVISIBLE);setHint(guide());
    }
    @Override public void failed(){unavailable("相机暂时不可用","重试相机");}
    private void setHint(String text){
        if(warningUntil>SystemClock.elapsedRealtime())return;
        status.setText(text);status.setTextColor(WHITE);
    }
    private void warn(String message){
        warningUntil=SystemClock.elapsedRealtime()+3500;
        status.setTextColor(0xffffde9c);status.setText(message);
        status.removeCallbacks(clearWarning);status.postDelayed(clearWarning,3600);
    }
    private final Runnable clearWarning=()->{
        if(active&&!done&&!reading)setHint(camera==null?alternative():guide());
    };
    @Override public void decoded(String result){
        if(done)return;
        if(!active){pending=result;return;}
        if(setup){
            String address=TripInvite.configuration(result);
            if(!address.isEmpty())finishWith(RESULT_OK,new Intent().putExtra("address",address));
            else warn("请扫描注册链接或服务器配置码，旅行邀请不能用来切换服务");
        }else if(InviteDecoder.valid(result))finishWith(RESULT_OK,new Intent().putExtra("code",result).putExtra("service",origin));
        else if(InviteDecoder.OTHER.equals(result))warn("这份邀请来自其他服务，请先核对账号服务器");
        else if(InviteDecoder.INVALID.equals(result))warn("这不是旅行手记的有效邀请，请重新扫码");
        else warn("未识别到邀请二维码，请选择清晰、完整的截图");
    }
    private void finishWith(int result,Intent data){
        if(done)return;
        done=true;stop();setResult(result,data);finish();
    }
    private void selectPicture(){
        if(done||choosing||reading)return;
        choosing=true;stop();
        try{
            startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"),PHOTO);
        }catch(RuntimeException error){choosing=false;warn("无法打开系统相册，请尝试手动粘贴");update();}
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request!=PHOTO||done)return;
        choosing=false;
        Uri source=result==RESULT_OK&&data!=null?data.getData():null;
        if(source==null){update();return;}
        if(!"content".equals(source.getScheme())){warn("请从系统相册选择图片");update();return;}
        reading=true;
        info.setText("正在本机识别图片…");retry.setVisibility(View.GONE);fallback.setVisibility(View.VISIBLE);
        worker.post(()->{
            String decoded;
            try{decoded=decodePicture(source);}
            catch(IOException|RuntimeException|OutOfMemoryError rejected){decoded="";}
            String text=decoded;
            runOnUiThread(()->{
                if(done)return;
                reading=false;decoded(text);update();
            });
        });
    }
    private String decodePicture(Uri uri)throws IOException{
        BitmapFactory.Options opt=new BitmapFactory.Options();
        opt.inJustDecodeBounds=true;
        try(InputStream stream=getContentResolver().openInputStream(uri)){BitmapFactory.decodeStream(stream,null,opt);}
        int edge=Math.max(opt.outWidth,opt.outHeight);
        if(edge>65536||Math.min(opt.outWidth,opt.outHeight)<32)return "";
        opt.inSampleSize=1;
        while(edge/opt.inSampleSize>2400||
                (long)(opt.outWidth/opt.inSampleSize)*(opt.outHeight/opt.inSampleSize)>3000000L)opt.inSampleSize*=2;
        opt.inJustDecodeBounds=false;opt.inPreferredConfig=Bitmap.Config.ARGB_8888;
        Bitmap bitmap;
        try(InputStream stream=getContentResolver().openInputStream(uri)){bitmap=BitmapFactory.decodeStream(stream,null,opt);}
        if(bitmap==null)return "";
        int width=bitmap.getWidth(),height=bitmap.getHeight();
        byte[] gray;
        try{
            if((long)width*height>3200000L)return "";
            gray=new byte[width*height];
            int[] row=new int[width];
            for(int y=0;y<height;y++){
                bitmap.getPixels(row,0,width,0,y,width,1);
                for(int x=0;x<width;x++){
                    int c=row[x];
                    gray[y*width+x]=(byte)(Color.alpha(c)<100?255:
                            (Color.red(c)+2*Color.green(c)+Color.blue(c))/4);
                }
            }
        }finally{bitmap.recycle();}
        return new InviteDecoder(origin,setup).photo(gray,width,height);
    }

    private final class FrameGuide extends View {
        private final Paint ink=new Paint(Paint.ANTI_ALIAS_FLAG);
        FrameGuide(){super(ScanActivity.this);setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);}
        @Override protected void onDraw(Canvas c){
            int w=getWidth(),h=getHeight();
            float side=Math.min(kit.dp(330),.80f*Math.min(w,h));
            float l=(w-side)/2,t=(h-side)/2,r=l+side,b=t+side;
            ink.setColor(0x80071629);
            c.drawRect(0,0,w,t,ink);c.drawRect(0,b,w,h,ink);c.drawRect(0,t,l,b,ink);c.drawRect(r,t,w,b,ink);
            ink.setColor(MINT);ink.setStrokeWidth(kit.dp(4));ink.setStrokeCap(Paint.Cap.ROUND);
            float arm=Math.min(kit.dp(26),side*.15f);
            for(int x=0;x<2;x++)for(int y=0;y<2;y++){
                float a=x==0?l:r,d=y==0?t:b;
                c.drawLine(a,d,a+(1-2*x)*arm,d,ink);c.drawLine(a,d,a,d+(1-2*y)*arm,ink);
            }
        }
    }
}
