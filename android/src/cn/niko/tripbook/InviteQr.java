package cn.niko.tripbook;

import android.graphics.Bitmap;
import io.nayuki.qrcodegen.QrCode;
import java.util.Arrays;

/** Renders invitations entirely in memory. Never persist or log the link. */
final class InviteQr {
    private InviteQr() {}

    // Project Nayuki v1.8.0, java/src/main/java/io/nayuki/qrcodegen
    // https://github.com/nayuki/QR-Code-generator/tree/v1.8.0
    // Keep the upstream notice in the compiled APK as well as the sources.
    static final String LICENSE =
        "QR Code generator library (Java)\n" +
        "\n" +
        "Copyright (c) Project Nayuki. (MIT License)\n" +
        "https://www.nayuki.io/page/qr-code-generator-library\n" +
        "\n" +
        "Permission is hereby granted, free of charge, to any person obtaining a copy of\n" +
        "this software and associated documentation files (the \"Software\"), to deal in\n" +
        "the Software without restriction, including without limitation the rights to\n" +
        "use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of\n" +
        "the Software, and to permit persons to whom the Software is furnished to do so,\n" +
        "subject to the following conditions:\n" +
        "- The above copyright notice and this permission notice shall be included in\n" +
        "  all copies or substantial portions of the Software.\n" +
        "- The Software is provided \"as is\", without warranty of any kind, express or\n" +
        "  implied, including but not limited to the warranties of merchantability,\n" +
        "  fitness for a particular purpose and noninfringement. In no event shall the\n" +
        "  authors or copyright holders be liable for any claim, damages or other\n" +
        "  liability, whether in an action of contract, tort or otherwise, arising from,\n" +
        "  out of or in connection with the Software or the use or other dealings in the\n" +
        "  Software.";

    static Bitmap bitmap(String text, int sizePixels) {
        if (text == null || text.isEmpty() || text.length() > 2048)
            throw new IllegalArgumentException("邀请链接无效");
        QrCode qr = QrCode.encodeText(text, QrCode.Ecc.MEDIUM);
        // Whole pixels only. Leave at least four white modules on every edge.
        int module = sizePixels / (qr.size + 8);
        if (module < 1 || sizePixels > 2048)
            throw new IllegalArgumentException("二维码尺寸不合适");
        int inset = (sizePixels - qr.size * module) / 2;
        int[] pixels = new int[sizePixels * sizePixels];
        Arrays.fill(pixels, 0xFFFFFFFF);
        for (int y = 0; y < qr.size; y++) {
            int row = (inset + y * module) * sizePixels;
            for (int x = 0; x < qr.size; x++) {
                if (!qr.getModule(x, y)) continue;
                int start = row + inset + x * module;
                Arrays.fill(pixels, start, start + module, 0xFF000000);
            }
            for (int i = 1; i < module; i++)
                System.arraycopy(pixels, row, pixels, row + i * sizePixels, sizePixels);
        }
        return Bitmap.createBitmap(pixels, sizePixels, sizePixels, Bitmap.Config.ARGB_8888);
    }
}
