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
    static JSONObject status(JSONObject report,JSONObject link,boolean queued,boolean detached,
            boolean online,boolean retry)throws org.json.JSONException{
        int n=report.optInt("pending");
        boolean viewer=link!=null&&"viewer".equals(link.optString("role"));
        boolean attention=false;
        String text;
        if(link==null)text=queued?"等待首次云同步":"仅保存在本机";
        else if(link.optBoolean("revoked")){text="授权失效 · 仅存本机";attention=true;}
        else if(detached){text="待接续共享 · 仅存本机";attention=true;}
        else if(viewer)text="只读 · 修改仅存本机";
        else{
            boolean conflict=link.optBoolean("conflict"),auto=link.optBoolean("auto");
            attention=conflict||n>0||retry||report.optBoolean("dirty");
            text=n>0?n+" 笔账目待上传":conflict?"账目已对齐":report.optBoolean("dirty")?"本机有修改待同步":"账目已同步";
            if(conflict)text+=" · 有冲突待核对";
            if(!auto)text+=" · 手动同步";
            if(!online)text+=" · 手机离线";
            else if(retry)text+=auto?" · 等待重试":" · 请重试";
        }
        return report.put("linked",link!=null).put("status",text).put("attention",attention).put("viewer",viewer);
    }
    static String planAccess(JSONObject link,boolean detached){
        if(link==null)return "local";
        if(detached||link.optBoolean("revoked")||"viewer".equals(link.optString("role")))return "viewer";
        return "shared";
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
