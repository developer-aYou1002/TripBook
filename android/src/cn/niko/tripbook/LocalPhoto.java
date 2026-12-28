package cn.niko.tripbook;

import android.content.ContentResolver;
import android.graphics.*;
import android.media.ExifInterface;
import android.net.Uri;
import android.util.Base64;
import java.io.*;

/** Only the image explicitly selected by the user is read. The saved JPEG has no original metadata. */
final class LocalPhoto {
    private static final int MAX_EDGE=1350;
    private static InputStream open(ContentResolver cr,Uri uri) throws IOException {
        InputStream stream=cr.openInputStream(uri);
        if(stream==null)throw new IOException("图片不可用");
        return new BufferedInputStream(stream);
    }
    static String read(ContentResolver cr,Uri uri)throws IOException{
        if(!"content".equals(uri.getScheme()))throw new IOException("文件不可用");
        int orientation=1;
        try(InputStream stream=open(cr,uri)){
            orientation=new ExifInterface(stream).getAttributeInt(ExifInterface.TAG_ORIENTATION,1);
        }catch(IOException|RuntimeException ignored){}
        BitmapFactory.Options options=new BitmapFactory.Options();options.inJustDecodeBounds=true;
        try(InputStream stream=open(cr,uri)){BitmapFactory.decodeStream(stream,null,options);}
        int max=Math.max(options.outWidth,options.outHeight);
        if(Math.min(options.outWidth,options.outHeight)<1||max>100000)throw new IOException("图片尺寸不可用");
        options.inJustDecodeBounds=false;options.inSampleSize=1;
        while(max/options.inSampleSize>MAX_EDGE*2)options.inSampleSize*=2;
        Bitmap source;
        try(InputStream stream=open(cr,uri)){source=BitmapFactory.decodeStream(stream,null,options);}
        if(source==null)throw new IOException("图片无法解码");
        Bitmap target=null;
        try{
            int w=source.getWidth(),h=source.getHeight();
            Matrix m=new Matrix();
            switch(orientation){
                case 2:m.setScale(-1,1);break;
                case 3:m.setRotate(180);break;
                case 4:m.setScale(1,-1);break;
                case 5:m.setRotate(90);m.postScale(-1,1);break;
                case 6:m.setRotate(90);break;
                case 7:m.setRotate(-90);m.postScale(-1,1);break;
                case 8:m.setRotate(-90);break;
            }
            float scale=Math.min(1f,(float)MAX_EDGE/Math.max(w,h));
            m.postScale(scale,scale);
            RectF r=new RectF(0,0,w,h);m.mapRect(r);m.postTranslate(-r.left,-r.top);
            target=Bitmap.createBitmap(Math.max(1,Math.round(r.width())),Math.max(1,Math.round(r.height())),Bitmap.Config.ARGB_8888);
            Canvas canvas=new Canvas(target);canvas.drawColor(Color.WHITE);
            canvas.drawBitmap(source,m,new Paint(Paint.FILTER_BITMAP_FLAG));
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            if(!target.compress(Bitmap.CompressFormat.JPEG,80,out))throw new IOException("压缩失败");
            return "data:image/jpeg;base64,"+Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP);
        }finally{source.recycle();if(target!=null)target.recycle();}
    }
}
