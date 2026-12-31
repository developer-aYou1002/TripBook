package cn.niko.tripbook;

/** Travel invitations never select a server. Registration offers require separate confirmation. */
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

    // Process memory only. Keep the one-time code out of HTTP requests until
    // the user has confirmed the destination and actually submits the form.
    static final class Registration {
        final String origin,code;
        private Registration(String origin,String code){this.origin=origin;this.code=code;}
        String link(){return origin+"/#register="+code;}
    }
    private static Registration registration(String authority,String code){
        if(!code.matches("[A-Z0-9]{20}")||authority.length()>260||
            !authority.matches("[A-Za-z0-9.-]+(?::[1-9][0-9]{0,4})?"))return null;
        try{return new Registration(SyncTransport.origin("https://"+authority),code);}
        catch(SyncTransport.Failure bad){return null;}
    }
    static Registration registration(String link){
        if(link==null||link.length()>512||!link.startsWith("https://"))return null;
        String marker="/#register=";
        int i=link.indexOf(marker,8);
        return i<=8?null:registration(link.substring(8,i),link.substring(i+marker.length()));
    }
    // Explicit VIEW intents still pass through this parser even when their URI
    // didn't match the manifest. Never decode or follow user-supplied paths.
    static Registration registrationView(String uri){
        String prefix="tripbook://register/";
        if(uri==null||uri.length()>512||!uri.startsWith(prefix))return null;
        int i=uri.indexOf('/',prefix.length());
        return i<0?null:registration(uri.substring(prefix.length(),i),uri.substring(i+1));
    }
    static String configuration(String input){
        Registration r=registration(input);
        return r==null?setup(input):r.link();
    }
}
