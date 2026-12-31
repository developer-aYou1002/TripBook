package cn.niko.tripbook;

import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.LuminanceSource;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.ReaderException;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.nio.ByteBuffer;
import java.util.Collections;

/** QR-only reader. Never expose arbitrary QR text to a URL handler or to the UI. */
final class InviteDecoder {
    static final String OTHER="other-service", INVALID="unrecognized";
    private final QRCodeReader reader=new QRCodeReader();
    private final String origin;
    private final boolean setup;
    private byte[] square;
    InviteDecoder(){this(TripInvite.ORIGIN,false);}
    InviteDecoder(String selected,boolean setup){this.origin=selected;this.setup=setup;}

    static boolean valid(String result){
        return result!=null&&result.matches("[a-zA-Z0-9_-]{22}");
    }
    private String check(String text){
        if(setup){
            String address=TripInvite.configuration(text);
            return address.isEmpty()?INVALID:address;
        }
        String code=TripInvite.code(origin,text);
        if(!code.isEmpty())return code;
        return text!=null&&text.startsWith("https://")&&text.contains("/join")
                &&!text.startsWith(origin+"/")?OTHER:INVALID;
    }
    private String read(LuminanceSource image){
        try{
            String raw=reader.decode(new BinaryBitmap(new HybridBinarizer(image)),
                    Collections.singletonMap(DecodeHintType.TRY_HARDER,Boolean.TRUE)).getText();
            return check(raw);
        }catch(ReaderException|RuntimeException unreadable){
            return "";
        }finally{reader.reset();}
    }

    /** The Y plane is an upright or rotated luminance map, often with row padding.
     * Copy only the visible centre of the preview before returning the image. */
    String frame(ByteBuffer y,int width,int height,int rowStride,int pixelStride,int window){
        int n=Math.min(window,Math.min(width,height));
        if(n<48||n>2048||pixelStride<1||rowStride<width)return "";
        int base=y.position()+((height-n)/2)*rowStride+((width-n)/2)*pixelStride;
        if(base<0||base+(long)(n-1)*rowStride+(long)(n-1)*pixelStride>=y.limit())return "";
        if(square==null||square.length!=n*n)square=new byte[n*n];
        ByteBuffer plane=y.duplicate();
        for(int i=0;i<n;i++){
            int p=base+i*rowStride;
            if(pixelStride==1){plane.position(p);plane.get(square,i*n,n);}
            else for(int j=0;j<n;j++)square[i*n+j]=plane.get(p+j*pixelStride);
        }
        return read(new PlanarYUVLuminanceSource(square,n,n,0,0,n,n,false));
    }
    String photo(byte[] gray,int width,int height){
        if(gray==null||width<32||height<32||(long)width*height>gray.length)return "";
        LuminanceSource source=new PlanarYUVLuminanceSource(gray,width,height,0,0,width,height,false);
        String result=read(source);
        if(result.isEmpty()&&width!=height){
            int size=Math.min(width,height);
            result=read(source.crop((width-size)/2,(height-size)/2,size,size));
        }
        // A small screenshot can round adjacent QR modules to uneven pixel
        // widths. Resample once, without changing the live camera path.
        if(result.isEmpty()&&Math.max(width,height)<512){
            int w=width>=height?512:Math.round(512f*width/height);
            int h=height>=width?512:Math.round(512f*height/width);
            byte[] enlarged=new byte[w*h];
            for(int y=0;y<h;y++){
                double sy=Math.max(0,Math.min(height-1,(y+.5)*height/h-.5));
                int top=Math.min(height-2,(int)sy);
                double dy=sy-top;
                for(int x=0;x<w;x++){
                    double sx=Math.max(0,Math.min(width-1,(x+.5)*width/w-.5));
                    int left=Math.min(width-2,(int)sx),a=top*width+left;
                    double dx=sx-left;
                    double upper=(1-dx)*(gray[a]&255)+dx*(gray[a+1]&255);
                    double lower=(1-dx)*(gray[a+width]&255)+dx*(gray[a+width+1]&255);
                    enlarged[y*w+x]=(byte)Math.round((1-dy)*upper+dy*lower);
                }
            }
            result=read(new PlanarYUVLuminanceSource(enlarged,w,h,0,0,w,h,false));
        }
        return result.isEmpty()?read(source.invert()):result;
    }
}
