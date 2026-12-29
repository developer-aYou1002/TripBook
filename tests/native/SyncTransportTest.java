package cn.niko.tripbook;

import com.sun.net.httpserver.*;
import java.io.*;
import java.net.*;
import java.security.KeyStore;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.*;
import org.json.JSONObject;

public class SyncTransportTest {
    interface Op {void run() throws Exception;}
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    static void reject(int code,Op op)throws Exception{
        try{op.run();throw new AssertionError("accepted invalid request");}
        catch(SyncTransport.Failure e){check(e.status==code);}
    }
    public static void main(String[] args)throws Exception{
        check(SyncTransport.origin(" 127.0.0.1:443/ ").equals("https://127.0.0.1"));
        check(SyncTransport.origin("HTTPS://TRIP.example:8443").equals("https://trip.example:8443"));
        for(String s:new String[]{"http://localhost","https://x@host","host/a","a?b","host#x","x:0","a:70000","file:///foo","x:","x\\@y",""})
            reject(0,()->new SyncTransport(s));
        KeyStore ks=KeyStore.getInstance("PKCS12");
        char[] pass="test-only".toCharArray();
        try(InputStream in=new FileInputStream(args[0])){ks.load(in,pass);}
        KeyManagerFactory km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        km.init(ks,pass);
        SSLContext ctx=SSLContext.getInstance("TLS");ctx.init(km.getKeyManagers(),null,null);
        HttpsServer s=HttpsServer.create(new InetSocketAddress("127.0.0.1",0),0);
        s.setHttpsConfigurator(new HttpsConfigurator(ctx));
        AtomicInteger hits=new AtomicInteger(),manifestStatus=new AtomicInteger();
        String origin="127.0.0.1:"+s.getAddress().getPort();
        s.createContext("/",e->{
            String route=e.getRequestURI().toString();
            String response="{}";int status=200;hits.incrementAndGet();
            String body=new String(e.getRequestBody().readAllBytes(),"UTF-8");
            if(route.equals("/manifest.webmanifest")){
                if(e.getRequestHeaders().getFirst("Authorization")!=null||!body.isEmpty()||!"GET".equals(e.getRequestMethod()))status=403;
                else switch(manifestStatus.get()){
                    case 1: status=404;break;
                    case 2: status=302;e.getResponseHeaders().add("Location","https://"+origin+"/v1/health");break;
                    case 3: response="<html />";break;
                    case 4: response="{\"tripbook_protocol\":2}";break;
                    default: response="{\"tripbook_protocol\":1}";
                }
            }else if(route.equals("/v1/health"))response="{\"service\":\"tripbook\",\"protocol\":1}";
            else if(route.equals("/v1/create")) {
                if(!body.contains("出发")||!e.getRequestHeaders().getFirst("Authorization").startsWith("Bearer "))status=400;
                response="{\"revision\":1}";
            }else if(route.equals("/v1/trip?since=1"))status=204;
            else if(route.equals("/v1/trip"))status=409;
            else if(route.equals("/v1/devices")){status=307;e.getResponseHeaders().add("Location","https://"+origin+"/v1/health");}
            else status=401;
            e.sendResponseHeaders(status,status==204?-1:response.length());
            if(status!=204)e.getResponseBody().write(response.getBytes());
            e.close();
        });
        s.start();
        try{
            SyncTransport t=new SyncTransport(origin);
            String key="a".repeat(44);
            t.health();
            check(t.create(key,"手机","{\"title\":\"出发\"}").getInt("revision")==1);
            check(t.fetch(key,1)==null);
            reject(409,()->t.push(key,1,"{}"));
            reject(401,()->t.join(key.substring(0,22),"B"));
            reject(307,()->t.manage(key,"devices",null));
            reject(413,()->t.push(key,1,"旅".repeat(2*1024*1024)));
            check(hits.get()==6);
            check(t.webAddress().equals("https://"+origin+"/"));
            manifestStatus.set(1);reject(0,t::webAddress);
            manifestStatus.set(2);reject(302,t::webAddress);
            manifestStatus.set(3);reject(0,t::webAddress);
            manifestStatus.set(4);reject(0,t::webAddress);
            check(hits.get()==11);
            try{new SyncTransport("localhost:"+s.getAddress().getPort()).health();throw new AssertionError("hostname mismatch");}
            catch(SSLHandshakeException ok){}
            System.out.println("Native transport: HTTPS IP, cert name, redirect, errors, request limits, same-origin iPhone invite probe OK");
        }finally{s.stop(0);}
    }
}
