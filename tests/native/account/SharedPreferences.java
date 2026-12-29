package android.content;

public class SharedPreferences {
    public final java.util.Map<String,String> values=new java.util.HashMap<>();
    public String getString(String key,String fallback){return values.getOrDefault(key,fallback);}
    public SharedPreferences edit(){return this;}
    public SharedPreferences putString(String key,String value){values.put(key,value);return this;}
    public SharedPreferences remove(String key){values.remove(key);return this;}
    public SharedPreferences clear(){values.clear();return this;}
    public boolean commit(){return true;}
    public void apply(){}
}
