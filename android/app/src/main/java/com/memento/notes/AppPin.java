package com.memento.notes;

import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.os.SystemClock;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

/** A device-local app gate verifier. Never stores the PIN, and does not replace note encryption. */
final class AppPin {
    private final SharedPreferences prefs;
    private static final String ALIAS="notepad-app-pin-verifier-v1";
    private long elapsedBlockedUntil;
    AppPin(SharedPreferences prefs){this.prefs=prefs;}
    boolean exists(){return prefs.contains("pinSalt")&&prefs.contains("pinVerifier")&&(length()==4||length()==6);}
    int length(){return prefs.getInt("pinLength",0);}
    synchronized long waitMillis(){return Math.max(0,Math.max(elapsedBlockedUntil-SystemClock.elapsedRealtime(),prefs.getLong("pinBlockedUntil",0)-System.currentTimeMillis()));}
    private static byte[] decode(String s){return Base64.decode(s,Base64.NO_WRAP);}
    private static String encode(byte[] a){return Base64.encodeToString(a,Base64.NO_WRAP);}
    private SecretKey key(boolean create)throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        if(ks.containsAlias(ALIAS))return (SecretKey)ks.getKey(ALIAS,null);
        if(!create)throw new IllegalStateException("PIN verifier is unavailable");
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256,"AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_SIGN|KeyProperties.PURPOSE_VERIFY).setDigests(KeyProperties.DIGEST_SHA256).build());
        return generator.generateKey();
    }
    private byte[] derive(char[] pin,byte[] salt,boolean create)throws Exception{
        PBEKeySpec spec=new PBEKeySpec(pin,salt,210000,256);
        byte[] raw=null;
        try{raw=SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();Mac mac=Mac.getInstance("HmacSHA256");mac.init(key(create));return mac.doFinal(raw);}
        finally{spec.clearPassword();if(raw!=null)Arrays.fill(raw,(byte)0);}
    }
    synchronized boolean set(char[] pin){
        if(pin.length!=4&&pin.length!=6)return false;for(char ch:pin)if(ch<'0'||ch>'9')return false;
        try{byte[] salt=new byte[32];new SecureRandom().nextBytes(salt);byte[] hash=derive(pin,salt,true);boolean ok=prefs.edit().putString("pinSalt",encode(salt)).putString("pinVerifier",encode(hash)).putInt("pinLength",pin.length).remove("pinFailures").remove("pinBlockedUntil").commit();Arrays.fill(hash,(byte)0);elapsedBlockedUntil=0;return ok;}
        catch(Exception e){return false;}finally{Arrays.fill(pin,'\0');}
    }
    synchronized boolean check(char[] pin){
        try{
            if(!exists()||pin.length!=length()||waitMillis()>0)return false;
            byte[] actual=derive(pin,decode(prefs.getString("pinSalt","")),false),expected=decode(prefs.getString("pinVerifier",""));boolean ok=MessageDigest.isEqual(actual,expected);Arrays.fill(actual,(byte)0);Arrays.fill(expected,(byte)0);
            if(ok){elapsedBlockedUntil=0;if(!prefs.contains("pinFailures")&&!prefs.contains("pinBlockedUntil"))return true;return prefs.edit().remove("pinFailures").remove("pinBlockedUntil").commit();}
            int count=Math.min(20,prefs.getInt("pinFailures",0)+1);
            long wait=count<5?0:Math.min(300000L,30000L*(1L<<Math.min(4,count-5)));
            elapsedBlockedUntil=SystemClock.elapsedRealtime()+wait;
            prefs.edit().putInt("pinFailures",count).putLong("pinBlockedUntil",System.currentTimeMillis()+wait).commit();
            return false;
        }catch(Exception e){return false;}finally{Arrays.fill(pin,'\0');}
    }
    synchronized void clear(){prefs.edit().remove("pinSalt").remove("pinVerifier").remove("pinLength").remove("pinFailures").remove("pinBlockedUntil").commit();elapsedBlockedUntil=0;}
}
