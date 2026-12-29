package android.content;

// In-memory stand-in for the app-private account profile. Loaded only by sync.sh.
public class Context {
    public static final int MODE_PRIVATE=0;
    public final SharedPreferences prefs=new SharedPreferences();
    private final java.util.Map<String,SharedPreferences> files=new java.util.HashMap<>();
    public Context getApplicationContext(){return this;}
    public SharedPreferences getSharedPreferences(String name,int mode){
        if("account.profile".equals(name))return prefs;
        return files.computeIfAbsent(name,k->new SharedPreferences());
    }
}
