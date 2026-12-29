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
        check(ShareTarget.action(mine.put("role","viewer"))==VIEWER);
        check(ShareTarget.action(mine.put("role","editor"))==MANAGE);
        check(ShareTarget.action(mine.put("owner",true))==INVITE);
        check(ShareTarget.action(mine.put("conflict",true))==CONFLICT);
        check(ShareTarget.action(mine.put("revoked",true))==REVOKED);
        check(ShareTarget.action(other)==INVITE);
        try{new ShareTarget(new JSONObject());throw new AssertionError();}catch(IllegalArgumentException expected){}
        System.out.println("OK sharing actions follow local IDs, current membership, conflicts and revocation");
    }
}
