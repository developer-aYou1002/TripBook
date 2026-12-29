package cn.niko.tripbook;

import java.util.List;
import org.json.JSONObject;

/** Bind a detail shortcut to a local trip ID. Copies can have identical names,
 * including multiple independent copies of the two island itineraries. */
final class ShareTarget {
    enum Action {
        CREATE("发起共享"), INVITE("邀请同行人"), MANAGE("管理共享"), VIEWER("管理共享"),
        CONFLICT("处理冲突"), REVOKED("管理授权");
        final String label;
        Action(String name){label=name;}
    }
    final String id;
    final JSONObject row;
    ShareTarget(JSONObject data){
        id=data.optString("id");
        if(!id.matches("[a-zA-Z0-9_-]{1,64}"))throw new IllegalArgumentException("无效的旅行编号");
        row=new JSONObject();
        try{
            row.put("id",id).put("title",data.optString("title"))
               .put("date",data.optString("date",data.optString("range"))).put("archived",data.optBoolean("archived"));
        }catch(org.json.JSONException impossible){throw new IllegalArgumentException();}
    }
    JSONObject match(List<JSONObject> list){
        for(JSONObject link:list)
            if(id.equals(link.optString("id"))&&link.optBoolean("valid"))return link;
        return null;
    }
    static Action action(JSONObject link){
        if(link==null)return Action.CREATE;
        if(TripInvite.ORIGIN.equals(link.optString("origin"))&&!link.has("session"))return Action.MANAGE;
        if(link.optBoolean("revoked"))return Action.REVOKED;
        if(link.optBoolean("conflict"))return Action.CONFLICT;
        if(link.optBoolean("owner"))return Action.INVITE;
        return "viewer".equals(link.optString("role"))?Action.VIEWER:Action.MANAGE;
    }
}
