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
        System.out.println("OK Android HTTPS invites and setup: origin, port, fragment, exact path and code");
    }
}
