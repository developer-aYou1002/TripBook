package android.content;

import android.database.DatabaseErrorHandler;
import android.database.sqlite.SQLiteDatabase;
import java.io.File;
import java.util.HashMap;
import java.util.Map;

/** Recording base context. Each instance represents a different installation. */
public class Context {
    public static final int MODE_PRIVATE = 0;
    private final Map<String,SharedPreferences> preferences = new HashMap<>();
    private final File root;
    public String lastDatabase;

    public Context(File root){this.root = root;}
    public Context getApplicationContext(){return this;}
    public SharedPreferences getSharedPreferences(String name,int mode){
        if(mode != MODE_PRIVATE)throw new AssertionError("preferences must be app-private");
        return preferences.computeIfAbsent(name,k -> new SharedPreferences());
    }
    public File getDatabasePath(String name){return new File(root,name);}
    public SQLiteDatabase openOrCreateDatabase(String name,int mode,SQLiteDatabase.CursorFactory factory){
        lastDatabase = name;
        return null;
    }
    public SQLiteDatabase openOrCreateDatabase(String name,int mode,SQLiteDatabase.CursorFactory factory,
            DatabaseErrorHandler errors){
        lastDatabase = name;
        return null;
    }
}
