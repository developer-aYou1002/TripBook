package cn.niko.tripbook;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/** No real servers or Android threads. Hold the network while opening a local
 * ledger, then exercise both queues against the same bridge lock. */
public final class SyncWorkersTest {
    private static void await(CountDownLatch latch)throws Exception{
        if(!latch.await(5,TimeUnit.SECONDS))throw new AssertionError("worker timeout");
    }
    public static void main(String[] args)throws Exception{
        SyncWorkers queues=new SyncWorkers();
        CountDownLatch fetching=new CountDownLatch(1),finishFetch=new CountDownLatch(1);
        CountDownLatch ledgerReady=new CountDownLatch(1),done=new CountDownLatch(2);
        AtomicBoolean evaluating=new AtomicBoolean();
        AtomicReference<Throwable> failure=new AtomicReference<>();
        try{
            for(String lane:new String[]{"server","ledger"}){
                Runnable task=()->{
                    try{
                        if("server".equals(lane)){
                            fetching.countDown();
                            await(finishFetch);
                        }else{
                            await(fetching);
                            queues.bridge(()->"local review");
                            ledgerReady.countDown();
                        }
                        for(int i=0;i<500;i++){
                            String value=lane+i;
                            String result=queues.bridge(()->{
                                if(!evaluating.compareAndSet(false,true))throw new AssertionError("overlapping evaluations");
                                Thread.yield();
                                evaluating.set(false);
                                return value;
                            });
                            if(!value.equals(result))throw new AssertionError("wrong callback");
                        }
                    }catch(Throwable problem){failure.compareAndSet(null,problem);}
                    finally{done.countDown();}
                };
                if("server".equals(lane))queues.execute(task);else queues.local(task);
            }
            await(ledgerReady);finishFetch.countDown();await(done);
            if(failure.get()!=null)throw new AssertionError(failure.get());
        }finally{finishFetch.countDown();queues.shutdown();}
        System.out.println("OK Android offline ledger bypasses blocked network; WebView calls remain serialized");
    }
}
