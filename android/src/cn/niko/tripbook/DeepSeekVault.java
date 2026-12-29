package cn.niko.tripbook;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * The access token never goes through SQLite, the travel backup, or a browser storage API.
 * The AES key remains inside Android Keystore. AES/GCM generates a fresh IV on every save.
 */
final class DeepSeekVault {
    private static final String STORE="AndroidKeyStore";
    private final String ALIAS;
    private static final String FIELD="sealed";
    private static final String CIPHER="AES/GCM/NoPadding";
    private static final int IV_BYTES=12;
    private final SharedPreferences prefs;

    DeepSeekVault(Context context){this(context,false);}
    DeepSeekVault(Context context,boolean maps){
        ALIAS=(maps?"cn.niko.tripbook.amap.v1":"cn.niko.tripbook.deepseek.v1")+UserSpace.of(context).prefix;
        prefs=context.getSharedPreferences(maps?"amap.private":"deepseek.private",Context.MODE_PRIVATE);
    }
    // Sync device keys are separate from the planner and never enter a trip export.
    DeepSeekVault(Context context,String binding){
        if(!binding.matches("[a-f0-9-]{36}"))throw new IllegalArgumentException();
        ALIAS="cn.niko.tripbook.device."+binding;
        prefs=context.getSharedPreferences("sync."+binding,Context.MODE_PRIVATE);
    }
    boolean hasKey(){return prefs.contains(FIELD);}
    private static KeyStore store() throws Exception{
        KeyStore ks=KeyStore.getInstance(STORE);
        ks.load(null);
        return ks;
    }
    private SecretKey localKey(boolean create) throws Exception{
        KeyStore ks=store();
        if(ks.containsAlias(ALIAS))return (SecretKey)ks.getKey(ALIAS,null);
        if(!create)throw new GeneralSecurityException();
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,STORE);
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .setKeySize(256).build());
        return generator.generateKey();
    }
    static boolean valid(String value){
        return value!=null && value.matches("[A-Za-z0-9_~.+/=-]{12,512}");
    }
    void put(String value) throws Exception{
        if(!valid(value))throw new IllegalArgumentException();
        Cipher cipher=Cipher.getInstance(CIPHER);
        cipher.init(Cipher.ENCRYPT_MODE,localKey(true));
        byte[] iv=cipher.getIV();
        if(iv.length!=IV_BYTES)throw new GeneralSecurityException();
        byte[] plain=value.getBytes(StandardCharsets.US_ASCII);
        try{
            byte[] encrypted=cipher.doFinal(plain);
            byte[] blob=Arrays.copyOf(iv,iv.length+encrypted.length);
            System.arraycopy(encrypted,0,blob,iv.length,encrypted.length);
            if(!prefs.edit().putString(FIELD,Base64.encodeToString(blob,Base64.NO_WRAP)).commit())
                throw new IOException();
        }finally{Arrays.fill(plain,(byte)0);}
    }
    String read() throws Exception{
        String encoded=prefs.getString(FIELD,"");
        byte[] blob=Base64.decode(encoded,Base64.NO_WRAP);
        if(blob.length<=IV_BYTES+16)throw new GeneralSecurityException();
        Cipher cipher=Cipher.getInstance(CIPHER);
        cipher.init(Cipher.DECRYPT_MODE,localKey(false),new GCMParameterSpec(128,blob,0,IV_BYTES));
        byte[] plain=cipher.doFinal(blob,IV_BYTES,blob.length-IV_BYTES);
        try{
            String value=new String(plain,StandardCharsets.US_ASCII);
            if(!valid(value))throw new GeneralSecurityException();
            return value;
        }finally{Arrays.fill(plain,(byte)0);}
    }
    void erase() throws Exception{
        boolean removed=prefs.edit().remove(FIELD).commit();
        store().deleteEntry(ALIAS);
        if(!removed)throw new IOException();
    }
}
