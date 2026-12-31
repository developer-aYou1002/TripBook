package cn.niko.tripbook;

public final class TripInviteTest {
    static void require(boolean valid){if(!valid)throw new AssertionError("invalid invite handling");}
    public static void main(String[] args){
        String base=TripInvite.ORIGIN,key="aBc12_3-45678901234567",link=TripInvite.link(base,key);
        require(link.equals(base+"/join#t="+key));
        require(TripInvite.fromView(link).equals(key));
        require(TripInvite.fromView(base+"/join/#t="+key).equals(key));
        require(TripInvite.code(base,"  "+link+"\n").equals(key));
        require(TripInvite.code(base," "+key+" ").equals(key));
        require(TripInvite.fromView(key).isEmpty());
        require(TripInvite.fromView(null).isEmpty());
        String custom=TripInvite.link("https://example.invalid:8080/",key);
        require(TripInvite.code("https://example.invalid:8080",custom).equals(key));
        require(TripInvite.code(base,custom).isEmpty());
        String host="https://example.invalid:8080",config=host+"/#tripbook-setup";
        require(TripInvite.fromView(host,custom).equals(key));
        require(TripInvite.fromView(host,link).isEmpty());
        require(TripInvite.fromView(host,config).isEmpty());
        require(TripInvite.fromView(host,custom.replace(":8080",":8081")).isEmpty());
        require(TripInvite.setup(" "+config+"\n").equals(host));
        require(TripInvite.setup(host).equals(host)&&TripInvite.setup(host+"/").equals(host));
        require(TripInvite.setup("HTTPS://Example.INVALID:443/").equals("https://example.invalid"));
        for(String bad:new String[]{null,"",key,custom,link,"example.invalid","http://example.invalid",
                "https://username:password@example.invalid","https://example.invalid:0","https://example.invalid:65536",
                host+"/v1",host+"?arg=x",host+"/#check=test",host+"//#tripbook-setup",config+"?x",config+"/",
                host+"/#tripbook-setup#t="+key,host+"/join#tripbook-setup",host+"/%23tripbook-setup"})
            require(TripInvite.setup(bad).isEmpty());
        for(String bad:new String[]{"",link+"0",link+"\n",link+"#again",link.replace("#t=","?t="),
                link.replace("#t=","?x=y#t="),link.replace("#t=","#t=%20"),
                link.replace("https:","http:"),link.replace(base,base+".invalid"),link.replace(base,base+"@example.org"),
                link.replace("/join","/join/../join"),link.replace("/join","/join%2F"),link.replace("/join","/"),
                link.replace("/join","/other"),link.replace("/join","/join?fake"),custom})
            require(TripInvite.fromView(bad).isEmpty());
        String ticket="ABCD1234EFGH5678JKMN",target=host+"/#register="+ticket;
        String nativeLink="tripbook://register/example.invalid:8080/"+ticket;
        TripInvite.Registration ready=TripInvite.registrationView(nativeLink);
        require(ready!=null&&ready.origin.equals(host)&&ready.code.equals(ticket)&&ready.link().equals(target));
        require(TripInvite.registration(ready.link()).link().equals(target));
        require(TripInvite.configuration(target).equals(target));
        require(TripInvite.configuration(config).equals(host));
        require(TripInvite.configuration(custom).isEmpty());
        require(TripInvite.setup(target).isEmpty()&&TripInvite.code(host,target).isEmpty()&&TripInvite.fromView(host,target).isEmpty());
        require(TripInvite.registration("https://ExAmPle.invalid:443/#register="+ticket).origin.equals("https://example.invalid"));
        require(TripInvite.registrationView("tripbook://register/127.0.0.1:8192/"+ticket).origin.equals("https://127.0.0.1:8192"));
        for(String bad:new String[]{null,"",ticket,link,custom,config,host,host+"/?register="+ticket,
                target+"!",target+"/",target+"\n",target+"#extra",target+"?more",target.replace("/#","//#"),
                target.replace("https://","http://"),target.replace("example.","user@example."),
                target.replace("example.","example.invalid/path/"),target.replace(":8080",":65536"),
                target.replace(":8080",":0"),target.replace(":8080",":08080"),target.replace("AB","aB"),
                target.replace("example.","other.invalid?x=example."),target.replace("/#","/%23"),nativeLink})
            require(TripInvite.registration(bad)==null);
        for(String bad:new String[]{null,"",ticket,target,config,custom,nativeLink+"?more",nativeLink+"#extra",
                nativeLink.replace("register/","registerx/"),nativeLink.replace("register/","register//"),
                nativeLink.replace("register/","user@register/"),nativeLink.replace("8080/","8080/../"),
                nativeLink.replace("8080/","8080%2F"),nativeLink.replace("example.","example.org@evil."),
                nativeLink.replace("8080","99999"),nativeLink+"\n",nativeLink.replace("AB"," A")})
            require(TripInvite.registrationView(bad)==null);
        System.out.println("OK registration: dedicated HTTPS fragment, app handoff and QR import, strict host and purpose");
        System.out.println("OK Android HTTPS invites and setup: origin, port, fragment, exact path and code");
    }
}
