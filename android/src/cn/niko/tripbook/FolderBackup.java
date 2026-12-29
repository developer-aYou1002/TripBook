package cn.niko.tripbook;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

/** Process-scoped: all SAF writes/permission changes are serialized off the UI thread. */
final class FolderBackup {
    private static final java.util.Map<String,FolderBackup> instances=new java.util.HashMap<>();
    static synchronized FolderBackup get(Context context){
        UserSpace space=UserSpace.of(context);
        return instances.computeIfAbsent(space.prefix,key->new FolderBackup(space));
    }
    final TravelStore store;
    final ScheduledThreadPoolExecutor io=new ScheduledThreadPoolExecutor(1);
    private final ContentResolver resolver;
    private final SharedPreferences prefs;
    private final File tmp;
    private final AtomicLong changes=new AtomicLong();
    private volatile WeakReference<MainActivity> owner=new WeakReference<>(null);
    private ScheduledFuture<?> pending;

    private FolderBackup(UserSpace context){
        resolver=context.getContentResolver();
        store=new TravelStore(context);
        prefs=context.getSharedPreferences("saf-folder",Context.MODE_PRIVATE);
        tmp=new File(context.getCacheDir(),context.prefix+"tripbook.backup.tmp");
        io.setKeepAliveTime(8,TimeUnit.SECONDS);
        io.allowCoreThreadTimeOut(true);
        io.setRemoveOnCancelPolicy(true);
        io.execute(()->{ if(tmp.exists())tmp.delete(); });
    }
    void bind(MainActivity a){
        owner=new WeakReference<>(a);
        if(prefs.getBoolean("pending",false))queue(2500);
    }
    private void tell(String type,String data){
        MainActivity a=owner.get();
        if(a!=null)a.event(type,data);
    }
    String folder(){return prefs.getString("label","");}
    String last(){return prefs.getString("last","");}
    boolean failed(){return prefs.getBoolean("error",false);}
    Uri tree(){
        String s=prefs.getString("tree","");
        return s.isEmpty()?null:Uri.parse(s);
    }
    private static Uri root(Uri tree){
        return DocumentsContract.buildDocumentUriUsingTree(tree,DocumentsContract.getTreeDocumentId(tree));
    }
    private String name(Uri doc)throws IOException{
        try(Cursor c=resolver.query(doc,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){
            if(c==null||!c.moveToFirst()||c.isNull(0))throw new IOException("无法读取文件夹");
            return c.getString(0);
        }
    }
    private void release(Uri tree){
        if(tree!=null)try{
            synchronized(FolderBackup.class){
                for(FolderBackup other:instances.values())if(other!=this&&tree.equals(other.tree()))return;
            }
            resolver.releasePersistableUriPermission(tree,Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        }catch(Exception ignored){ }
    }
    void setFolder(Uri picked,int grantedFlags){
        io.execute(()->{
            Uri old=tree();
            try{
                TripFiles.requireDocument(picked);
                if(!DocumentsContract.isTreeUri(picked))throw new IOException();
                int rw=Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
                if((grantedFlags&rw)!=rw)throw new IOException();
                resolver.takePersistableUriPermission(picked,rw);
                String display=name(root(picked));
                if(!picked.equals(old)){
                    if(!prefs.edit().clear().putString("tree",picked.toString()).putString("label",display).putBoolean("pending",true).commit())
                        throw new IOException();
                    release(old);
                }
                tell("folder",display);
                backup();
            }catch(Exception e){
                if(!picked.equals(old))release(picked);
                tell("message","未获得持久读写权限，请选择手机文档中的普通文件夹。");
            }
        });
    }
    void clear(){
        io.execute(()->{
            cancel();
            Uri old=tree();
            prefs.edit().clear().commit();
            release(old);
            tell("folder","");
            tell("message","已解除授权。文件夹里的备份已保留。");
        });
    }
    synchronized void changed(){
        changes.incrementAndGet();
        if(tree()!=null){
            prefs.edit().putBoolean("pending",true).apply();
            queue(3200);
        }
    }
    synchronized void flushOnStop(){
        if(pending!=null&&!pending.isDone())queue(200);
    }
    private synchronized void cancel(){
        if(pending!=null)pending.cancel(false);
        pending=null;
    }
    private synchronized void queue(long delay){
        cancel();
        pending=io.schedule(()->save(false),delay,TimeUnit.MILLISECONDS);
    }
    synchronized void backup(){
        cancel();
        io.execute(()->save(true));
    }
    private String verify(Uri uri,long expected) throws Exception{
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        long read=0;
        byte[] b=new byte[32768];
        try(InputStream in=TripFiles.open(resolver,uri)){
            int n;
            while((n=in.read(b))!=-1){
                read+=n;
                if(read>expected)throw new IOException("文件长度变化");
                digest.update(b,0,n);
            }
        }
        if(read!=expected)throw new IOException("备份写入不完整");
        return Base64.encodeToString(digest.digest(),Base64.NO_WRAP);
    }
    private void record(Uri tree,Uri output,String hash,long length,String last) throws Exception{
        JSONArray prior;
        try{prior=new JSONArray(prefs.getString("auto","[]"));}catch(Exception e){prior=new JSONArray();}
        JSONObject row=new JSONObject().put("doc",output.toString()).put("hash",hash)
                .put("size",length).put("name",name(output));
        JSONArray next=new JSONArray().put(row);
        for(int i=0;i<prior.length();i++){
            JSONObject earlier=prior.getJSONObject(i);
            if(i<2){next.put(earlier);continue;}
            // Never enumerate or remove unrelated files. Only retire verified, unmodified automatic copies.
            try{
                Uri doc=Uri.parse(earlier.getString("doc"));
                if(tree.getAuthority().equals(doc.getAuthority())&&
                        DocumentsContract.getTreeDocumentId(doc).equals(DocumentsContract.getTreeDocumentId(tree))&&
                        !output.equals(doc)&&earlier.getString("name").equals(name(doc))&&
                        earlier.getString("hash").equals(verify(doc,earlier.getLong("size"))))
                    DocumentsContract.deleteDocument(resolver,doc);
            }catch(Exception ignored){ }
        }
        if(!prefs.edit().putString("auto",next.toString()).putString("last",last).commit())throw new IOException();
    }
    private void save(boolean explicit){
        Uri folder=tree();
        if(folder==null){
            if(explicit)tell("message","请先选择备份文件夹。");
            return;
        }
        long version=changes.get();
        try{
            store.snapshot(tmp);
            Date now=new Date();
            String stamp=new SimpleDateFormat("yyyyMMdd-HHmmss",Locale.US).format(now);
            String label="旅行手记-"+(explicit?"手动":"自动")+"-"+stamp+"-"+UUID.randomUUID().toString().substring(0,8)+".json";
            Uri file=DocumentsContract.createDocument(resolver,root(folder),"application/json",label);
            if(file==null)throw new IOException("文件夹不可写");
            MessageDigest digest=MessageDigest.getInstance("SHA-256");
            try(FileInputStream src=new FileInputStream(tmp);
                OutputStream out=TripFiles.create(resolver,file)){
                byte[] b=new byte[32768];
                int n;
                while((n=src.read(b))!=-1){out.write(b,0,n);digest.update(b,0,n);}
            }
            String hash=Base64.encodeToString(digest.digest(),Base64.NO_WRAP);
            if(!hash.equals(verify(file,tmp.length())))throw new IOException("写入校验失败");
            String last=new SimpleDateFormat("yyyy年M月d日 HH:mm:ss",Locale.CHINA).format(now);
            if(explicit)prefs.edit().putString("last",last).commit();
            else record(folder,file,hash,tmp.length(),last);
            synchronized(this){
                if(version==changes.get())prefs.edit().putBoolean("pending",false).apply();
            }
            prefs.edit().remove("error").apply();
            tell("folder",folder());
            if(explicit)tell("message","旅行和聊天记录已备份到「"+folder()+"」。");
        }catch(Exception e){
            String msg=e.getMessage();
            String reason=msg!=null&&msg.startsWith("整库超过")?msg:"请确认剩余空间和文件夹权限后重试。";
            if(explicit||!prefs.getBoolean("error",false))tell("message","备份未完成，"+reason);
            prefs.edit().putBoolean("error",true).putBoolean("pending",true).apply();
            tell("folder",folder());
            return;
        }finally{
            tmp.delete();
        }
    }
}
