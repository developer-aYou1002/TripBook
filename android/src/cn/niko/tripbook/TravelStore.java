package cn.niko.tripbook;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.util.JsonReader;
import android.util.JsonToken;
import android.util.JsonWriter;
import android.util.Base64;

import org.json.JSONArray;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.TimeZone;

/** One writer and transactional snapshots. Split UTF-8 payloads into rows small enough for CursorWindow. */
final class TravelStore extends SQLiteOpenHelper {
    static final int MIB = 1024 * 1024;
    static final int SINGLE_LIMIT = 24 * MIB, LIBRARY_LIMIT = 64 * MIB;
    private static final int CHUNK = 256 * 1024;
    private static final String[] EMPTY = new String[0];

    private final Context context;
    TravelStore(Context context) {
        super(context, "tripbook.db", null, 2);
        this.context=context.getApplicationContext();
    }
    @Override public void onOpen(SQLiteDatabase db){
        db.execSQL("CREATE TABLE IF NOT EXISTS cloud_pending(local TEXT PRIMARY KEY)");
        ChatArchive.attach(context,db);
    }

    @Override public void onConfigure(SQLiteDatabase db) {
        db.setForeignKeyConstraintsEnabled(true);
    }
    private static void createSyncTables(SQLiteDatabase db){
        db.execSQL("CREATE TABLE sync_links(uid TEXT PRIMARY KEY,local TEXT NOT NULL,meta TEXT NOT NULL,valid INTEGER NOT NULL DEFAULT 1,auto INTEGER NOT NULL DEFAULT 1)");
        db.execSQL("CREATE TABLE sync_base(uid TEXT REFERENCES sync_links(uid) ON DELETE CASCADE,seq INTEGER,data BLOB NOT NULL,PRIMARY KEY(uid,seq))");
    }
    @Override public void onCreate(SQLiteDatabase db) {
        createSyncTables(db);
        db.execSQL("CREATE TABLE records(k TEXT PRIMARY KEY NOT NULL,bytes INTEGER NOT NULL,hash TEXT NOT NULL)");
        db.execSQL("CREATE TABLE pieces(k TEXT NOT NULL REFERENCES records(k) ON DELETE CASCADE," +
                "seq INTEGER NOT NULL,body BLOB NOT NULL, PRIMARY KEY(k,seq))");
    }
    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        if(oldVersion==1&&newVersion==2){createSyncTables(db);return;}
        // Never erase existing travel data to resolve schema drift.
        throw new IllegalStateException("请检查应用版本和数据库版本。");
    }

    private static String validKey(String key) {
        if (key == null || key.isEmpty() || key.length() > 512 || key.indexOf('\0') >= 0
                || key.equals("constructor") || key.equals("prototype") || key.equals("__proto__")) {
            throw new IllegalArgumentException("无效的记录名称");
        }
        return key;
    }
    private static String checksum(byte[] data) {
        try {
            return Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(data),Base64.NO_WRAP);
        } catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
    private static byte[] encode(String value) {
        if (value == null || value.length() > SINGLE_LIMIT) throw new IllegalArgumentException("单项数据过大");
        byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > SINGLE_LIMIT) throw new IllegalArgumentException("单项数据过大");
        return bytes;
    }
    private static String readRecord(SQLiteDatabase db, String k, int length, String hash) {
        if (length < 0 || length > SINGLE_LIMIT) throw new IllegalStateException("记录大小错误");
        byte[] raw = new byte[length];
        int p = 0;
        try (Cursor blocks = db.rawQuery("SELECT body FROM pieces WHERE k=? ORDER BY seq", new String[]{k})) {
            while (blocks.moveToNext()) {
                byte[] b = blocks.getBlob(0);
                System.arraycopy(b, 0, raw, p, b.length);
                p += b.length;
            }
        }
        if (p != length || !checksum(raw).equals(hash)) throw new IllegalStateException("本机记录校验失败");
        return new String(raw,StandardCharsets.UTF_8);
    }
    private static void insert(SQLiteDatabase db, String k, byte[] raw, String hash) {
        db.execSQL("INSERT INTO records VALUES(?,?,?)",new Object[]{k,raw.length,hash});
        for (int n=0;n<raw.length;n+=CHUNK) {
            byte[] b = java.util.Arrays.copyOfRange(raw,n,Math.min(n+CHUNK,raw.length));
            db.execSQL("INSERT INTO pieces VALUES(?,?,?)",new Object[]{k,n/CHUNK,b});
        }
    }

    synchronized String read(String key) {
        SQLiteDatabase db = getReadableDatabase();
        try(Cursor c=db.rawQuery("SELECT bytes,hash FROM records WHERE k=?",new String[]{validKey(key)})){
            return c.moveToFirst()?readRecord(db,key,c.getInt(0),c.getString(1)):null;
        }
    }
    synchronized String keys() {
        JSONArray names = new JSONArray();
        try(Cursor c=getReadableDatabase().rawQuery("SELECT k FROM records ORDER BY k",EMPTY)){
            while(c.moveToNext()) names.put(c.getString(0));
        }
        return names.toString();
    }
    synchronized boolean write(String key, String value) {
        String k=validKey(key);
        byte[] bytes=encode(value);
        String hash=checksum(bytes);
        SQLiteDatabase db=getWritableDatabase();
        try(Cursor c=db.rawQuery("SELECT hash FROM records WHERE k=?",new String[]{k})){
            if (c.moveToFirst() && c.getString(0).equals(hash)) return false;
        }
        db.beginTransaction();
        try {
            db.delete("records","k=?",new String[]{k});
            insert(db,k,bytes,hash);
            db.setTransactionSuccessful();
            return true;
        } finally { db.endTransaction(); }
    }
    synchronized boolean remove(String key) {
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try{
            if(key.startsWith("tb_")){
                String[] args={key.substring(3)};
                db.delete("cloud_pending","local=?",args);
                db.execSQL("DELETE FROM sync_base WHERE uid IN (SELECT uid FROM sync_links WHERE local=?)",args);
                db.execSQL("UPDATE sync_links SET valid=0,auto=0 WHERE local=?",args);
            }
            boolean removed=db.delete("records","k=?",new String[]{validKey(key)})>0;
            db.setTransactionSuccessful();
            return removed;
        }finally{db.endTransaction();}
    }

    /** Input is the validated 'values' property only. Reject partial, malformed or duplicate items atomically. */
    void replace(String json) throws IOException {replace(json,null,null);}
    synchronized void replace(String json,String chats,String hash) throws IOException {
        if (json==null || json.length()>LIBRARY_LIMIT) throw new IOException("整库文件太大");
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try (JsonReader in = new JsonReader(new StringReader(json))) {
            HashSet<String> seen=new HashSet<>();
            // Do not let a restored library publish older/private content under a reused local id.
            db.delete("cloud_pending",null,null);
            db.delete("sync_base",null,null);
            db.execSQL("UPDATE sync_links SET valid=0,auto=0");
            db.delete("records",null,null);
            in.beginObject();
            while(in.hasNext()){
                String k=validKey(in.nextName());
                if(!seen.add(k)||in.peek()!=JsonToken.STRING) throw new IOException("记录格式错误");
                byte[] b=encode(in.nextString());
                insert(db,k,b,checksum(b));
            }
            in.endObject();
            int threads=chats==null?0:ChatArchive.restore(db,chats,hash);
            if((seen.isEmpty()&&threads==0)||in.peek()!=JsonToken.END_DOCUMENT)throw new IOException("无有效记录");
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }

    /** Build in private cache, so a slow document provider never holds the database lock. */
    synchronized void snapshot(File file) throws IOException {
        SimpleDateFormat iso=new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",Locale.US);
        iso.setTimeZone(TimeZone.getTimeZone("UTC"));
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try(FileOutputStream out=new FileOutputStream(file);
            JsonWriter writer=new JsonWriter(new OutputStreamWriter(out,StandardCharsets.UTF_8));
            Cursor c=db.rawQuery("SELECT k,bytes,hash FROM records ORDER BY k",EMPTY)) {
            writer.beginObject();
            writer.name("format").value("tripbook-library");
            writer.name("version").value(2);
            writer.name("saved").value(iso.format(new Date()));
            writer.name("values").beginObject();
            int count=0;
            while(c.moveToNext()){
                String k=c.getString(0);
                writer.name(k).value(readRecord(db,k,c.getInt(1),c.getString(2)));
                count++;
            }
            writer.endObject();
            int chats=ChatArchive.write(db,writer);
            if(count==0&&chats==0)throw new IOException("没有可备份的内容");
            writer.endObject();
            writer.flush();
            if(file.length()>LIBRARY_LIMIT)throw new IOException("整库超过 64 MB，请先分别导出旅行");
            db.setTransactionSuccessful();
        }finally{db.endTransaction();}
    }
}
