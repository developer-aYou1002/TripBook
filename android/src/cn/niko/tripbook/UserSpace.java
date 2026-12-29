package cn.niko.tripbook;

import android.content.Context;
import android.content.ContextWrapper;
import android.content.SharedPreferences;
import android.database.DatabaseErrorHandler;
import android.database.sqlite.SQLiteDatabase;
import java.io.File;
import java.util.UUID;

/**
 * A captured, immutable namespace for one library. Background tasks always
 * keep their original context, including after the foreground account changes.
 * Never use a display name to select a database, vault or WebView origin.
 */
final class UserSpace extends ContextWrapper {
    private static final String INDEX="account.libraries.v1", CLAIM="legacy.owner", RESERVED="legacy.reserved";
    final String prefix;
    private UserSpace(Context app,String prefix){super(app);this.prefix=prefix;}
    private static SharedPreferences index(Context app){return app.getSharedPreferences(INDEX,MODE_PRIVATE);}
    private static boolean oldFiles(Context app){
        return app.getDatabasePath("tripbook.db").isFile()||app.getDatabasePath("assistant.db").isFile();
    }
    // Capture any signed-in 3.5 identity BEFORE refreshing the old session.
    static boolean inspect(Context app,String id){
        SharedPreferences state=index(app);
        if(state.contains(RESERVED))return true;
        return state.edit().putString(RESERVED,oldFiles(app)?id:"").commit();
    }
    static boolean canClaim(Context app,String id){
        SharedPreferences state=index(app);
        String reserved=state.getString(RESERVED,"");
        return !id.isEmpty()&&!state.contains(CLAIM)&&(reserved.isEmpty()||id.equals(reserved))&&oldFiles(app);
    }
    static boolean needsChoice(Context app,String id){
        return canClaim(app,id)&&!index(app).contains("space."+id);
    }
    static boolean known(Context app,String id){
        SharedPreferences state=index(app);
        return !id.isEmpty()&&(state.contains("space."+id)||id.equals(state.getString(CLAIM,""))
                ||id.equals(state.getString(RESERVED,"")));
    }
    static boolean hasBoth(Context app,String id){
        return !id.isEmpty()&&id.equals(index(app).getString(CLAIM,""))&&index(app).contains("space."+id);
    }
    static boolean legacy(Context app,String id){
        SharedPreferences state=index(app);
        return !id.isEmpty()&&id.equals(state.getString(CLAIM,""))&&state.getBoolean("legacy.selected",true);
    }
    static synchronized boolean useLegacy(Context app,String id,boolean select){
        if(id.isEmpty()||!(hasBoth(app,id)||select&&canClaim(app,id)))return false;
        // An atomic pointer preserves attached SQLite files, SAF grants and old
        // Keystore aliases. No file copy, overwrite or destructive rename.
        return index(app).edit().putString(CLAIM,id).putBoolean("legacy.selected",select).commit();
    }
    static synchronized UserSpace open(Context app,String id){
        if(id.isEmpty())throw new IllegalStateException("未登录");
        if(legacy(app,id))return new UserSpace(app,"");
        SharedPreferences state=index(app);
        String space=state.getString("space."+id,null);
        if(space==null){
            space="u"+UUID.randomUUID().toString().replace("-","")+".";
            if(!state.edit().putString("space."+id,space).commit())throw new IllegalStateException("本机资料未能保存");
        }
        if(!space.matches("u[0-9a-f]{32}\\."))throw new IllegalStateException("本机资料目录无效");
        return new UserSpace(app,space);
    }
    static UserSpace of(Context ctx){
        if(ctx instanceof UserSpace)return (UserSpace)ctx;
        return ((MainActivity)ctx).space();
    }
    // Android grants Storage Access Framework permissions to the whole app.
    // Consult persisted namespaces too: another library may not be open in
    // this process. Never release its folder when detaching this account.
    boolean anotherLibraryUses(String tree){
        if(tree==null||tree.isEmpty())return false;
        Context app=super.getApplicationContext();
        if(!prefix.isEmpty()&&tree.equals(app.getSharedPreferences("saf-folder",MODE_PRIVATE).getString("tree","")))return true;
        for(java.util.Map.Entry<String,?> item:index(app).getAll().entrySet()){
            if(!item.getKey().startsWith("space."))continue;
            String other=String.valueOf(item.getValue());
            if(!other.equals(prefix)&&other.matches("u[0-9a-f]{32}\\.")&&
                    tree.equals(app.getSharedPreferences(other+"saf-folder",MODE_PRIVATE).getString("tree","")))return true;
        }
        return false;
    }
    @Override public Context getApplicationContext(){return this;}
    @Override public SharedPreferences getSharedPreferences(String name,int mode){
        return super.getSharedPreferences(prefix+name,mode);
    }
    @Override public File getDatabasePath(String name){return super.getDatabasePath(prefix+name);}
    @Override public SQLiteDatabase openOrCreateDatabase(String name,int mode,SQLiteDatabase.CursorFactory f){
        return super.openOrCreateDatabase(prefix+name,mode,f);
    }
    @Override public SQLiteDatabase openOrCreateDatabase(String name,int mode,SQLiteDatabase.CursorFactory f,DatabaseErrorHandler errors){
        return super.openOrCreateDatabase(prefix+name,mode,f,errors);
    }
}
