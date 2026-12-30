package cn.niko.tripbook;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import org.json.JSONArray;
import org.json.JSONObject;

/** Exercises actual client sessions through HTTPS, including JS serialization. */
public final class LiveSync {
    private static final class Phone implements SyncSession.Engine, AutoCloseable {
        final Process child;
        final PrintWriter writer;
        final BufferedReader reader;
        JSONObject data;
        SyncSession session;

        Phone() throws Exception {
            ProcessBuilder proc=new ProcessBuilder("node","tests/live/phone.cjs");
            proc.environment().remove("TRIPBOOK_ADMIN");
            child=proc.redirectError(ProcessBuilder.Redirect.INHERIT).start();
            writer=new PrintWriter(child.getOutputStream(),true,StandardCharsets.UTF_8);
            reader=new BufferedReader(new InputStreamReader(child.getInputStream(),StandardCharsets.UTF_8));
        }
        public void close() throws Exception {
            writer.close();
            if(!child.waitFor(2,java.util.concurrent.TimeUnit.SECONDS))child.destroyForcibly();
            reader.close();
        }
        public void check() throws Exception {
            if(!"true".equals(call("safe")))throw new IOException("Engine busy");
        }
        public String call(String method,Object... args)throws Exception{
            writer.println(new JSONObject().put("method",method).put("args",new JSONArray(Arrays.asList(args))));
            String s=reader.readLine();
            if(s==null)throw new IOException("JS exited");
            JSONObject reply=new JSONObject(s);
            if(reply.has("error"))throw new IOException(reply.getString("error"));
            return reply.getString("result");
        }
        void link(SyncTransport api,String device,String id,String secret)throws Exception{
            call("author",device);
            data=SyncSession.link(api,device,id,secret,this);
            session=new SyncSession(data,data.getString("token"),this);
        }
        JSONObject manage(String op,JSONObject args)throws Exception{
            return session.api.manage(session.token,op,args);
        }
        JSONObject detail()throws Exception{return new JSONObject(call("detail",session.id));}
        void edit(String f,String v)throws Exception{call("edit",session.id,f,v);}
        void sync()throws Exception{session.sync();}
        JSONObject review()throws Exception{return new JSONObject(call("review",session.id,data.getString("base")));}
        SyncSession.Conflict conflict()throws Exception{
            try{ sync(); }catch(SyncSession.Conflict c){return c;}
            throw new AssertionError("expected conflict");
        }
    }

