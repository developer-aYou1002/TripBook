package cn.niko.tripbook;

/** Invite URLs are data only. Never use an incoming URL as the server address. */
final class TripInvite {
    private TripInvite() {}
    // Public HTTPS endpoint. No privileged credentials are part of an APK.
    static final String ORIGIN="https://br-spring-resonance-br6asvmx-tripbook.compute.c-6.ap-southeast-1.aws.neon.tech";
    private static final String CODE="[a-zA-Z0-9_-]{22}";

    static String link(String origin,String code){
        if(code==null||!code.matches(CODE)||origin==null)throw new IllegalArgumentException("邀请格式无效");
        try{return SyncTransport.origin(origin)+"/join#t="+code;}
        catch(SyncTransport.Failure e){throw new IllegalArgumentException("服务器地址无效");}
    }
    // Accept a pasted short code or a complete link for the selected origin.
    static String code(String origin,String input){
        if(input==null||origin==null||input.length()>1024)return "";
        String s=input.trim();
        if(s.matches(CODE))return s;
        try{
            String root=SyncTransport.origin(origin);
            for(String path:new String[]{"/join#t=","/join/#t="}){
                String prefix=root+path;
                if(s.startsWith(prefix)){
                    String token=s.substring(prefix.length());
                    if(token.matches(CODE))return token;
                }
            }
        }catch(SyncTransport.Failure ignored){}
        return "";
    }
    // An exported Activity can also receive explicit intents outside its filter.
    static String fromView(String uri){
        return uri!=null&&uri.startsWith(ORIGIN+"/join")&&uri.equals(uri.trim())?code(ORIGIN,uri):"";
    }
}
