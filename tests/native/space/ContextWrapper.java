package android.content;

import android.database.DatabaseErrorHandler;
import android.database.sqlite.SQLiteDatabase;
import java.io.File;

/** Minimal forwarding surface used by UserSpace, never linked into the APK. */
public class ContextWrapper extends Context {
    private final Context base;
    public ContextWrapper(Context base){super(null);this.base = base;}
    public Context getApplicationContext(){return base.getApplicationContext();}
    public SharedPreferences getSharedPreferences(String name,int mode){return base.getSharedPreferences(name,mode);}
    public File getDatabasePath(String name){return base.getDatabasePath(name);}
    public SQLiteDatabase openOrCreateDatabase(String name,int mode,SQLiteDatabase.CursorFactory factory){
        return base.openOrCreateDatabase(name,mode,factory);
    }
    public SQLiteDatabase openOrCreateDatabase(String name,int mode,SQLiteDatabase.CursorFactory factory,
            DatabaseErrorHandler errors){
        return base.openOrCreateDatabase(name,mode,factory,errors);
    }
}
