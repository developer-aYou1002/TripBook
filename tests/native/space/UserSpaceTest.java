package cn.niko.tripbook;

import android.content.Context;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Exercise production namespace selection without an emulator. The stand-ins
 * record names and paths. They do not emulate SQLite, Android Keystore or SAF.
 */
public final class UserSpaceTest {
    private static int checks;
    private static void check(boolean condition,String description){
        checks++;
        if(!condition)throw new AssertionError(description);
    }

    private static void isolated(Context device,UserSpace first,UserSpace second){
        check(!first.prefix.equals(second.prefix),"namespaces collided");
        String tree="content://test/folder";
        first.getSharedPreferences("saf-folder",0).edit().putString("tree",tree).commit();
        check(!first.anotherLibraryUses(tree),"sole owner cannot detach its folder");
        check(second.anotherLibraryUses(tree),"other library folder not detected");
        second.getSharedPreferences("saf-folder",0).edit().putString("tree",tree).commit();
        check(first.anotherLibraryUses(tree),"shared folder permission would be revoked");
        check(!first.anotherLibraryUses("content://test/different"),"unrelated folder blocked");
        check(first.getApplicationContext()==first,"application context lost the namespace");
        check(UserSpace.of(new MainActivity(first))==first,"activity lost the namespace");
        check(UserSpace.of(first)==first,"worker lost the namespace");
        for(String name:new String[]{"tripbook.db","assistant.db"}){
            check(!first.getDatabasePath(name).equals(second.getDatabasePath(name)),name+" path collision");
            first.openOrCreateDatabase(name,0,null);
            check(device.lastDatabase.equals(first.prefix+name),name+" unscoped open");
            second.openOrCreateDatabase(name,0,null,null);
            check(device.lastDatabase.equals(second.prefix+name),name+" unscoped open with handler");
        }
        for(String name:new String[]{"amap.private","deepseek.private","smart.planner","saf-folder","sync.profiles","sync.example"}){
            first.getSharedPreferences(name,0).edit().putString("field","A").commit();
            second.getSharedPreferences(name,0).edit().putString("field","B").commit();
            check(first.getSharedPreferences(name,0).getString("field","").equals("A"),name+" lost A");
            check(second.getSharedPreferences(name,0).getString("field","").equals("B"),name+" lost B");
        }
    }

    private static void fresh(Context device){
        check(UserSpace.inspect(device,""),"initial inspection");
        check(!UserSpace.known(device,"")&&!UserSpace.known(device,"A"),"unknown account was treated as migrated");
        check(!UserSpace.needsChoice(device,"A"),"new installation prompted for migration");
        UserSpace a=UserSpace.open(device,"A"), b=UserSpace.open(device,"B");
        check(UserSpace.known(device,"A")&&!UserSpace.known(device,"C"),"server switch missed account-specific data");
        isolated(device,a,b);
        check(UserSpace.open(device,"A").prefix.equals(a.prefix),"account did not reopen its own library");
        try{
            UserSpace.open(device,"");
            throw new AssertionError("opened without a signed-in ID");
        }catch(IllegalStateException expected){}
    }

    private static void signedInUpgrade(Context device)throws Exception{
        Path old=device.getDatabasePath("tripbook.db").toPath();
        Files.writeString(old,"legacy trip");
        check(UserSpace.inspect(device,"A"),"reserve original owner");
        check(UserSpace.known(device,"A")&&!UserSpace.known(device,"B"),"server switch missed reserved data");
        check(UserSpace.inspect(device,"B"),"repeat preflight");
        check(!UserSpace.canClaim(device,"B"),"reservation was reassigned after a sign-out");
        check(UserSpace.needsChoice(device,"A"),"missing confirmation for original owner");
        check(!UserSpace.useLegacy(device,"B",true),"another user claimed old files");
        check(UserSpace.useLegacy(device,"A",true),"original owner could not claim");
        check(UserSpace.known(device,"A"),"claimed library missing on server switch");
        check(!UserSpace.useLegacy(device,"B",true),"second claim succeeded");
        UserSpace a=UserSpace.open(device,"A"), b=UserSpace.open(device,"B");
        check(a.prefix.isEmpty(),"old database path changed");
        isolated(device,a,b);
        check(Files.readString(a.getDatabasePath("tripbook.db").toPath()).equals("legacy trip"),"old file replaced");
    }

    private static void deferredUpgrade(Context device)throws Exception{
        // A library with only chat history must also remain recoverable.
        Files.writeString(device.getDatabasePath("assistant.db").toPath(),"legacy thread");
        UserSpace.inspect(device,"");
        check(UserSpace.needsChoice(device,"A"),"unbound upgrade did not ask");
        UserSpace independent=UserSpace.open(device,"A");
        check(UserSpace.canClaim(device,"A")&&!UserSpace.needsChoice(device,"A"),"deferred claim was lost");
        check(UserSpace.useLegacy(device,"A",true),"later claim failed");
        check(UserSpace.hasBoth(device,"A"),"missing library switch");
        check(!UserSpace.hasBoth(device,"B"),"wrong user can see the switch");
        UserSpace old=UserSpace.open(device,"A");
        isolated(device,independent,old);
        check(UserSpace.useLegacy(device,"A",false),"switch back to private space");
        check(UserSpace.open(device,"A").prefix.equals(independent.prefix),"private data lost");
        check(!UserSpace.useLegacy(device,"B",true),"other user reselected old files");
        check(Files.readString(old.getDatabasePath("assistant.db").toPath()).equals("legacy thread"),"chat file lost");
    }

    public static void main(String[] args)throws Exception{
        Path tmp=Path.of(args[0]);
        fresh(new Context(Files.createDirectory(tmp.resolve("clean")).toFile()));
        signedInUpgrade(new Context(Files.createDirectory(tmp.resolve("upgrade")).toFile()));
        deferredUpgrade(new Context(Files.createDirectory(tmp.resolve("later")).toFile()));
        System.out.println("PASS: "+checks+" Android library checks, isolation, prior ownership and deferred migration");
    }
}
