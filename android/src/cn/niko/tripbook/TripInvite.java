package cn.niko.tripbook;

/** Invite URLs are data only. Never use an incoming URL as the server address. */
final class TripInvite {
    private TripInvite() {}
    // Public HTTPS endpoint. No privileged credentials are part of an APK.
    static final String ORIGIN=SyncTransport.DEFAULT;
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
    static String fromView(String uri){return fromView(ORIGIN,uri);}
    static String fromView(String selected,String uri){
        return uri!=null&&uri.startsWith(selected+"/join")&&uri.equals(uri.trim())?code(selected,uri):"";
    }
    // Separate, user-initiated import. Invitations and setup codes are never interchangeable.
    static String setup(String input){
        if(input==null||input.length()>512)return "";
        String s=input.trim(),marker="/#tripbook-setup";
        if(!s.regionMatches(true,0,"https://",0,8))return "";
        if(s.endsWith(marker)){
            s=s.substring(0,s.length()-marker.length());
            if(s.endsWith("/"))return "";
        }
        try{return SyncTransport.origin(s);}catch(SyncTransport.Failure invalid){return "";}
    }
}