    interface Action {void run()throws Exception;}
    static void expect(int status,Action test)throws Exception{
        try{test.run();}catch(SyncTransport.Failure ex){
            if(ex.status==status)return;
            throw ex;
        }
        throw new AssertionError("expected status "+status);
    }
    static void check(boolean b,String detail){
        if(!b)throw new AssertionError(detail);
    }
    static void ledgerDuringConflict(Phone a,Phone b,String kind)throws Exception{
        String fromA="custom".equals(kind)?"07:11":"19:41";
        String fromB="custom".equals(kind)?"07:22":"19:48";
        a.edit("title","看海");a.edit("time",fromA);
        b.edit("title","吃海鲜");b.edit("time",fromB);
        long baseline=b.data.getLong("revision");
        for(int i=0;i<2;i++){
            // Bills added even after a pre-existing conflict should move both ways.
            a.edit("bill","offline-a"+i);b.edit("bill","offline-b"+i);
            for(Phone p:new Phone[]{a,b})check(p.review().getInt("pending")==1,"offline bill count");
            a.sync();
            check(b.conflict().partial,"partial reconciliation");
            check(b.data.getLong("revision")==baseline,"must not acknowledge unresolved trip");
            a.sync();
            for(Phone p:new Phone[]{a,b}){
                JSONObject review=p.review();
                check(review.getInt("pending")==0,"pending after partial merge");
                check(review.getJSONArray("duplicates").length()==1,"duplicate prompt");
                check(p.detail().getJSONArray("entries").length()==4+i*2,"offline receipts lost");
            }
            check(a.detail().getString("time").equals(fromA)&&b.detail().getString("time").equals(fromB),
                "partial must not replace conflicting field");
        }
        SyncSession.Conflict c=b.conflict();
        check(!c.partial&&c.fields.length()==2,"two choices after ledger convergence");
        JSONObject choices=new JSONObject();
        for(int i=0;i<c.fields.length();i++){
            String key=c.fields.getJSONObject(i).getString("key");
            choices.put(key,"title".equals(new JSONArray(key).get(0))?"local":"remote");
        }
        b.session.resolveFields(c,choices);
        a.sync();b.sync();
        for(Phone p:new Phone[]{a,b}){
            JSONObject detail=p.detail();
            check(detail.getString("title").equals("吃海鲜")&&detail.getString("time").equals(fromA),
                "independent field choices");
            String history=p.review().getJSONArray("history").toString();
            check(history.contains("出发手机")&&history.contains("同行手机"),"missing authors");
            check(detail.getJSONArray("entries").length()==6,"bill count after resolving");
        }
        b.edit("deleteBill","offline-b0");b.sync();a.sync();
        check(a.detail().getJSONArray("entries").length()==5,"deletion did not propagate");
        JSONArray trash=a.review().getJSONArray("trash");
        check(trash.length()==1,"missing recoverable bill");
        a.call("recover",a.session.id,trash.getJSONObject(0).getString("key"));
        check(a.review().getInt("pending")==1,"restored bill should be pending");
        a.sync();b.sync();
        for(Phone p:new Phone[]{a,b}){
            check(p.detail().getJSONArray("entries").length()==6,"restore count");
            check(p.review().getJSONArray("trash").length()==0,"restore did not consume trash");
            check(!p.review().getBoolean("dirty"),"unexpected changes after convergence");
        }
        System.out.println("PASS "+kind+" independent receipts during conflicts, mixed picks, duplicate notices, history and restore");
    }
    static void run(SyncTransport api,String kind)throws Exception{
        try(Phone a=new Phone();Phone b=new Phone()){
            String id=a.call("init",kind);
            a.link(api,"出发手机",id,System.getenv("TRIPBOOK_ADMIN"));
            String invite=a.manage("invite",null).getString("invite");
            b.link(api,"同行手机","",invite);
            check(!a.session.id.equals(b.session.id),"guest needs separate ID");
            check(a.data.getString("room").equals(b.data.getString("room")),"different rooms");
            check(a.data.getBoolean("owner")&&!b.data.getBoolean("owner"),"incorrect permissions");
            check(b.detail().getString("cover").isEmpty(),"local image uploaded");
            expect(401,()->api.join(invite,"重复"));
            expect(403,()->b.manage("invite",null));

            a.edit("title","老城 · 南澳 / 两天一晚");a.sync();
            expect(409,()->api.push(b.session.token,1,b.data.getString("base")));
            b.sync();
            check(b.detail().getString("title").equals("老城 · 南澳 / 两天一晚"),"remote title");
            b.edit("title","一起旅行🌴");b.sync();a.sync();
            check(a.detail().getString("title").equals("一起旅行🌴"),"guest edits");
            check(!a.detail().getString("cover").isEmpty(),"owner cover lost");

            // Two independent offline writes, both should survive at both ends.
            a.edit("bill","bill-a");b.edit("bill","bill-b");
            a.sync();b.sync();a.sync();
            for(Phone p:new Phone[]{a,b}){
                JSONArray entries=p.detail().getJSONArray("entries");
                check(entries.length()==2,"bill count");
                check(entries.getJSONObject(0).getString("id").equals("bill-a")&&
                      entries.getJSONObject(1).getString("id").equals("bill-b"),"merged keys");
                check(entries.getJSONObject(0).getDouble("amount")==("custom".equals(kind)?21.33:2133),"amount units");
            }
            long rev=a.data.getLong("revision");
            b.sync();a.sync();
            check(b.data.getLong("revision")==rev&&a.data.getLong("revision")==rev,"unexpected write on idle");

            ledgerDuringConflict(a,b,kind);

            // Conflicting titles. A stale choice cannot overwrite a later edit.
            a.edit("title","原计划");b.edit("title","同行方案");a.sync();
            SyncSession.Conflict prior=b.conflict();
            b.edit("title","同行方案二");
            expect(0,()->b.session.resolve(prior,false));
            SyncSession.Conflict next=b.conflict();
            a.edit("title","改签");a.sync();
            expect(409,()->b.session.resolve(next,true));
            b.session.resolve(b.conflict(),false);
            check(b.detail().getString("title").equals("改签"),"remote resolution");
            check(b.detail().getJSONArray("other").toString().contains("同行方案二"),"missing local copy");

            b.edit("title","早一点");a.edit("title","等日落");b.sync();
            a.session.resolve(a.conflict(),true);b.sync();
            check(b.detail().getString("title").equals("等日落"),"local resolution");
            check(a.detail().getJSONArray("other").toString().contains("早一点"),"missing server copy");
            JSONArray devices=a.manage("devices",null).getJSONArray("devices");
            check(devices.length()==2,"member count");
            String guest=devices.getJSONObject(1).getString("id");
            a.manage("revoke",new JSONObject().put("id",guest));
            expect(401,b::sync);
            check(b.detail().getString("title").equals("等日落"),"local copy lost");
            a.manage("leave",null);expect(401,a::sync);
            System.out.println("PASS "+kind+" HTTPS, invite, push/pull, CAS, ledger merge, conflict copies, revoke, leave");
        }
    }
    public static void main(String[] args)throws Exception{
        SyncTransport api=new SyncTransport(args[0]);
        run(api,"custom");
        run(api,"nanao");
    }
}
