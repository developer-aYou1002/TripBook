package android.content;

import java.util.HashMap;
import java.util.Map;

public class SharedPreferences {
    private final Map<String,Object> fields = new HashMap<>();
    public Map<String,?> getAll(){return new HashMap<>(fields);}
    public boolean contains(String name){return fields.containsKey(name);}
    public String getString(String name,String fallback){return (String)fields.getOrDefault(name,fallback);}
    public boolean getBoolean(String name,boolean fallback){return (Boolean)fields.getOrDefault(name,fallback);}
    public Editor edit(){return new Editor();}
    public final class Editor {
        private final Map<String,Object> writes = new HashMap<>();
        public Editor putBoolean(String name,boolean value){writes.put(name,value);return this;}
        public Editor putString(String name,String value){writes.put(name,value);return this;}
        public boolean commit(){fields.putAll(writes);return true;}
    }
}
