package cn.niko.tripbook;
import android.content.*;
import android.database.*;
import android.database.sqlite.*;
import java.util.*;

final class ChatBook extends SQLiteOpenHelper {
    private final Context context;
    ChatBook(Context c){super(c,"assistant.db",null,1);context=c.getApplicationContext();}
    @Override public void onConfigure(SQLiteDatabase db){db.disableWriteAheadLogging();}
    private void changed(){FolderBackup.get(context).changed();}
    public void onCreate(SQLiteDatabase db){
        db.execSQL("CREATE TABLE thread(id INTEGER PRIMARY KEY, scope TEXT NOT NULL,title TEXT NOT NULL,updated INTEGER)");
        db.execSQL("CREATE TABLE line(id INTEGER PRIMARY KEY, parent INTEGER,role TEXT,body TEXT)");
        db.execSQL("CREATE INDEX by_thread ON line(parent,id)");
    }
    public void onUpgrade(SQLiteDatabase db,int a,int b){}
    ArrayList<String[]> threads(String scope){
        ArrayList<String[]> list=new ArrayList<>();
        try(Cursor c=getReadableDatabase().rawQuery("SELECT id,title FROM thread WHERE scope=? ORDER BY updated DESC,id DESC",new String[]{scope})){
            while(c.moveToNext())list.add(new String[]{c.getString(0),c.getString(1)});
        }
        return list;
    }
    void rename(long id,String name){
        ContentValues v=new ContentValues();v.put("title",name);
        getWritableDatabase().update("thread",v,"id=?",new String[]{""+id});changed();
    }
    void delete(long id){
        SQLiteDatabase db=getWritableDatabase();db.beginTransaction();
        try{
            db.delete("line","parent=?",new String[]{""+id});
            db.delete("thread","id=?",new String[]{""+id});db.setTransactionSuccessful();
        }finally{db.endTransaction();}
        changed();
    }
    long append(String scope,long id,String role,String text){
        SQLiteDatabase db=getWritableDatabase();db.beginTransaction();
        try{
            ContentValues v=new ContentValues();v.put("updated",System.currentTimeMillis());
            if(id==0){
                v.put("scope",scope);v.put("title",text.substring(0,Math.min(24,text.length())).replace('\n',' '));
                id=db.insertOrThrow("thread",null,v);
            }else db.update("thread",v,"id=?",new String[]{""+id});
            v.clear();v.put("parent",id);v.put("role",role);v.put("body",text);
            db.insertOrThrow("line",null,v);db.setTransactionSuccessful();
        }finally{db.endTransaction();}
        changed();return id;
    }
    ArrayList<String[]> rows(long id,int offset){
        ArrayList<String[]> list=new ArrayList<>();
        try(Cursor c=getReadableDatabase().rawQuery("SELECT role,body FROM line WHERE parent=? ORDER BY id DESC LIMIT 40 OFFSET ?",new String[]{""+id,""+offset})){
            while(c.moveToNext())list.add(new String[]{c.getString(0),c.getString(1)});
        }
        Collections.reverse(list);return list;
    }
}
