package cn.niko.tripbook;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.FrameLayout;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/**
 * One active user request per page. The UI thread owns job identity and delivery.
 * Work finishing after a cancel, page change, timeout, or destruction is ignored.
 */
final class DeepSeekClient {
    private final Activity activity;
    private final Consumer<String> callback;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final ExecutorService workers=Executors.newFixedThreadPool(2);
    private final DeepSeekVault vault;
    private final AiAccess access;
    private volatile long generation;
    private boolean closed,changingKey;
    private AlertDialog editor;
    private Job active;

    DeepSeekClient(Activity context,Consumer<String> result){
        activity=context;
        access=((MainActivity)context).aiAccess();
        callback=result;
        vault=new DeepSeekVault(UserSpace.of(context));
    }
    long generation(){return generation;}
    boolean hasKey(){return access.available();}

    private void emit(String type,String id,boolean ok,String message,String content,int tokens){
        emit(type,id,ok,message,content,tokens,null);
    }
    private void emit(String type,String id,boolean ok,String message,String content,int tokens,JSONObject search){
        if(closed)return;
        try{
            callback.accept(new JSONObject().put("type",type).put("id",id)
                    .put("ok",ok).put("message",message).put("content",content)
                    .put("totalTokens",tokens).put("search",search).toString());
        }catch(JSONException ignored){/* All fields above are primitives. */}
    }
    private void keyResult(boolean ok,String message){emit("key","",ok,message,"",0);}
    private boolean canChangeKey(){
        if(closed)return false;
        if(editor!=null||changingKey||active!=null){
            keyResult(false,"请先完成或取消正在进行的操作。");
            return false;
        }
        return true;
    }
    void editKey(){
        if(!canChangeKey())return;
        int margin=Math.round(22*activity.getResources().getDisplayMetrics().density);
        FrameLayout frame=new FrameLayout(activity);
        frame.setPadding(margin,margin/2,margin,0);
        EditText field=new EditText(activity);
        field.setHint("粘贴 DeepSeek API Key");
        field.setSingleLine(true);
        field.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD|
                InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        field.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING|EditorInfo.IME_ACTION_DONE);
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        field.setSaveEnabled(false);
        frame.addView(field);
        AlertDialog dialog=new AlertDialog.Builder(activity)
                .setTitle(vault.hasKey()?"更换个人密钥":"设置个人密钥")
                .setMessage("请只粘贴密钥本身。密钥加密保存在这台手机上，不随旅行导出或备份。保存时不会联网。")
                .setView(frame)
                .setPositiveButton("保存",null)
                .setNegativeButton("取消",null)
                .create();
        editor=dialog;
        Window window=dialog.getWindow();
        if(window!=null)window.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.setOnDismissListener(d->{
            field.getText().clear();
            if(editor==dialog)editor=null;
        });
        dialog.setOnShowListener(d->dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            String value=field.getText().toString().trim();
            if(!DeepSeekVault.valid(value)){
                field.setError("请检查密钥是否完整，不要包含空格、引号或 Bearer 前缀。");
                return;
            }
            field.getText().clear();
            dialog.dismiss();
            updateKey(value);
        }));
        dialog.show();
        field.requestFocus();
    }
    void eraseKey(){if(canChangeKey())updateKey(null);}
    private void updateKey(String value){
        changingKey=true;
        long page=generation;
        workers.execute(()->{
            boolean success;
            try{
                if(value==null)vault.erase();else vault.put(value);
                success=true;
            }catch(Exception e){success=false;}
            boolean ok=success;
            ui.post(()->{
                changingKey=false;
                if(closed||generation!=page)return;
                keyResult(ok,ok
                    ?(value==null?"已删除本机密钥。":"已加密保存在本机，可测试连接。")
                    :(value==null?"密钥删除未完成，请重试。":"密钥保存失败，请检查手机存储和系统密钥库。"));
            });
        });
    }
    private final class Job {
        final String id,type;
        final DeepSeekTransport connection;
        final Runnable deadline=()->stop(this,"连接超时，请检查网络或缩短行程后重试。",true);
        Job(String id,String type,boolean thinking){
            this.id=id;this.type=type;connection=new DeepSeekTransport(thinking);
        }
    }
    private void stop(Job job,String message,boolean notify){
        if(job==null||job!=active)return;
        ui.removeCallbacks(job.deadline);
        active=null;
        job.connection.cancel();
        if(notify)emit(job.type,job.id,false,message,"",0);
    }
    void cancel(String id){
        if(active!=null&&active.id.equals(id))stop(active,"已取消本次请求。",true);
    }
    private void finish(Job job,DeepSeekTransport.Result result){
        if(closed||active!=job)return;
        active=null;
        ui.removeCallbacks(job.deadline);
        emit(job.type,job.id,result.ok,result.message,result.content,result.tokens,job.connection.searchReport());
    }
    void request(String id,String model,String system,String user,int maxTokens,boolean test){
        if(closed)return;
        String type=test?"test":"reply";
        if(id==null||!id.matches("[A-Za-z0-9_.:-]{1,96}")){
            emit(type,"",false,"请求标识无效，请重新打开规划页面。","",0);
            return;
        }
        String error=null;
        if(active!=null||changingKey||editor!=null)error="请先完成或取消正在进行的操作。";
        else if(!hasKey())error="请先设置 DeepSeek API Key。";
        else if(!test&&!DeepSeekTransport.valid(model,system,user,maxTokens))
            error="请检查模型、旅行条件和输入长度后重试。";
        if(error!=null){emit(type,id,false,error,"",0);return;}
        final boolean search=!test&&access.webSearch();
        Job job=new Job(id,type,!test&&access.thinking());
        active=job;
        ui.postDelayed(job.deadline,test?35000L:480000L);
        access.authorize(job.connection,()->workers.execute(()->{
            if(job.connection.cancelled())return;
            String key;
            try{key=job.connection.relayed()?null:vault.read();}
            catch(Exception e){
                ui.post(()->finish(job,DeepSeekTransport.Result.fail("无法读取本机密钥，请重新设置。")));
                return;
            }
            DeepSeekTransport.Result result=job.connection.plan(key,model,system,user,maxTokens,test,search);
            ui.post(()->finish(job,result));
        }),message->finish(job,DeepSeekTransport.Result.fail(message)));
    }
    void resetPage(){
        generation++;
        if(editor!=null){editor.dismiss();editor=null;}
        stop(active,"",false);
    }
    void close(){
        closed=true;
        resetPage();
        workers.shutdownNow();
    }
}
