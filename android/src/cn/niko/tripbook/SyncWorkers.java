package cn.niko.tripbook;

import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Network requests can block for seconds even if the phone reports connectivity.
 * Local ledger work may pass a blocked request but cannot interleave a WebView
 * evaluation with another evaluation. Only the network queue writes sync links. */
final class SyncWorkers {
    private final ExecutorService network=Executors.newSingleThreadExecutor();
    private final ExecutorService ledger=Executors.newSingleThreadExecutor();
    void execute(Runnable action){network.execute(action);}
    void local(Runnable action){ledger.execute(action);}
    synchronized <T> T bridge(Callable<T> call)throws Exception{return call.call();}
    void shutdown(){network.shutdown();ledger.shutdown();}
}
