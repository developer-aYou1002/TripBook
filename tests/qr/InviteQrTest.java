package cn.niko.tripbook;

import com.google.zxing.BinaryBitmap;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import io.nayuki.qrcodegen.QrCode;
import java.awt.image.BufferedImage;
import java.io.File;
import javax.imageio.ImageIO;

public final class InviteQrTest {
    static void check(int[] pixels, int side, String link) throws Exception {
        int modules = QrCode.encodeText(link, QrCode.Ecc.MEDIUM).size;
        int border = 4 * (side / (modules + 8));
        for (int y = 0; y < side; y++) {
            for (int x = 0; x < side; x++) {
                if (x >= border && x < side - border && y >= border && y < side - border) continue;
                if (pixels[y * side + x] != 0xFFFFFFFF) throw new AssertionError("Nonwhite quiet zone");
            }
        }
        RGBLuminanceSource source = new RGBLuminanceSource(side, side, pixels);
        BinaryBitmap image = new BinaryBitmap(new HybridBinarizer(source));
        String result = new QRCodeReader().decode(image).getText();
        if (!link.equals(result)) throw new AssertionError("QR round trip mismatch");
    }

    public static void main(String[] args) throws Exception {
        for (int i = 0; i < args.length; i++) {
            String link = args[i];
            BufferedImage web = ImageIO.read(new File(i + ".png"));
            int side = web.getWidth();
            if (side != web.getHeight()) throw new AssertionError("Web QR is not square");
            check(InviteQr.bitmap(link, side).pixels, side, link);
            check(InviteQr.bitmap(link, 699).pixels, 699, link);
            check(web.getRGB(0, 0, side, side, null, 0, side), side, link);
        }
        System.out.println("ZXing decoded WebKit screenshots and both Android sizes for "
            + args.length + " local-only sample links.");
    }
}
