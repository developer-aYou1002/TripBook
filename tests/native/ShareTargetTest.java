package cn.niko.tripbook;
import java.util.Arrays;
import org.json.JSONObject;
import static cn.niko.tripbook.ShareTarget.Action.*;

public final class ShareTargetTest {
    private static void check(boolean ok){if(!ok)throw new AssertionError("detail action mismatch");}
    public static void main(String[] args)throws Exception{
        JSONObject row=new JSONObject().put("id","nanao_copy").put("title","汕头 · 南澳岛").put("date","2027-01-01").put("token","excluded");
        ShareTarget target=new ShareTarget(row);
        check(!target.row.has("token"));
        JSONObject custom=new JSONObject().put("id","custom").put("title","测试").put("range","1月1日 — 2日");
        check(new ShareTarget(custom).row.getString("date").equals(custom.getString("range")));
        JSONObject other=new JSONObject().put("id","nanao").put("title",row.getString("title")).put("owner",true).put("valid",true);
        JSONObject invalid=new JSONObject().put("id",target.id).put("valid",false).put("owner",true);
        check(ShareTarget.action(target.match(Arrays.asList(invalid,other)))==CREATE);
        JSONObject mine=new JSONObject().put("id",target.id).put("valid",true).put("owner",false);
        check(ShareTarget.action(target.match(Arrays.asList(other,invalid,mine)))==MANAGE);
        check(ShareTarget.planAccess(null,false).equals("local"));
        check(ShareTarget.planAccess(mine,false).equals("shared"));
        check(ShareTarget.planAccess(other,false).equals("shared"));
        check(ShareTarget.planAccess(mine,true).equals("viewer"));
        check(ShareTarget.action(mine.put("role","viewer"))==VIEWER);
        check(ShareTarget.planAccess(mine,false).equals("viewer"));
        check(ShareTarget.action(mine.put("role","editor"))==MANAGE);
        check(ShareTarget.action(mine.put("owner",true))==INVITE);
        check(ShareTarget.action(mine.put("conflict",true))==CONFLICT);
        check(ShareTarget.action(mine.put("revoked",true))==REVOKED);
        check(ShareTarget.planAccess(mine,false).equals("viewer"));
        check(ShareTarget.action(other)==INVITE);
        try{new ShareTarget(new JSONObject());throw new AssertionError();}catch(IllegalArgumentException expected){}
        JSONObject report=new JSONObject().put("pending",2).put("dirty",true);
        check(ShareTarget.status(report,null,false,false,false,false).getString("status").equals("仅保存在本机"));
        check(ShareTarget.status(report,null,true,false,false,false).getString("status").contains("首次云同步"));
        check(ShareTarget.status(report,mine,false,false,false,false).getString("status").contains("授权失效"));
        mine.put("revoked",false).put("owner",false).put("auto",true);
        check(ShareTarget.status(report,mine,false,false,false,false).getString("status").equals("2 笔账目待上传 · 有冲突待核对 · 手机离线"));
        check(ShareTarget.status(report,mine.put("role","viewer"),false,false,true,false).getBoolean("viewer"));
        check(!report.getString("status").contains("待上传"));
        mine.put("role","editor");
        check(ShareTarget.status(report.put("pending",0),mine,false,false,true,false).getString("status").contains("账目已对齐"));
        check(ShareTarget.status(report,mine.put("conflict",false),false,false,true,true).getString("status").contains("等待重试"));
        check(ShareTarget.status(report,mine,false,true,true,false).getString("status").contains("待接续共享"));
        check(ShareTarget.status(report.put("dirty",false),mine,false,false,true,false).getString("status").equals("账目已同步"));
        System.out.println("OK pending bill status distinguishes conflict, offline, retry, no link and read-only");
        System.out.println("OK sharing actions follow local IDs, current membership, conflicts and revocation");
    }
}
