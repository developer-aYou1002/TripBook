package cn.niko.tripbook;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.util.Base64;
import android.util.JsonReader;
import android.util.JsonToken;
import android.util.JsonWriter;
import java.io.IOException;
import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/** Version 2 library: chronological messages grouped by the original trip/plan scope. */
final class ChatArchive {
    private final MessageDigest digest;
    private int threads,lines;
    private ChatArchive(){
        try{digest=MessageDigest.getInstance("SHA-256");}
        catch(NoSuchAlgorithmException ex){throw new IllegalStateException(ex);}
    }
    static void attach(Context context,SQLiteDatabase db){
        // Initialize with the existing v2.3 helper, including on a completely fresh installation.
        try(ChatBook book=new ChatBook(context)){
            book.getWritableDatabase();
        }
        db.disableWriteAheadLogging();
        db.execSQL("ATTACH DATABASE ? AS history",new Object[]{context.getDatabasePath("assistant.db").getAbsolutePath()});
    }
    private void field(String text){
        byte[] data=text.getBytes(StandardCharsets.UTF_8);
        for(int i=24;i>=0;i-=8)digest.update((byte)(data.length>>>i));
        digest.update(data);
    }
    private void thread(String scope,String title,long time)throws IOException{
        if(!scope.matches("general|[a-zA-Z0-9_-]{1,64}/[0-7AB]")||title.length()>100||time<0||time>9007199254740991L)throw new IOException();
        threads++;field("thread");field(scope);field(title);field(Long.toString(time));
    }
    private void line(String role,String body)throws IOException{
        if(!("note".equals(role)||"assistant".equals(role)||"user".equals(role))||body.length()>400000)throw new IOException();
        lines++;field("line");field(role);field(body);
    }
    private String end(){
        field(Integer.toString(threads));field(Integer.toString(lines));
        return Base64.encodeToString(digest.digest(),Base64.NO_WRAP);
    }
    static int write(SQLiteDatabase db,JsonWriter out)throws IOException{
        ChatArchive a=new ChatArchive();
        out.name("chats").beginArray();
        try(Cursor t=db.rawQuery("SELECT id,scope,title,updated FROM history.thread ORDER BY id",null)){
            while(t.moveToNext()){
                String scope=t.getString(1),name=t.getString(2);
                long time=t.getLong(3);
                a.thread(scope,name,time);
                out.beginArray().value(scope).value(name).value(time).beginArray();
                try(Cursor c=db.rawQuery("SELECT role,body FROM history.line WHERE parent=? ORDER BY id",new String[]{t.getString(0)})){
                    while(c.moveToNext()){
                        String role=c.getString(0),body=c.getString(1);
                        a.line(role,body);out.beginArray().value(role).value(body).endArray();
                    }
                }
                out.endArray().endArray();
            }
        }
        out.endArray().name("chatHash").value(a.end());
        return a.threads;
    }
    private static String string(JsonReader r)throws IOException{
        if(r.peek()!=JsonToken.STRING)throw new IOException();
        return r.nextString();
    }
    static int restore(SQLiteDatabase db,String json,String hash)throws IOException{
        if(!db.inTransaction()||json==null||json.length()>TravelStore.LIBRARY_LIMIT)throw new IOException();
        ChatArchive a=new ChatArchive();
        try(JsonReader r=new JsonReader(new StringReader(json))){
            r.beginArray();
            db.execSQL("DELETE FROM history.line");
            db.execSQL("DELETE FROM history.thread");
            while(r.hasNext()){
                r.beginArray();
                String scope=string(r),title=string(r);
                if(r.peek()!=JsonToken.NUMBER)throw new IOException();
                long time=r.nextLong();a.thread(scope,title,time);
                db.execSQL("INSERT INTO history.thread(id,scope,title,updated) VALUES(?,?,?,?)",new Object[]{a.threads,scope,title,time});
                r.beginArray();
                while(r.hasNext()){
                    r.beginArray();String role=string(r),body=string(r);r.endArray();
                    a.line(role,body);
                    db.execSQL("INSERT INTO history.line(parent,role,body) VALUES(?,?,?)",new Object[]{a.threads,role,body});
                }
                r.endArray();r.endArray();
            }
            r.endArray();
            if(r.peek()!=JsonToken.END_DOCUMENT||!a.end().equals(hash))throw new IOException("聊天记录校验失败");
        }
        return a.threads;
    }
}
