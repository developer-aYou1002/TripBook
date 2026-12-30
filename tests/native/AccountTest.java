package cn.niko.tripbook;

import java.io.*;
import java.net.*;
import java.security.cert.Certificate;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

/** Tests the production account transport and permission transitions in an
 * isolated JVM with a fake URL handler. No networking or real credentials. */
public final class AccountTest {
    private static final String AUTH="a".repeat(43),DEVICE="d".repeat(43);
    private static final String INITIAL="{\"title\":\"海岛\"}";
    private static String expectedPath,expectedMethod,bearer,reply;
    private static int expectedStatus,requests;
    private static Stub last;
    private static void check(boolean ok){if(!ok)throw new AssertionError("account API mismatch");}
    private interface Work {void run()throws Exception;}
    private static void rejected(int status,Work work)throws Exception{
        try{work.run();throw new AssertionError("unexpected success");}
        catch(SyncTransport.Failure failure){check(failure.status==status);}
    }
    private static void denied(String hint,Work work)throws Exception{
        try{work.run();throw new AssertionError("unexpected success");}
        catch(SyncTransport.Failure failure){
            check(failure.status==403&&failure.getMessage().contains(hint));
            check(!failure.getMessage().contains("设备没有权限")&&!failure.getMessage().contains("PRIVATE"));
        }
    }
    private static void expect(String method,String path,String key,int status,String raw){
        expectAt(TripInvite.ORIGIN,method,path,key,status,raw);
    }
    private static void expectAt(String origin,String method,String path,String key,int status,String raw){
        check(expectedPath==null);
        expectedPath=origin+"/v1/"+path;
        expectedMethod=method;bearer=key==null?null:"Bearer "+key;expectedStatus=status;reply=raw;
    }
    private static final class Stub extends HttpsURLConnection {
        ByteArrayOutputStream sent=new ByteArrayOutputStream();
        Stub(URL url){super(url);}
        public void connect(){}
        public void disconnect(){}
        public boolean usingProxy(){return false;}
        public Certificate[] getLocalCertificates(){return null;}
        public Certificate[] getServerCertificates(){return null;}
        public String getCipherSuite(){return "mock";}
        public OutputStream getOutputStream(){return sent;}
        public int getResponseCode()throws IOException{
            check(expectedPath.equals(url.toString())&&expectedMethod.equals(getRequestMethod()));
            check(!getInstanceFollowRedirects()&&!getUseCaches());
            check(java.util.Objects.equals(bearer,getRequestProperty("Authorization")));
            check(!sent.toString().contains(AUTH));
            expectedPath=null;requests++;
            if(expectedStatus==0)throw new ConnectException("simulated shutdown");
            return expectedStatus;
        }
        public InputStream getErrorStream(){return new ByteArrayInputStream(reply.getBytes(java.nio.charset.StandardCharsets.UTF_8));}
        public InputStream getInputStream()throws IOException{
            return new ByteArrayInputStream(reply.getBytes("UTF-8"));
        }
    }
    private static final class Travel implements SyncSession.Engine {
        String snapshot=INITIAL,archived="";
        Runnable beforePush;
        boolean orphanPhoto;
        public void check(){}
        public String call(String name,Object... args)throws Exception{
            switch(name){
                case "snapshot":
                    if(beforePush!=null)beforePush.run();
                    return snapshot;
                case "plan":
                    AccountTest.check(snapshot.equals(args[1]));
                    return new JSONObject().put("status",orphanPhoto?"conflict":"pull").toString();
                case "apply":
                    if(args[0].equals("")) AccountTest.check(args[1].equals(""));
                    else AccountTest.check(snapshot.equals(args[1]));
                    if(Boolean.TRUE.equals(args[3]))archived=snapshot;
                    snapshot=(String)args[2];
                    return new JSONObject().put("id","newLocal").put("snapshot",snapshot).toString();
                default:throw new AssertionError("viewer cannot publish or merge");
            }
        }
    }
    private static void permissions(SyncTransport api)throws Exception{
        Travel travel=new Travel();
        JSONObject reply=new JSONObject().put("token",DEVICE).put("room","room1").put("revision",1)
            .put("owner",true).put("role","owner").put("trip",new JSONObject(INITIAL));
        JSONObject restored=SyncSession.adopt(api,"新设备","","",reply,travel);
        check(restored.getString("id").equals("newLocal")&&restored.getBoolean("owner"));
        check(!travel.snapshot.contains(DEVICE)&&restored.getString("role").equals("owner"));
        reply.put("owner",false).put("role","viewer");
        JSONObject m=SyncSession.adopt(api,"另一台","","",reply,travel);
        SyncSession session=new SyncSession(m,DEVICE,travel);
        String local="{\"title\":\"个人修改\"}";
        travel.snapshot=local;
        expect("GET","trip?since=1&role=viewer",DEVICE,204,"");
        session.sync();
        check(local.equals(travel.snapshot));
        expect("GET","trip?since=1&role=viewer",DEVICE,200,reply.put("revision",2).toString());
        session.sync();
        check(local.equals(travel.archived)&&INITIAL.equals(travel.snapshot));
        // A promotion can happen without any itinerary edit. Do not publish
        // private local changes that were made while the device was read-only.
        travel.snapshot="{\"title\":\"本机备注\"}";
        expect("GET","trip?since=2&role=viewer",DEVICE,200,reply.put("role","editor").toString());
        session.sync();
        check(m.getString("role").equals("editor")&&travel.archived.contains("本机备注"));
        travel.snapshot=local;
        expect("GET","trip?since=2&role=editor",DEVICE,200,reply.put("role","viewer").toString());
        session.sync();
        check(m.getString("role").equals("viewer")&&local.equals(travel.archived));
        // A local-only photo is invisible in the upload projection. Losing
        // the matching stop is a planner conflict even without text edits.
        travel.orphanPhoto=true;
        travel.archived="";
        reply.put("revision",3).put("trip",new JSONObject().put("title","删除带本机照片的景点"));
        expect("GET","trip?since=2&role=viewer",DEVICE,200,reply.toString());
        session.sync();
        check(INITIAL.equals(travel.archived)&&travel.snapshot.contains("删除带本机照片")&&m.getLong("revision")==3);
        travel.orphanPhoto=false;
        travel.archived="";
        reply.put("revision",4).put("trip",new JSONObject(INITIAL));
        expect("GET","trip?since=3&role=viewer",DEVICE,200,reply.toString());
        session.sync();
        check(travel.archived.isEmpty()&&INITIAL.equals(travel.snapshot));
        expect("POST","invite",DEVICE,200,"{}");
        api.manage(DEVICE,"invite",new JSONObject().put("role","viewer"));
        check(last.sent.toString().contains("viewer"));
        expect("POST","role",DEVICE,200,"{}");
        api.manage(DEVICE,"role",new JSONObject().put("id","test").put("role","editor"));
        check(last.sent.toString().contains("editor"));
        check(SyncSession.role(new JSONObject().put("owner",false)).equals("editor"));
    }
    private static JSONObject sent()throws Exception{
        return new JSONObject(last.sent.toString("UTF-8"));
    }
    private static void credentials()throws Exception{
        check(AccountInput.username("三月-a_9")&&AccountInput.username("9".repeat(24)));
        for(String bad:new String[]{"me","---","_--","q@q","q/q","a".repeat(25)})check(!AccountInput.username(bad));
        check(AccountInput.password("🌊".repeat(128))&&!AccountInput.password("🌊".repeat(129)));
        check(!AccountInput.password("a".repeat(9))&&!AccountInput.password(" ".repeat(20)));
        String code="CAFE-".repeat(7)+"CAFE";
        check(AccountInput.issued(code));
        check(AccountInput.recovery("  "+code.toLowerCase(java.util.Locale.ROOT)+"  ").equals("CAFE".repeat(8)));
        check(AccountInput.recovery("wrong length").isEmpty());
        android.content.Context context=new android.content.Context();
        SyncLinks links=new SyncLinks();
        AccountStore store=new AccountStore(context,links);
        String user="周末Voyage",pass="  登岛 "+"x".repeat(10)+"  ",next="z".repeat(17);
        String accountId="fixture-id";
        String enrollment="ABCD".repeat(5);
        check(AccountInput.invitation("  abcd-Abcd-abcd ABCD-abcd  ").equals(enrollment));
        check(AccountInput.invitation("z".repeat(22)).isEmpty());
        check(AccountInput.invitation(code).isEmpty());
        JSONObject login=new JSONObject().put("account",accountId).put("username",user).put("token",AUTH)
                .put("expires",System.currentTimeMillis()+60000).put("profileId","10007").put("nickname",user)
                .put("avatar","sea").put("isAdmin",true);
        JSONObject issued=new JSONObject().put("ok",true).put("recoveryCode",code);
        links.register(new JSONObject().put("room","guest"));
        rejected(400,()->store.signIn(user,pass,"测试手机",""));
        expect("POST","auth/register",null,403,"{\"error\":\"invalid_invite_code\"}");
        denied("注册邀请码不正确",()->store.signIn(user,pass,"测试手机",enrollment));
        for(String raw:new String[]{"","<html>PRIVATE</html>","{\"error\":\"PRIVATE\"}"}){
            expect("POST","auth/register",null,403,raw);
            denied("注册请求被拒绝（403）",()->store.signIn(user,pass,"测试手机",enrollment));
        }
        SyncTransport reg=new SyncTransport(SyncTransport.DEFAULT);
        expect("POST","auth/register",null,200,new JSONObject().put("service","tripbook").put("registration","invite").toString());
        reg.checkRegistration();
        check(sent().length()==1&&sent().getString("probe").equals("connection"));
        expect("POST","auth/register",null,200,"{}");
        rejected(0,reg::checkRegistration);
        expect("POST","auth/register",null,403,"Access Denied");
        denied("检查注册连接",reg::checkRegistration);
        expect("POST","auth/login",null,403,"");
        denied("账号服务拒绝",()->store.signIn(user,pass,"测试手机",null));
        check(!store.active());
        expect("POST","auth/register",null,200,new JSONObject(login.toString()).put("recoveryCode",code).toString());
        check(code.equals(store.signIn(user,pass,"测试手机",enrollment)));
        check(sent().getString("password").equals(pass)&&sent().length()==4&&sent().getString("inviteCode").equals(enrollment));
        check(store.profileId().equals("10007")&&store.admin()&&!context.prefs.values.containsValue(enrollment));
        check(store.available()&&store.identity().equals(accountId));
        AccountStore resumed=new AccountStore(context,links);
        resumed.verifyLocal();
        check(resumed.available()&&store.session().equals(resumed.session()));
        expect("GET","auth/me",AUTH,503,"{}");
        rejected(503,resumed::me);
        check(resumed.available());
        expect("POST","auth/profile",AUTH,200,"{\"nickname\":\"海边\",\"profileId\":\"10007\",\"avatar\":\"plane\",\"isAdmin\":true}");
        store.saveProfile("海边","plane");
        check(sent().length()==2&&sent().getString("nickname").equals(store.nickname())&&store.avatar().equals("plane"));
        expect("POST","auth/invite",AUTH,200,"{}");
        store.invite("7","1");
        check(sent().getString("days").equals("7")&&sent().getString("uses").equals("1"));
        expect("GET","auth/invites",AUTH,200,"{\"invites\":[]}");
        check(store.codes().getJSONArray("invites").length()==0);
        expect("POST","auth/cancel",AUTH,200,"{}");
        store.cancelCode("test");
        check(sent().getString("id").equals("test"));
        check(store.active()&&!store.needsSetup()&&store.name().equals(user));
        check(!context.prefs.values.containsValue(pass)&&!context.prefs.values.containsValue(code)&&!context.prefs.values.containsValue(AUTH));
        check(DeepSeekVault.slots.size()==1&&AUTH.equals(DeepSeekVault.slots.get(store.session())));
        String session=store.session();
        JSONObject linked=new JSONObject().put("room","associated").put("owner",true).put("session",session)
                .put("origin",TripInvite.ORIGIN).put("base",INITIAL).put("revision",3);
        links.register(linked);
        expect("POST","auth/change",AUTH,403,"{\"error\":\"wrong_password\"}");
        rejected(403,()->store.change(pass,next));
        check(store.session().equals(session)&&links.list().size()==2);
        expect("POST","auth/change",AUTH,200,issued.toString());
        check(code.equals(store.change(pass,next))&&sent().getString("currentPassword").equals(pass)&&
            sent().getString("newPassword").equals(next)&&sent().length()==2);
        expect("POST","auth/recovery",AUTH,200,issued.toString());
        check(code.equals(store.rotate(next))&&sent().length()==1&&sent().getString("currentPassword").equals(next));
        check(store.session().equals(session)&&links.list().size()==2);
        expect("POST","auth/logout",AUTH,200,"{}");
        store.logout(false);
        check(!store.active()&&links.list().size()==2&&links.retired.contains(linked.getString("uid")));
        check(DeepSeekVault.slots.isEmpty()&&context.prefs.values.isEmpty());
        expect("POST","auth/reset",null,401,"{}");
        rejected(401,()->store.reset(user,"x".repeat(32),pass));
        expect("POST","auth/reset",null,200,issued.toString());
        check(code.equals(store.reset(user,AccountInput.recovery(code),pass))&&!store.active());
        check(sent().getString("recoveryCode").equals("CAFE".repeat(8))&&sent().getString("newPassword").equals(pass)&&sent().length()==3);
        expect("POST","auth/login",null,401,"{}");
        rejected(401,()->store.signIn(user,pass,"手机",null));
        expect("POST","auth/login",null,200,login.toString());
        check(store.signIn(user.toLowerCase(java.util.Locale.ROOT),pass,"手机",null).isEmpty()&&store.active());
        check(store.name().equals(user)&&!context.prefs.values.containsValue(pass));
        check(!sent().has("inviteCode")&&sent().length()==3&&!resumed.available());
        rejected(401,resumed::me); // stale tasks cannot use a newly signed-in session
        rejected(401,()->store.guard(linked));
        expect("POST","cloud/restore",AUTH,200,new JSONObject().put("token",DEVICE).put("room","associated")
            .put("owner",true).put("revision",5).put("trip",new JSONObject().put("title","远端改动")).toString());
        store.renew(linked);
        store.guard(linked);
        check(links.retired.isEmpty()&&linked.getInt("revision")==3&&linked.getString("base").equals(INITIAL));
        String invite="k".repeat(22);
        Travel joined=new Travel();
        expect("POST","join",AUTH,401,"{}");
        rejected(401,()->store.join(invite,"设备",joined));
        check(store.available());
        expect("POST","join",AUTH,200,new JSONObject().put("token",DEVICE).put("room","another")
            .put("owner",false).put("role","viewer").put("revision",1).put("trip",new JSONObject(INITIAL)).toString());
        JSONObject saved=store.join(invite,"设备",joined);
        check(saved.getString("session").equals(store.session())&&!saved.has("token")&&sent().getString("invite").equals(invite));
        // Simulate an existing 3.4 sign-in and retain its vault and device grants.
        context.prefs.edit().remove("username").putString("email","old@example.invalid").commit();
        session=store.session();
        check(store.needsSetup()&&!store.name().contains("@"));
        expect("POST","auth/setup",AUTH,200,issued.put("username",user).toString());
        check(store.setup(user,pass).equals(code)&&!store.needsSetup()&&session.equals(store.session()));
        check(!context.prefs.values.containsKey("email")&&sent().length()==2&&sent().getString("username").equals(user));
        expect("GET","auth/me",AUTH,401,"{}");
        rejected(401,store::me);
        check(!store.active()&&links.list().size()==3&&links.retired.size()==2&&DeepSeekVault.slots.isEmpty());
        expect("POST","auth/login",null,200,login.toString());
        store.signIn(user,pass,"手机",null);
        context.prefs.putString("expires","1");
        rejected(401,store::verifyLocal);
        check(!store.active()&&!store.available());
    }
    private static void sameOriginOutage()throws Exception{
        String host="https://offline.example.invalid:4422";
        android.content.Context phone=new android.content.Context();
        SyncLinks links=new SyncLinks();
        new AccountStore(phone,null).select(host);
        AccountStore first=new AccountStore(phone,links);
        JSONObject login=new JSONObject().put("account","offline-user").put("username","Traveller")
            .put("token",AUTH).put("expires",System.currentTimeMillis()+60000);
        expectAt(host,"POST","auth/login",null,200,login.toString());
        first.signIn("Traveller","fixture-only","手机",null);
        check(first.approve());
        JSONObject row=new JSONObject().put("id","local").put("origin",host).put("session",first.session())
            .put("room","existing").put("owner",true).put("base",INITIAL).put("revision",3);
        links.register(row);
        String uid=row.getString("uid");
        links.reauthorize(uid,DEVICE);

        // Cold-start credential check has no trip database. Phone connectivity can
        // still be up when its server is stopped, or a tunnel returns 503.
        AccountStore boot=new AccountStore(phone,null);
        boot.verifyLocal();
        expectAt(host,"GET","auth/me",AUTH,0,"");
        try{boot.me();throw new AssertionError();}catch(ConnectException expected){}
        expectAt(host,"GET","auth/me",AUTH,503,"{}");
        rejected(503,boot::me);
        check(boot.available()&&boot.approved()&&boot.session().equals(first.session()));
        AccountStore resumed=new AccountStore(phone,links);
        Travel travel=new Travel();
        String edited=new JSONObject().put("title","关服时修改").put("amount",520).toString();
        travel.snapshot=edited;
        SyncSession sync=new SyncSession(row,links.token(uid),travel,resumed.transport(row));
        expectAt(host,"GET","trip?since=3",DEVICE,0,"");
        try{sync.sync();throw new AssertionError();}catch(ConnectException expected){}
        check(resumed.available()&&links.token(uid).equals(DEVICE)&&edited.equals(travel.snapshot));
        check(row.getLong("revision")==3&&INITIAL.equals(row.getString("base")));

        expectAt(host,"GET","auth/me",AUTH,200,login.toString());
        resumed.me();
        expectAt(host,"GET","trip?since=3",DEVICE,204,"");
        travel.beforePush=()->expectAt(host,"PUT","trip",DEVICE,200,"{\"revision\":4}");
        sync.sync();
        check(sent().getLong("revision")==3&&sent().getJSONObject("trip").getInt("amount")==520);
        check(row.getLong("revision")==4&&edited.equals(row.getString("base"))&&edited.equals(travel.snapshot));

        // An expired login locks access, but a fresh login can renew the grant without replacing edits.
        travel.snapshot=INITIAL;
        expectAt(host,"GET","auth/me",AUTH,200,login.put("expires",1).toString());
        resumed.me();
        rejected(401,resumed::verifyLocal);
        check(!resumed.active()&&links.retired.contains(uid)&&edited.equals(row.getString("base")));
        String newKey="p".repeat(43);
        expectAt(host,"POST","auth/login",null,200,login.put("token",newKey).put("expires",System.currentTimeMillis()+60000).toString());
        resumed.signIn("Traveller","fixture-only","手机",null);
        expectAt(host,"POST","cloud/restore",newKey,200,new JSONObject().put("token",DEVICE)
            .put("room","existing").put("owner",true).put("revision",5).put("trip",new JSONObject(edited)).toString());
        resumed.renew(row);
        resumed.guard(row);
        check(row.getLong("revision")==4&&edited.equals(row.getString("base"))&&INITIAL.equals(travel.snapshot));
    }
    /** Keep the HTTP and revision handling real. The browser suite exercises
     * the JS planner, so this fake supplies its two successive conflict plans. */
    private static final class Bills implements SyncSession.Engine {
        final String mine="{\"title\":\"本机\",\"bills\":[35]}";
        final String upload="{\"title\":\"同行\",\"bills\":[35,80]}";
        final String download="{\"title\":\"本机\",\"bills\":[35,80]}";
        final String base="{\"title\":\"海岛\",\"bills\":[35,80]}";
        final String resolved="{\"title\":\"本机\",\"bills\":[35,80],\"time\":8}";
        String local=mine,peerCopy="",myCopy="";
        boolean failUpload=true;
        public void check(){}
        public String call(String method,Object... args)throws Exception{
            switch(method){
                case "snapshot":return local;
                case "apply":
                    if(args[0].equals("")){
                        AccountTest.check(Boolean.TRUE.equals(args[3]));
                        peerCopy=(String)args[2];
                    }else{
                        AccountTest.check(args[1].equals(local));
                        if(Boolean.TRUE.equals(args[3]))myCopy=local;
                        local=(String)args[2];
                    }
                    return new JSONObject().put("snapshot",args[2]).toString();
                case "plan":
                    JSONObject plan=new JSONObject().put("status","conflict").put("local",local)
                        .put("conflicts",new JSONArray().put(new JSONObject().put("key","time"))
                            .put(new JSONObject().put("key","title")));
                    if(args[1].equals(INITIAL)){
                        expect("PUT","trip",DEVICE,failUpload?409:200,"{\"revision\":5}");
                        plan.put("partial",new JSONObject().put("upload",upload).put("download",download).put("base",base));
                    }else{
                        AccountTest.check(args[1].equals(base));
                        if(args.length==4){
                            JSONObject picks=new JSONObject((String)args[3]);
                            if("local".equals(picks.optString("whole"))){
                                expect("PUT","trip",DEVICE,200,"{\"revision\":8}");
                                String merged=new JSONObject(local).put("journal",new JSONObject((String)args[2]).get("journal")).toString();
                                plan.put("status","push").put("merged",merged);
                            }else{
                                AccountTest.check("local".equals(picks.getString("title"))&&"remote".equals(picks.getString("time")));
                                expect("PUT","trip",DEVICE,200,"{\"revision\":6}");
                                plan.put("status","merge").put("merged",resolved);
                            }
                        }
                    }
                    return plan.toString();
                default:throw new AssertionError();
            }
        }
    }
    private static void separateBills()throws Exception{
        Bills bills=new Bills();
        JSONObject state=new JSONObject().put("base",INITIAL).put("id","trip1").put("revision",3)
            .put("origin",TripInvite.ORIGIN).put("owner",true);
        SyncSession session=new SyncSession(state,DEVICE,bills);
        JSONObject incoming=new JSONObject().put("revision",4).put("trip",new JSONObject().put("title","同行"));
        expect("GET","trip?since=3",DEVICE,200,incoming.toString());
        rejected(409,session::sync);
        check(bills.local.equals(bills.mine)&&state.getString("base").equals(INITIAL));
        bills.failUpload=false;
        expect("GET","trip?since=3",DEVICE,200,incoming.toString());
        try{session.sync();throw new AssertionError();}
        catch(SyncSession.Conflict c){
            check(c.partial);
            rejected(0,()->session.resolve(c,true));
        }
        check(sent().getInt("revision")==4&&sent().getJSONObject("trip").getJSONArray("bills").length()==2);
        check(bills.local.equals(bills.download)&&state.getString("base").equals(bills.base));
        check(state.getLong("revision")==3&&state.getLong("partialRevision")==5);
        expect("GET","trip?since=3",DEVICE,204,"");
        rejected(0,session::sync);
        expect("GET","trip?since=3",DEVICE,200,incoming.toString());
        rejected(0,session::sync);
        incoming.put("revision",5).put("trip",new JSONObject(bills.upload));
        expect("GET","trip?since=3",DEVICE,200,incoming.toString());
        try{session.sync();throw new AssertionError();}
        catch(SyncSession.Conflict c){
            check(!c.partial&&c.fields.length()==2&&c.revision==5);
            JSONObject picks=new JSONObject().put("title","local").put("time","remote");
            bills.local=bills.mine;
            rejected(0,()->session.resolveFields(c,picks));
            bills.local=bills.download;
            expect("GET","trip?since=5",DEVICE,200,incoming.toString());
            rejected(409,()->session.resolveFields(c,picks));
            expect("GET","trip?since=5",DEVICE,204,"");
            session.resolveFields(c,picks);
        }
        check(sent().getLong("revision")==5&&sent().getJSONObject("trip").getJSONArray("bills").length()==2);
        check(state.getLong("revision")==6&&!state.has("partialRevision"));
        check(bills.resolved.equals(state.getString("base"))&&bills.resolved.equals(bills.local));
        check(bills.peerCopy.equals(incoming.getJSONObject("trip").toString()));
        check(bills.myCopy.equals(bills.download)&&expectedPath==null);

        // Older local contents must not erase the journal of an upgraded peer.
        bills=new Bills();
        state=new JSONObject().put("base",bills.base).put("id","trip1").put("revision",6)
            .put("origin",TripInvite.ORIGIN).put("owner",true);
        SyncSession upgraded=new SyncSession(state,DEVICE,bills);
        incoming.put("revision",7).getJSONObject("trip").put("journal",new JSONObject().put("version",1));
        expect("GET","trip?since=6",DEVICE,200,incoming.toString());
        try{upgraded.sync();throw new AssertionError();}
        catch(SyncSession.Conflict c){
            expect("GET","trip?since=7",DEVICE,204,"");
            upgraded.resolve(c,true);
        }
        JSONObject combined=sent().getJSONObject("trip");
        check(combined.getString("title").equals("本机")&&combined.has("journal"));
        check(state.getString("base").equals(bills.local)&&new JSONObject(bills.local).has("journal"));
        check(state.getLong("revision")==8&&bills.myCopy.isEmpty()&&bills.peerCopy.contains("journal"));
    }
    private static void migrateService()throws Exception{
        String host="https://private.example.invalid:4422",anotherPort=host.replace(":4422",":4423");
        String user="Migrator",pass="only-a-test-password",newToken="b".repeat(43);
        android.content.Context phone=new android.content.Context();
        SyncLinks links=new SyncLinks();
        AccountStore original=new AccountStore(phone,links);
        JSONObject login=new JSONObject().put("account","same-account-id").put("username",user)
            .put("token",AUTH).put("expires",System.currentTimeMillis()+60000);
        expect("POST","auth/login",null,200,login.toString());
        original.signIn(user,pass,"手机",null);
        // Pre-3.6.2 credentials and links lack service and account labels.
        phone.prefs.edit().remove("service").commit();
        String priorSession=original.session();
        JSONObject row=new JSONObject().put("origin",TripInvite.ORIGIN).put("session",priorSession)
            .put("room","original-room").put("owner",false).put("role","viewer")
            .put("base",INITIAL).put("revision",3).put("id","local-ID");
        links.register(row);
        String uid=row.getString("uid"),oldGrant="o".repeat(43);
        links.reauthorize(uid,oldGrant);
        SyncTransport probe=new SyncTransport(host);
        expectAt(host,"GET","health",null,200,new JSONObject().put("service","tripbook").put("protocol",1).toString());
        probe.health();
        check(last.sent.size()==0);
        expectAt(host,"POST","auth/register",null,403,"<html>PRIVATE</html>");
        denied("注册请求被拒绝",probe::checkRegistration);
        expectAt(host,"POST","auth/register",null,200,new JSONObject().put("service","tripbook").put("registration","invite").toString());
        probe.checkRegistration();
        check(sent().length()==1&&"connection".equals(sent().getString("probe")));
        check(original.available()&&AccountStore.selected(phone).equals(TripInvite.ORIGIN));
        rejected(0,()->probe.account("auth/me",AUTH,null));

        original.select(host);
        rejected(401,original::me);
        AccountStore migrated=new AccountStore(phone,links);
        check(!original.available()&&!migrated.active()&&migrated.origin.equals(host));
        expectAt(host,"POST","auth/login",null,200,login.put("token",newToken).toString());
        migrated.signIn(user,pass,"手机",null);
        check(!migrated.approved()&&migrated.foreign(row)&&!priorSession.equals(migrated.session()));
        rejected(401,()->migrated.reconnect(uid));
        check(migrated.approve());
        rejected(401,()->migrated.guard(row));
        row.put("account","other-account");
        rejected(401,()->migrated.reconnect(uid));
        row.remove("account");
        JSONObject grant=new JSONObject().put("token",DEVICE).put("room","wrong-room")
            .put("owner",false).put("role","editor").put("revision",4);
        expectAt(host,"POST","cloud/restore",newToken,200,grant.toString());
        rejected(0,()->migrated.reconnect(uid));
        grant.put("room","original-room").put("revision",2);
        expectAt(host,"POST","cloud/restore",newToken,200,grant.toString());
        rejected(0,()->migrated.reconnect(uid));
        check(migrated.foreign(row)&&row.getString("session").equals(priorSession)&&!links.retired.contains(uid));
        check(links.token(uid).equals(oldGrant));
        expectAt(host,"POST","cloud/restore",newToken,200,grant.put("revision",4).toString());
        migrated.reconnect(uid);
        check(sent().length()==2&&sent().getString("room").equals("original-room")&&sent().has("device"));
        check(!migrated.foreign(row)&&migrated.session().equals(row.getString("session")));
        check(row.getString("base").equals(INITIAL)&&row.getLong("revision")==3&&row.getString("role").equals("viewer"));
        check(!uid.equals(AccountStore.grant(row))&&links.retired.contains(uid));
        String key=links.token(AccountStore.grant(row));
        check(key.equals(DEVICE)&&!links.grants.containsValue(oldGrant));
        expectAt(host,"GET","trip?since=3&role=viewer",DEVICE,204,"");
        new SyncSession(row,key,new Travel(),migrated.transport(row)).sync();

        migrated.select(anotherPort);
        AccountStore alternate=new AccountStore(phone,links);
        check(!alternate.active()&&!migrated.available());
        alternate.select(TripInvite.ORIGIN);
        AccountStore first=new AccountStore(phone,links);
        check(first.available()&&first.session().equals(priorSession));
        rejected(401,()->first.guard(row));
        expect("GET","auth/me",AUTH,200,login.toString());
        first.me();
        first.select(host);
        AccountStore second=new AccountStore(phone,links);
        check(second.available()&&second.approved()&&second.session().equals(migrated.session()));
        expectAt(host,"GET","auth/me",newToken,401,"{}");
        rejected(401,second::me);
        check(!links.grants.containsKey(AccountStore.grant(row)));
        second.select(TripInvite.ORIGIN);
        check(new AccountStore(phone,links).available()&&DeepSeekVault.slots.containsKey(priorSession));
        check(expectedPath==null);
    }
    public static void main(String[] args)throws Exception{
        URL.setURLStreamHandlerFactory(protocol->new URLStreamHandler(){
            protected URLConnection openConnection(URL url){return last=new Stub(url);}
        });
        SyncTransport api=new SyncTransport(TripInvite.ORIGIN),other=new SyncTransport("https://example.invalid");
        rejected(0,()->other.account("auth/me",AUTH,null));
        rejected(0,()->other.account("auth/register",null,new JSONObject()));
        rejected(0,()->other.account("join",AUTH,new JSONObject()));
        rejected(0,()->other.account("auth/invite",AUTH,new JSONObject()));
        rejected(401,()->api.account("join",null,new JSONObject()));
        rejected(0,()->other.manage(DEVICE,"role",new JSONObject()));
        rejected(401,()->api.account("cloud/list",null,null));
        rejected(401,()->api.account("auth/login",AUTH,new JSONObject()));
        try{api.account("cloud/../auth/logout",AUTH,null);throw new AssertionError();}
        catch(IllegalArgumentException expected){}
        check(requests==0);
        for(String route:new String[]{"auth/send","auth/verify","auth/setup?secret=1"}){
            try{api.account(route,null,new JSONObject());throw new AssertionError();}
            catch(IllegalArgumentException expected){}
        }
        rejected(401,()->api.account("auth/change",null,new JSONObject()));
        rejected(401,()->api.account("auth/reset",AUTH,new JSONObject()));
        credentials();
        int before=requests;
        expect("GET","auth/me",AUTH,302,"");
        rejected(302,()->api.account("auth/me",AUTH,null));
        expect("GET","cloud/list",AUTH,200,"{\"rooms\":[],\"backups\":[]}");
        check(api.account("cloud/list",AUTH,null).getJSONArray("rooms").length()==0);
        expect("POST","cloud/read",AUTH,200,"{\"trip\":{\"title\":\""+"a".repeat(150000)+"\"}}");
        check(api.account("cloud/read",AUTH,new JSONObject()).getJSONObject("trip").getString("title").length()==150000);
        expect("POST","cloud/bind",AUTH,200,"{}");
        api.account("cloud/bind",AUTH,new JSONObject().put("token",DEVICE));
        check(last.sent.toString().contains(DEVICE));
        permissions(api);
        check(requests==before+12&&expectedPath==null);
        separateBills();
        System.out.println("OK Android partial ledger delivery, stale resolution rejection, revision guards, field picks and two archives");
        sameOriginOutage();
        System.out.println("OK Android server shutdown: retained valid login and edits, resumed at last revision, renewed expired login without replacing edits");
        migrateService();
        System.out.println("OK Android private service: anonymous probes, isolated sessions by origin/port, explicit room reauthorization, preserved merge base and return to old login");
        System.out.println("OK invitation-only accounts, offline and expired login, profile and invite management, reconnect preserving merge base, one-time recovery, legacy setup, host isolation, private restore, viewer changes, promotion/demotion, invitations");
    }
}
