package cn.niko.tripbook;

import android.content.ContentResolver;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/** SAF only. Imported HTML is returned as inert text; no imported document is ever opened in the WebView. */
final class TripFiles {
    private TripFiles() { }
    static void requireDocument(Uri uri) throws IOException {
        if(uri==null || !"content".equals(uri.getScheme()) || uri.getAuthority()==null)
            throw new IOException("请选择系统文件管理器中的文件");
    }
    static InputStream open(ContentResolver resolver,Uri uri) throws IOException {
        requireDocument(uri);
        InputStream in = resolver.openInputStream(uri);
        if(in==null) throw new IOException("文件无法打开");
        return new BufferedInputStream(in);
    }
    static OutputStream create(ContentResolver resolver,Uri uri) throws IOException {
        requireDocument(uri);
        OutputStream stream=resolver.openOutputStream(uri,"wt");
        if(stream==null)throw new IOException("文件无法写入");
        return new BufferedOutputStream(stream);
    }
    static long copy(InputStream in, OutputStream out, long max) throws IOException {
        byte[] block=new byte[32768];
        int n;
        long total=0;
        while((n=in.read(block))!=-1){
            total+=n;
            if(total>max)throw new IOException("文件超出大小限制");
            out.write(block,0,n);
        }
        return total;
    }
    private static byte[] bytes(InputStream in,int max) throws IOException {
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        copy(in,out,max);
        return out.toByteArray();
    }
    private static String text(byte[] bytes) throws IOException {
        String s=new String(bytes, StandardCharsets.UTF_8);
        if(s.isEmpty())throw new IOException("文件中没有有效内容");
        return s.charAt(0)=='\ufeff'?s.substring(1):s;
    }
    static String read(ContentResolver resolver, Uri uri,boolean library) throws Exception {
        try(InputStream in=open(resolver,uri)){
            in.mark(8);
            boolean zipped=(in.read()=='P'&&in.read()=='K'&&in.read()==3&&in.read()==4);
            in.reset();
            if(zipped&&!library)return readZip(in);
            return text(bytes(in,library?TravelStore.LIBRARY_LIMIT:TravelStore.SINGLE_LIMIT));
        }
    }
    private static String image(byte[] bytes) throws IOException {
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inJustDecodeBounds=true;
        BitmapFactory.decodeByteArray(bytes,0,bytes.length,opts);
        if(opts.outWidth<=0||opts.outHeight<=0||(long)opts.outWidth*opts.outHeight>24000000L||
                !("image/jpeg".equals(opts.outMimeType)||"image/png".equals(opts.outMimeType)||"image/webp".equals(opts.outMimeType)))
            throw new IOException("图片不可用或分辨率过大");
        return "data:"+opts.outMimeType+";base64,"+Base64.encodeToString(bytes,Base64.NO_WRAP);
    }
    private static void resolvePhoto(JSONObject row,String key,Map<String,String> images,long[] total) throws Exception{
        if(row==null)return;
        String path=row.optString(key,"");
        if(path.startsWith("photos/")){
            String photo=images.get(path);
            if(photo==null)throw new IOException("缺少行程中引用的照片");
            total[0]+=photo.length();
            if(total[0]>TravelStore.SINGLE_LIMIT)throw new IOException("图片过多，请先压缩后再导入");
            row.put(key,photo);
        }
    }
    /** Process entries entirely in memory, bound actual decompressed bytes and never extract paths. */
    private static String readZip(InputStream in) throws Exception {
        String data=null;
        Map<String,String> images=new HashMap<>();
        int count=0,remaining=TravelStore.SINGLE_LIMIT,imageRoom=10*TravelStore.MIB;
        try(ZipInputStream zip=new ZipInputStream(in)){
            ZipEntry e;
            while((e=zip.getNextEntry())!=null){
                String name=e.getName();
                if(++count>256||name.length()>280||name.contains("..")||name.contains("\\")||name.startsWith("/"))
                    throw new IOException("旅行压缩包路径或文件数不符合要求");
                boolean photo=name.startsWith("photos/")&&name.toLowerCase(Locale.ROOT).matches("photos/[^/]+\\.(jpg|jpeg|png|webp)");
                byte[] raw=bytes(zip,photo?Math.min(remaining,imageRoom):remaining);
                remaining-=raw.length;
                if(name.equals("trip.json")){
                    if(data!=null)throw new IOException("压缩包内只能有一份 trip.json");
                    data=text(raw);
                }else if(photo){
                    imageRoom-=raw.length;
                    if(images.put(name,image(raw))!=null)throw new IOException("旅行包内有重名照片");
                }
                zip.closeEntry();
            }
        }
        if(data==null)throw new IOException("压缩包根目录中找不到 trip.json");
        if(!data.contains("photos/")&&!data.contains("photos\\/"))return data;
        JSONObject doc=new JSONObject(data);
        JSONObject trip=doc.getJSONObject("trip");
        long[] length={data.length()};
        resolvePhoto(trip,"cover",images,length);
        JSONArray plans=trip.optJSONArray("plans");
        if(plans!=null)for(int p=0;p<plans.length();p++){
            JSONArray days=plans.getJSONObject(p).optJSONArray("days");
            if(days!=null)for(int d=0;d<days.length();d++){
                JSONArray items=days.getJSONObject(d).optJSONArray("items");
                if(items!=null)for(int i=0;i<items.length();i++)resolvePhoto(items.getJSONObject(i),"photo",images,length);
            }
        }
        String result=doc.toString();
        if(result==null||result.getBytes(StandardCharsets.UTF_8).length>TravelStore.SINGLE_LIMIT)
            throw new IOException("旅行文件超过 24 MB");
        return result;
    }
    static void export(ContentResolver r, Uri uri, String content,boolean zipped) throws IOException {
        try(OutputStream out=create(r,uri)){
            if(zipped){
                try(ZipOutputStream zip=new ZipOutputStream(out)){
                    zip.putNextEntry(new ZipEntry("trip.json"));
                    zip.write(content.getBytes(StandardCharsets.UTF_8));
                    zip.closeEntry();
                }
            }else out.write(content.getBytes(StandardCharsets.UTF_8));
        }
    }
}
