package cn.niko.tripbook;

import java.io.*;
import java.net.*;
import java.security.cert.Certificate;
import javax.net.ssl.HttpsURLConnection;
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
    private static void expect(String method,String path,String key,int status,String raw){
        expectedPath=TripInvite.ORIGIN+"/v1/"+path;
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
        public int getResponseCode(){
            check(expectedPath.equals(url.toString())&&expectedMethod.equals(getRequestMethod()));
            check(!getInstanceFollowRedirects()&&!getUseCaches());
            check(java.util.Objects.equals(bearer,getRequestProperty("Authorization")));
            check(!sent.toString().contains(AUTH));
            expectedPath=null;requests++;return expectedStatus;
        }
        public InputStream getInputStream()throws IOException{
            return new ByteArrayInputStream(reply.getBytes("UTF-8"));
        }
    }
    private static final class Travel implements SyncSession.Engine {
        String snapshot=INITIAL,archived="";
        boolean orphanPhoto;
        public void check(){}
        public String call(String name,Object... args)throws Exception{
            switch(name){
                case "snapshot":return snapshot;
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
    public static void main(String[] args)throws Exception{
        URL.setURLStreamHandlerFactory(protocol->new URLStreamHandler(){
            protected URLConnection openConnection(URL url){return last=new Stub(url);}
        });
        SyncTransport api=new SyncTransport(TripInvite.ORIGIN),other=new SyncTransport("https://example.invalid");
        rejected(0,()->other.account("auth/me",AUTH,null));
        rejected(0,()->other.account("auth/send",null,new JSONObject()));
        rejected(0,()->other.manage(DEVICE,"role",new JSONObject()));
        rejected(401,()->api.account("cloud/list",null,null));
        rejected(401,()->api.account("auth/send",AUTH,new JSONObject()));
        try{api.account("cloud/../auth/logout",AUTH,null);throw new AssertionError();}
        catch(IllegalArgumentException expected){}
        check(requests==0);
        expect("POST","auth/send",null,200,"{\"ok\":true}");
        check(api.account("auth/send",null,new JSONObject().put("email","test@example.invalid")).getBoolean("ok"));
        expect("POST","auth/verify",null,401,"");
        rejected(401,()->api.account("auth/verify",null,new JSONObject().put("code","000000")));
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
        check(requests==14&&expectedPath==null);
        System.out.println("OK account host isolation, OTP, private restore, viewer changes, promotion/demotion, invitations");
    }
}
