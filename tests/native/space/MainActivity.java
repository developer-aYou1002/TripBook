package cn.niko.tripbook;
import android.content.Context;

final class MainActivity extends Context {
    private final UserSpace active;
    MainActivity(UserSpace active){super(null);this.active = active;}
    UserSpace space(){return active;}
}
