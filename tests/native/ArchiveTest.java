package cn.niko.tripbook;
import android.content.Context;
import java.io.*;
import org.json.*;
final class ArchiveTest{
 static void ok(boolean a){if(!a)throw new AssertionError();}
 static void run(Context c,TravelStore store)throws Exception{
  if(!c.getPackageName().endsWith(".tripcheck"))throw new IllegalStateException();
  try(ChatBook book=new ChatBook(c)){
    long t=book.append("general",0,"user","深圳 ☀️");
    book.append("general",t,"assistant","汕头/南澳岛");
    book.rename(t,"周末出行");
    long b=book.append("nanao/B",0,"note","已确认午饭 128.00");
    store.write("tb_test","first");
    File tmp=new File(c.getCacheDir(),"archive-qa.json");store.snapshot(tmp);
    JSONObject data=new JSONObject(new String(java.nio.file.Files.readAllBytes(tmp.toPath()),"UTF-8"));
    String chat=data.getJSONArray("chats").toString(),hash=data.getString("chatHash"),values=data.getJSONObject("values").toString();
    book.delete(b);book.delete(t);store.write("tb_test","new");
    try{store.replace(values,chat.replace("汕头","广州"),hash);throw new AssertionError();}catch(IOException expected){}
    ok("new".equals(store.read("tb_test"))&&book.threads("general").isEmpty());
    store.replace(values,chat,hash);
    ok("first".equals(store.read("tb_test"))&&book.threads("nanao/B").size()==1);
    ok(book.threads("general").get(0)[1].equals("周末出行"));
    ok(book.rows(Long.parseLong(book.threads("general").get(0)[0]),0).get(1)[1].equals("汕头/南澳岛"));
    store.replace(values);ok(book.threads("general").size()==1);
    store.remove("tb_test");tmp.delete();
    android.util.Log.i("ArchiveTest","PASS old backup, full restore, title, note, ordering, tamper rollback");
  }
 }
}
