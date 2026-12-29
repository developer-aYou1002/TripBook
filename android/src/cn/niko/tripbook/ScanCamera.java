package cn.niko.tripbook;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.ImageFormat;
import android.graphics.Matrix;
import android.graphics.SurfaceTexture;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Size;
import android.view.Surface;
import android.view.TextureView;
import java.util.Arrays;

/** Camera lifecycle on main, throttled QR reads on a dedicated worker.
 * Each callback belongs to exactly one preview generation. */
final class ScanCamera implements TextureView.SurfaceTextureListener {
    interface Listener {
        void available(boolean flash);
        void failed();
        void decoded(String result);
    }
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Handler worker;
    private final TextureView view;
    private final Listener events;
    private final InviteDecoder decoder;
    private CameraDevice camera;
    private CameraCaptureSession session;
    private CaptureRequest.Builder request;
    private Surface display;
    private ImageReader frames;
    private Size preview,analysis;
    private boolean swap;
    private volatile int generation,window;
    private long lastFrame;

    ScanCamera(TextureView view,Handler worker,Listener events,InviteDecoder decoder){
        this.decoder=decoder;
        this.view=view;this.worker=worker;this.events=events;
    }
    void start(){
        view.setSurfaceTextureListener(this);
        if(view.isAvailable())open(view.getSurfaceTexture());
    }
    void close(){
        view.setSurfaceTextureListener(null);
        release();
    }
    private void release(){
        generation++;
        if(session!=null)session.close();
        if(camera!=null)camera.close();
        if(frames!=null){
            // Closing also frees outstanding Y buffers. Serialize it with the
            // worker that can still be reading the last frame.
            ImageReader previous=frames;
            previous.setOnImageAvailableListener(null,null);
            worker.post(previous::close);
        }
        if(display!=null)display.release();
        session=null;camera=null;request=null;frames=null;display=null;
    }
    private void fail(int id){
        if(id!=generation)return;
        close();events.failed();
    }
    @Override public void onSurfaceTextureAvailable(SurfaceTexture surface,int w,int h){open(surface);}
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture surface,int w,int h){transform();}
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture surface){release();return true;}
    @Override public void onSurfaceTextureUpdated(SurfaceTexture surface){}

    // Prefer matched preview/analysis streams at the same aspect ratio. A rear
    // camera is preferred, but a front camera also works on tablets and emulators.
    private static Size choose(Size[] list,Size[] matches){
        if(list==null||list.length==0)return null;
        Size best=null;long score=Long.MIN_VALUE;
        for(Size size:list){
            int w=size.getWidth(),h=size.getHeight();
            if(matches!=null&&!Arrays.asList(matches).contains(size))continue;
            long area=(long)w*h;
            long points=(Math.max(w,h)<=1280&&Math.min(w,h)<=960)?area:-area;
            if(points>score){score=points;best=size;}
        }
        return best;
    }
    @SuppressLint("MissingPermission") // ScanActivity requests CAMERA before starting a preview.
    private void open(SurfaceTexture texture){
        final int id=++generation;
        try{
            CameraManager manager=(CameraManager)view.getContext().getSystemService(Context.CAMERA_SERVICE);
            CameraCharacteristics picked=null;
            String cameraId=null;
            for(String candidate:manager.getCameraIdList()){
                CameraCharacteristics c=manager.getCameraCharacteristics(candidate);
                StreamConfigurationMap map=c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
                if(map==null)continue;
                Size[] previews=map.getOutputSizes(SurfaceTexture.class),yuv=map.getOutputSizes(ImageFormat.YUV_420_888);
                Size p=choose(previews,yuv),a=p;
                if(p==null){p=choose(previews,null);a=choose(yuv,null);}
                if(p==null||a==null)continue;
                cameraId=candidate;picked=c;preview=p;analysis=a;
                if(Integer.valueOf(CameraCharacteristics.LENS_FACING_BACK).equals(c.get(CameraCharacteristics.LENS_FACING)))break;
            }
            if(picked==null||texture==null){fail(id);return;}
            CameraCharacteristics info=picked;
            Integer angle=info.get(CameraCharacteristics.SENSOR_ORIENTATION);
            swap=angle!=null&&angle%180!=0;
            texture.setDefaultBufferSize(preview.getWidth(),preview.getHeight());
            transform();
            display=new Surface(texture);
            frames=ImageReader.newInstance(analysis.getWidth(),analysis.getHeight(),ImageFormat.YUV_420_888,3);
            frames.setOnImageAvailableListener(r->frame(r,id),worker);
            manager.openCamera(cameraId,new CameraDevice.StateCallback(){
                @Override public void onOpened(CameraDevice device){
                    if(id!=generation){device.close();return;}
                    camera=device;
                    try{configure(device,id,info);}
                    catch(CameraAccessException|RuntimeException e){fail(id);}
                }
                @Override public void onDisconnected(CameraDevice device){device.close();fail(id);}
                @Override public void onError(CameraDevice device,int error){device.close();fail(id);}
            },main);
        }catch(CameraAccessException|RuntimeException unavailable){fail(id);}
    }
    void transform(){
        if(preview==null||view.getDisplay()==null||view.getWidth()==0||view.getHeight()==0)return;
        int rotation=view.getDisplay().getRotation();
        float w=view.getWidth(),h=view.getHeight();
        float naturalW=swap?preview.getHeight():preview.getWidth();
        float naturalH=swap?preview.getWidth():preview.getHeight();
        boolean sideways=rotation==Surface.ROTATION_90||rotation==Surface.ROTATION_270;
        float zoom=sideways?Math.max(h/naturalW,w/naturalH):Math.max(w/naturalW,h/naturalH);
        Matrix matrix=new Matrix();
        matrix.setScale(naturalW*zoom/w,naturalH*zoom/h,w/2,h/2);
        matrix.postRotate(-rotation*90,w/2,h/2);
        view.setTransform(matrix);
        int shortSide=Math.min(analysis.getWidth(),analysis.getHeight());
        window=Math.min(1536,Math.round(shortSide*Math.min(w,h)/(zoom*Math.min(naturalW,naturalH))));
    }
    private void configure(CameraDevice device,int id,CameraCharacteristics info)throws CameraAccessException{
        Surface target=frames.getSurface();
        request=device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
        request.addTarget(display);request.addTarget(target);
        int[] focus=info.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES);
        if(focus!=null)for(int mode:focus)if(mode==CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE){
            request.set(CaptureRequest.CONTROL_AF_MODE,mode);break;
        }
        device.createCaptureSession(Arrays.asList(display,target),new CameraCaptureSession.StateCallback(){
            @Override public void onConfigured(CameraCaptureSession active){
                if(id!=generation){active.close();return;}
                session=active;
                try{
                    session.setRepeatingRequest(request.build(),null,main);
                    events.available(Boolean.TRUE.equals(info.get(CameraCharacteristics.FLASH_INFO_AVAILABLE)));
                }catch(CameraAccessException|RuntimeException e){fail(id);}
            }
            @Override public void onConfigureFailed(CameraCaptureSession ignored){fail(id);}
        },main);
    }
    boolean torch(boolean enabled){
        if(session==null||request==null)return false;
        try{
            request.set(CaptureRequest.FLASH_MODE,enabled?CaptureRequest.FLASH_MODE_TORCH:CaptureRequest.FLASH_MODE_OFF);
            session.setRepeatingRequest(request.build(),null,main);
            return true;
        }catch(CameraAccessException|RuntimeException e){return false;}
    }
    private void frame(ImageReader reader,int id){
        if(id!=generation)return;
        try(Image image=reader.acquireLatestImage()){
            long now=SystemClock.elapsedRealtime();
            if(image==null||now-lastFrame<190)return;
            lastFrame=now;
            Image.Plane y=image.getPlanes()[0];
            String result=decoder.frame(y.getBuffer(),image.getWidth(),image.getHeight(),
                    y.getRowStride(),y.getPixelStride(),window);
            if(!result.isEmpty())main.post(()->{if(id==generation)events.decoded(result);});
        }catch(IllegalStateException|IllegalArgumentException closed){/* preview stopped during decode */}
    }
}
