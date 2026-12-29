package android.graphics;

/** JVM-only capture of the unmodified ARGB buffer passed to Android. */
public final class Bitmap {
    public enum Config { ARGB_8888 }
    public final int[] pixels;

    private Bitmap(int[] pixels) { this.pixels = pixels; }

    public static Bitmap createBitmap(int[] pixels, int width, int height, Config config) {
        if (width != height || pixels.length != width * height || config != Config.ARGB_8888)
            throw new AssertionError("Invalid bitmap dimensions or format");
        return new Bitmap(pixels);
    }
}
