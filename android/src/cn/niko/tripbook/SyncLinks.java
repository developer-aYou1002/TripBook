package cn.niko.tripbook;

import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Private sync state, excluded from travel files and folder backups. */
final class SyncLinks {
    private final TravelStore store;
    private final Context context;
    private final String origin;
    SyncLinks(Context ctx,TravelStore store){
        this.store=store;this.context=UserSpace.of(ctx);
        origin=AccountStore.selected(ctx.getApplicationContext());
    }
    private SQLiteDatabase db(){return store.getWritableDatabase();}
    void queue(String id){
        synchronized(store){
            // A pending offline upload belongs to the service that queued it.
            try(Cursor c=db().rawQuery("SELECT 1 FROM cloud_pending WHERE local=?",new String[]{id})){
                if(c.moveToFirst())return;
            }
            if(!profiles().edit().putString("queue."+id,origin).commit())throw new IllegalStateException();
            db().execSQL("INSERT OR IGNORE INTO cloud_pending(local) SELECT ? WHERE EXISTS(SELECT 1 FROM records WHERE k=?)",new Object[]{id,"tb_"+id});
        }
    }
    List<String> pending(){
        List<String> ids=new ArrayList<>();
        synchronized(store){
            try(Cursor c=db().rawQuery("SELECT local FROM cloud_pending",null)){
                while(c.moveToNext()){
                    String id=c.getString(0);
                    if(origin.equals(profiles().getString("queue."+id,TripInvite.ORIGIN)))ids.add(id);
                }
            }
        }
        return ids;
    }
    void drop(String id){synchronized(store){
        db().delete("cloud_pending","local=?",new String[]{id});
        profiles().edit().remove("queue."+id).apply();
    }}
    private DeepSeekVault vault(String uid){return new DeepSeekVault(context,uid);}
    // Only profile metadata is in this index. Each server has a private vault separate from device tokens.
    private SharedPreferences profiles(){
        return context.getSharedPreferences("sync.profiles",Context.MODE_PRIVATE);
    }
    String deviceName(){return profiles().getString("device","我的手机");}
    String address(boolean owner){
        if(!TripInvite.ORIGIN.equals(origin))return origin;
        String saved=profiles().getString(owner?"owner":"guest",origin);
        try{return SyncTransport.origin(saved);}catch(SyncTransport.Failure invalid){return origin;}
    }
    void rememberProfile(boolean owner,String origin,String device){
        profiles().edit().putString(owner?"owner":"guest",origin).putString("device",device).apply();
    }
    private static final String SLOT="creator.";
    Set<String> creators(){
        Set<String> known=new TreeSet<>();
        for(String k:profiles().getAll().keySet())if(k.startsWith(SLOT))known.add(k.substring(SLOT.length()));
        return known;
    }
    boolean hasCreator(String origin){return profiles().contains(SLOT+origin);}
    String creator(String origin)throws Exception{
        String host=SyncTransport.origin(origin);
        String id=profiles().getString(SLOT+host,"");
        return SyncCreator.unpack(host,vault(id).read());
    }
    void rememberCreator(String origin,String key)throws Exception{
        String host=SyncTransport.origin(origin);
        String entry=SLOT+host;
        String previous=profiles().getString(entry,null);
        String uid=UUID.randomUUID().toString();
        // Do not replace a working credential until the new key was accepted and encrypted.
        try{
            vault(uid).put(SyncCreator.pack(host,key));
            if(!profiles().edit().putString(entry,uid).commit())throw new java.io.IOException();
        }catch(Exception failure){
            profiles().edit().putString(entry,previous).apply();
            vault(uid).erase();
            throw failure;
        }
        if(previous!=null)vault(previous).erase();
    }
    void forgetCreator(String origin)throws Exception{
        String slot=SLOT+SyncTransport.origin(origin);
        String id=profiles().getString(slot,null);
        if(id!=null){
            vault(id).erase();
            if(!profiles().edit().remove(slot).commit())throw new java.io.IOException();
        }
    }
    void register(JSONObject data)throws Exception{
        String uid=UUID.randomUUID().toString();
        String token=data.getString("token");
        data.remove("token");
        data.put("uid",uid);
        vault(uid).put(token);
        try{save(data,true);}
        catch(Exception e){vault(uid).erase();throw e;}
    }
    private static final int CHUNK=128*1024;
    void save(JSONObject data,boolean fresh)throws Exception{
        String uid=data.getString("uid"),local=data.getString("id");
        byte[] bytes=data.getString("base").getBytes(StandardCharsets.UTF_8);
        JSONObject meta=new JSONObject();
        for(String k:new String[]{"id","origin","device","title","revision","room","time","owner","uid"})
            meta.put(k,data.get(k));
        meta.put("role",SyncSession.role(data));
        if(data.has("partialRevision"))meta.put("partialRevision",data.getLong("partialRevision"));
        for(String k:new String[]{"session","account","grant"})if(data.has(k))meta.put(k,data.getString(k));
        meta.put("size",bytes.length);
        synchronized(store){
            SQLiteDatabase db=db();
            db.beginTransaction();
            try{
                if(fresh){
                    try(Cursor c=db.rawQuery("SELECT 1 FROM records WHERE k=?",new String[]{"tb_"+local})){
                        if(!c.moveToFirst())throw new IllegalStateException();
                    }
                    db.execSQL("INSERT INTO sync_links(uid,local,meta) VALUES(?,?,?)",new Object[]{uid,local,meta.toString()});
                }else{
                    if(!valid(uid))throw new IllegalStateException();
                    db.execSQL("UPDATE sync_links SET meta=? WHERE uid=?",new Object[]{meta.toString(),uid});
                    db.delete("sync_base","uid=?",new String[]{uid});
                }
                for(int p=0;p<bytes.length;p+=CHUNK)db.execSQL("INSERT INTO sync_base VALUES(?,?,?)",
                        new Object[]{uid,p/CHUNK,Arrays.copyOfRange(bytes,p,Math.min(p+CHUNK,bytes.length))});
                db.setTransactionSuccessful();
            }finally{db.endTransaction();}
        }
    }
    // Read only the role metadata. Do not load a multi-megabyte snapshot while
    // checking a plan choice on the WebView bridge.
    JSONObject planLink(String local)throws Exception{
        synchronized(store){
            try(Cursor c=db().rawQuery("SELECT meta,auto FROM sync_links WHERE local=? AND valid=1 ORDER BY rowid DESC LIMIT 1",new String[]{local})){
                return c.moveToFirst()?new JSONObject(c.getString(0)).put("valid",true).put("revoked",c.getInt(1)==4):null;
            }
        }
    }
    List<JSONObject> list()throws Exception{
        List<JSONObject> links=new ArrayList<>();
        synchronized(store){
            try(Cursor c=db().rawQuery("SELECT meta,valid,auto FROM sync_links ORDER BY rowid DESC",null)){
                while(c.moveToNext())links.add(new JSONObject(c.getString(0))
                        .put("valid",c.getInt(1)==1).put("auto",c.getInt(2)==1||c.getInt(2)==2)
                        .put("conflict",c.getInt(2)==2||c.getInt(2)==3).put("revoked",c.getInt(2)==4));
            }
        }
        return links;
    }
    boolean valid(String uid){
        synchronized(store){
            try(Cursor c=db().rawQuery("SELECT valid FROM sync_links WHERE uid=?",new String[]{uid})){
                return c.moveToFirst()&&c.getInt(0)==1;
            }
        }
    }
    JSONObject load(String uid)throws Exception{
        synchronized(store){
            for(JSONObject m:list())if(uid.equals(m.getString("uid"))&&m.getBoolean("valid")){
                ByteArrayOutputStream bytes=new ByteArrayOutputStream();
                try(Cursor c=db().rawQuery("SELECT data FROM sync_base WHERE uid=? ORDER BY seq",new String[]{uid})){
                    while(c.moveToNext()){byte[] b=c.getBlob(0);bytes.write(b,0,b.length);}
                }
                if(bytes.size()!=m.getInt("size"))throw new IllegalStateException();
                return m.put("base",bytes.toString("UTF-8"));
            }
        }
        throw new SyncTransport.Failure(0,"已停止关联，原旅行已删除或整库已恢复。");
    }
    // 0 manual, 1 automatic, 2/3 unresolved (previously automatic/manual), 4 revoked.
    void hold(String uid,boolean revoked){
        synchronized(store){
            db().execSQL("UPDATE sync_links SET auto="+(revoked?"4":
                    "CASE WHEN auto=1 THEN 2 WHEN auto=0 THEN 3 ELSE auto END")+
                    " WHERE uid=? AND valid=1",new Object[]{uid});
        }
    }
    void resumeAfterResolution(String uid){
        synchronized(store){
            db().execSQL("UPDATE sync_links SET auto=CASE WHEN auto=2 THEN 1 ELSE 0 END WHERE uid=? AND auto IN(2,3) AND valid=1",new Object[]{uid});
        }
    }
    void setAuto(String uid,boolean on){
        synchronized(store){
            db().execSQL("UPDATE sync_links SET auto=CASE WHEN auto IN (2,3) THEN ? ELSE ? END WHERE uid=? AND valid=1 AND auto<>4",
                    new Object[]{on?2:3,on?1:0,uid});
        }
    }
    void retire(String uid)throws Exception{vault(uid).erase();}
    void reauthorize(String uid,String token)throws Exception{vault(uid).put(token);}
    String token(String uid)throws Exception{return vault(uid).read();}
    void forget(String uid)throws Exception{
        String grant=uid;
        synchronized(store){
            try(Cursor c=db().rawQuery("SELECT meta FROM sync_links WHERE uid=?",new String[]{uid})){
                if(c.moveToFirst())grant=AccountStore.grant(new JSONObject(c.getString(0)));
            }
            db().delete("sync_links","uid=?",new String[]{uid});
        }
        vault(grant).erase();
    }
}
