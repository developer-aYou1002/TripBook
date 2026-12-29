package cn.niko.tripbook;

import android.content.Context;
import java.util.*;
import org.json.JSONObject;

// Isolated device grants and vault. Use real AccountStore, SyncSession and SyncTransport.
final class SyncLinks {
    final Map<String,JSONObject> rows=new HashMap<>();
    List<JSONObject> list(){return new ArrayList<>(rows.values());}
    String deviceName(){return "测试手机";}
    final Set<String> retired=new HashSet<>();
    void hold(String id,boolean revoked){retired.add(id);}
    final Map<String,String> grants=new HashMap<>();
    void retire(String id){retired.add(id);grants.remove(id);}
    void reauthorize(String id,String token){grants.put(id,token);retired.remove(id);}
    String token(String id){
        if(!grants.containsKey(id))throw new AssertionError("missing or retired grant");
        return grants.get(id);
    }
    void save(JSONObject row,boolean fresh)throws Exception{rows.put(row.getString("uid"),row);}
    JSONObject load(String id){return rows.get(id);}
    void register(JSONObject row)throws Exception{
        row.remove("token");row.put("uid",UUID.randomUUID().toString()).put("valid",true);save(row,true);
    }
    void forget(String id){rows.remove(id);}
}
final class DeepSeekVault {
    static final Map<String,String> slots=new HashMap<>();
    private final String slot;
    DeepSeekVault(Context ctx,String slot){this.slot=slot;}
    void put(String value){slots.put(slot,value);}
    String read(){return slots.get(slot);}
    void erase(){slots.remove(slot);}
}
