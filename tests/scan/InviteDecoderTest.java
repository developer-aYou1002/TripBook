package cn.niko.tripbook;

import java.nio.ByteBuffer;
import io.nayuki.qrcodegen.QrCode;
import java.util.Arrays;

/** Camera buffers with padding / nonzero offsets, and ordinary portrait screenshots.
 * Never read an actual camera, local picture, network or user credential. */
public final class InviteDecoderTest {
    private static final String SAMPLE="AbcdEF01_abc23-90efXYZ";
    private static final String LINK=TripInvite.link(TripInvite.ORIGIN,SAMPLE);
    private static final InviteDecoder reader=new InviteDecoder();
    private static void check(String expected,String actual){
        if(!expected.equals(actual))throw new AssertionError("QR result mismatch");
    }
    private static void camera(int degrees,int stride){
        int n=336,w=960,h=720,row=w*stride+32,offset=13;
        int[] px=InviteQr.bitmap(LINK,n).pixels;
        ByteBuffer plane=ByteBuffer.allocateDirect(offset+h*row);
        for(int y=0;y<h;y++)for(int x=0;x<w;x++){
            int i=x-(w-n)/2,j=y-(h-n)/2;
            int color=120;
            if(i>=0&&i<n&&j>=0&&j<n){
                for(int r=0;r<degrees;r+=90){int p=i;i=n-j-1;j=p;}
                color=px[j*n+i]==-1?213:38;
            }
            plane.put(offset+y*row+x*stride,(byte)color);
        }
        plane.position(offset);
        check(SAMPLE,reader.frame(plane,w,h,row,stride,560));
        if(plane.position()!=offset)throw new AssertionError("reader moved source buffer");
        plane.limit(200);
        check("",reader.frame(plane,w,h,row,stride,560));
    }
    private static void picture(String text,String wanted,int size,boolean inverse){
        picture(reader,text,wanted,size,inverse);
    }
    private static void picture(InviteDecoder decoder,String text,String wanted,int size,boolean inverse){
        int w=720,h=1472;
        int[] pixels=InviteQr.bitmap(text,size).pixels;
        byte[] data=new byte[w*h];
        Arrays.fill(data,(byte)(inverse?20:235));
        for(int y=0;y<size;y++)for(int x=0;x<size;x++){
            int gray=pixels[y*size+x]&0xff;
            data[((h-size)/2+y+127)*w+(w-size)/2+x]=(byte)(inverse?255-gray:gray);
        }
        check(wanted,decoder.photo(data,w,h));
    }
    private static void privateService(){
        String host="https://private.example.invalid:4422",setup=host+"/#tripbook-setup";
        String invite=TripInvite.link(host,SAMPLE);
        InviteDecoder configReader=new InviteDecoder(TripInvite.ORIGIN,true);
        String register=host+"/#register=ABCD1234EFGH5678JKLM";
        picture(configReader,register,register,324,false);
        picture(configReader,register,register,324,true);
        picture(configReader,register+"?",InviteDecoder.INVALID,324,false);
        picture(configReader,register.replace("https:","http:"),InviteDecoder.INVALID,324,false);
        picture(configReader,host,host,320,false);
        picture(configReader,setup,host,320,true);
        picture(configReader,invite,InviteDecoder.INVALID,320,false);
        picture(configReader,LINK,InviteDecoder.INVALID,320,false);
        picture(configReader,host+"/#check=test",InviteDecoder.INVALID,320,false);
        InviteDecoder travelReader=new InviteDecoder(host,false);
        picture(travelReader,register,InviteDecoder.INVALID,324,false);
        picture(travelReader,invite,SAMPLE,320,false);
        picture(travelReader,invite.replace(":4422",":4423"),InviteDecoder.OTHER,320,false);
        picture(travelReader,LINK,InviteDecoder.OTHER,320,false);
        picture(travelReader,setup,InviteDecoder.INVALID,320,false);
        picture(travelReader,SAMPLE,SAMPLE,320,false);
    }
    // A cropped browser screenshot at fractional CSS dimensions: 45
    // modules across 137 pixels, with some modules rounded to four pixels.
    private static void smallScreenshot(){
        QrCode qr=QrCode.encodeText(LINK,QrCode.Ecc.MEDIUM);
        byte[] gray=new byte[206*207];
        Arrays.fill(gray,(byte)255);
        for(int y=0;y<137;y++)for(int x=0;x<137;x++){
            if(qr.getModule((x*qr.size+68)/137,(y*qr.size+68)/137))
                gray[206*(y+35)+x+34]=0;
        }
        check(SAMPLE,reader.photo(gray,206,207));
    }
    public static void main(String[] args){
        privateService();
        smallScreenshot();
        for(int degrees=0;degrees<360;degrees+=90){
            camera(degrees,1);camera(degrees,2);
        }
        picture(LINK,SAMPLE,212,false);
        picture(LINK,SAMPLE,540,true);
        picture(SAMPLE,SAMPLE,256,false);
        picture(LINK.replace(TripInvite.ORIGIN,"https://other.invalid"),InviteDecoder.OTHER,360,false);
        picture(LINK.replace("#t=","?t="),InviteDecoder.INVALID,360,false);
        picture("https://example.invalid/",InviteDecoder.INVALID,240,false);
        picture("not a travel invitation",InviteDecoder.INVALID,240,false);
        check("",reader.photo(new byte[640*480],640,480));
        check("",reader.photo(new byte[1000],1600,1600));
        System.out.println("OK QR scanner: private setup, registration and travel invitation separation, port checks, rotation, row/pixel strides, screenshots, inverted QR, foreign links, malformed codes and blank images");
    }
}
