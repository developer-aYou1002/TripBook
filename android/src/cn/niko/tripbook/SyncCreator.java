package cn.niko.tripbook;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Base64;

/** Bind the credential to its exact canonical HTTPS origin inside the Keystore-sealed payload.
 * A changed preference, stale entry or another server's ciphertext must never select a key. */
final class SyncCreator {
    private SyncCreator() {}
    private static String prefix(String origin)throws Exception {
        byte[] bytes=SyncTransport.origin(origin).getBytes(StandardCharsets.UTF_8);
        return "owner1."+Base64.getUrlEncoder().withoutPadding().encodeToString(
                MessageDigest.getInstance("SHA-256").digest(bytes))+".";
    }
    static String pack(String origin,String key)throws Exception {
        if(key==null||!key.matches("[a-zA-Z0-9_-]{32,256}"))throw new GeneralSecurityException();
        return prefix(origin)+key;
    }
    static String unpack(String origin,String value)throws Exception {
        String tag=prefix(origin);
        if(value==null||!value.startsWith(tag))throw new GeneralSecurityException();
        String key=value.substring(tag.length());
        if(!key.matches("[a-zA-Z0-9_-]{32,256}"))throw new GeneralSecurityException();
        return key;
    }
}
