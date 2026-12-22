package com.collabKanban.Kanban.UserSpace;

import org.junit.jupiter.api.Test;
import java.time.Duration;
import java.io.UncheckedIOException;
import java.io.IOException;
import javax.imageio.stream.ImageOutputStream;
import javax.imageio.ImageWriter;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageIO;
import javax.imageio.IIOImage;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Random;
import java.util.zip.CRC32;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class AvatarImagesTest {

    private final AvatarImages images = new AvatarImages();

    private BufferedImage process(byte[] upload) {
        byte[] out = images.process(upload);
        assertThat(out[0] & 0xFF).isEqualTo(0xFF);
        assertThat(out[1] & 0xFF).isEqualTo(0xD8);
        BufferedImage image = TestImages.decode(out);
        assertThat(image.getWidth()).isEqualTo(256);
        assertThat(image.getHeight()).isEqualTo(256);
        return image;
    }

    private static void assertColour(BufferedImage image, int x, int y, Color expected) {
        Color actual = new Color(image.getRGB(x, y));
        assertThat(actual.getRed()).isBetween(expected.getRed() - 12, expected.getRed() + 12);
        assertThat(actual.getGreen()).isBetween(expected.getGreen() - 12, expected.getGreen() + 12);
        assertThat(actual.getBlue()).isBetween(expected.getBlue() - 12, expected.getBlue() + 12);
    }

    private void assertRefused(byte[] upload, String message) {
        assertThatThrownBy(() -> images.process(upload))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                    assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(e.getReason()).isEqualTo(message);
                });
    }

    @Test
    void jpegBecomesASquareJpeg() {
        BufferedImage source = TestImages.filled(600, 600, BufferedImage.TYPE_INT_RGB, Color.BLUE);
        assertColour(process(TestImages.encode(source, "jpg")), 128, 128, Color.BLUE);
    }

    @Test
    void transparencyIsFlattenedOntoWhite() {
        BufferedImage source = new BufferedImage(300, 300, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = source.createGraphics();
        g.setColor(Color.RED);
        g.fillRect(0, 0, 150, 300);
        g.dispose();

        BufferedImage out = process(TestImages.encode(source, "png"));

        assertColour(out, 60, 128, Color.RED);
        assertColour(out, 200, 128, Color.WHITE);
    }

    @Test
    void wideAndTallPicturesAreCroppedToTheirCentre() {
        for (boolean wide : new boolean[]{true, false}) {
            BufferedImage source = TestImages.filled(wide ? 900 : 300, wide ? 300 : 900,
                    BufferedImage.TYPE_INT_RGB, Color.RED);
            Graphics2D g = source.createGraphics();
            g.setColor(Color.GREEN);
            g.fillRect(wide ? 300 : 0, wide ? 0 : 300, 300, 300);
            g.dispose();

            BufferedImage out = process(TestImages.encode(source, "png"));

            assertColour(out, 4, 4, Color.GREEN);
            assertColour(out, 251, 251, Color.GREEN);
        }
    }

    @Test
    void largeAndTinyPicturesBothComeOutAtFullSize() {
        assertColour(process(TestImages.png(3000, 2000, Color.ORANGE)), 255, 255, Color.ORANGE);
        assertColour(process(TestImages.png(1, 1, Color.ORANGE)), 128, 128, Color.ORANGE);
    }

    @Test
    void grayPicturesKeepTheirBrightness() {
        BufferedImage source = new BufferedImage(300, 300, BufferedImage.TYPE_BYTE_GRAY);
        for (int y = 0; y < 300; y++) {
            for (int x = 0; x < 300; x++) {
                source.getRaster().setSample(x, y, 0, 128);
            }
        }
        for (String format : new String[]{"png", "jpg"}) {
            assertColour(process(TestImages.encode(source, format)), 128, 128, new Color(128, 128, 128));
        }
    }

    // A JPEG stored sideways: EXIF orientation 6 means "turn it a quarter clockwise to view".
    @Test
    void exifOrientationIsAppliedAndTheMetadataDropped() {
        BufferedImage source = TestImages.filled(300, 300, BufferedImage.TYPE_INT_RGB, Color.BLUE);
        Graphics2D g = source.createGraphics();
        g.setColor(Color.RED);
        g.fillRect(0, 0, 150, 300);
        g.dispose();
        byte[] upload = withExifOrientation(TestImages.encode(source, "jpg"), 6);

        byte[] stored = images.process(upload);

        BufferedImage out = TestImages.decode(stored);
        assertColour(out, 128, 40, Color.RED);
        assertColour(out, 128, 215, Color.BLUE);
        assertThat(new String(stored, StandardCharsets.ISO_8859_1)).doesNotContain("Exif");
    }

    private static byte[] withExifOrientation(byte[] jpeg, int orientation) {
        ByteBuffer exif = ByteBuffer.allocate(36);
        exif.put((byte) 0xFF).put((byte) 0xE1).putShort((short) 34);
        exif.put("Exif\0\0".getBytes(StandardCharsets.US_ASCII));
        exif.put((byte) 'M').put((byte) 'M').putShort((short) 42).putInt(8);
        exif.putShort((short) 1).putShort((short) 0x0112).putShort((short) 3).putInt(1)
                .putShort((short) orientation).putShort((short) 0).putInt(0);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(jpeg, 0, 2);
        out.writeBytes(exif.array());
        out.write(jpeg, 2, jpeg.length - 2);
        return out.toByteArray();
    }

    @Test
    void tooManyPixelsAreRefusedFromTheHeaderAlone() {
        // Only a header claiming 100000 x 100000: decoding it would fail differently, or exhaust memory.
        assertRefused(pngHeader(100_000, 100_000), AvatarImages.TOO_MANY_PIXELS);
        assertRefused(pngHeader(4001, 4000), AvatarImages.TOO_MANY_PIXELS);
    }

    private static byte[] pngHeader(int width, int height) {
        ByteBuffer chunk = ByteBuffer.allocate(17);
        chunk.put("IHDR".getBytes(StandardCharsets.US_ASCII)).putInt(width).putInt(height)
                .put(new byte[]{8, 2, 0, 0, 0});
        CRC32 crc = new CRC32();
        crc.update(chunk.array());
        ByteBuffer png = ByteBuffer.allocate(8 + 4 + 17 + 4 + 12);
        png.put(new byte[]{(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10});
        png.putInt(13).put(chunk.array()).putInt((int) crc.getValue());
        png.putInt(0).put("IDAT".getBytes(StandardCharsets.US_ASCII)).putInt(0);
        return png.array();
    }

    @Test
    void anythingThatIsNotAJpegOrPngIsRefused() {
        byte[] junk = new byte[2000];
        new Random(1).nextBytes(junk);
        assertRefused(junk, AvatarImages.NOT_AN_IMAGE);
        assertRefused(new byte[0], AvatarImages.NOT_AN_IMAGE);
        assertRefused("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"
                .getBytes(StandardCharsets.UTF_8), AvatarImages.NOT_AN_IMAGE);
        assertRefused("<!doctype html><html><body>hi</body></html>".getBytes(StandardCharsets.UTF_8),
                AvatarImages.NOT_AN_IMAGE);
        BufferedImage picture = TestImages.filled(20, 20, BufferedImage.TYPE_INT_RGB, Color.RED);
        assertRefused(TestImages.encode(picture, "gif"), AvatarImages.NOT_AN_IMAGE);
        assertRefused(TestImages.encode(picture, "bmp"), AvatarImages.NOT_AN_IMAGE);
    }

    @Test
    void truncatedAndDamagedFilesAreRefused() {
        BufferedImage noisy = new BufferedImage(400, 400, BufferedImage.TYPE_INT_RGB);
        Random random = new Random(2);
        for (int y = 0; y < 400; y++) {
            for (int x = 0; x < 400; x++) {
                noisy.setRGB(x, y, random.nextInt());
            }
        }
        for (String format : new String[]{"png", "jpg"}) {
            byte[] whole = TestImages.encode(noisy, format);
            assertRefused(Arrays.copyOf(whole, whole.length / 2), AvatarImages.NOT_AN_IMAGE);
            assertRefused(Arrays.copyOf(whole, 12), AvatarImages.NOT_AN_IMAGE);
        }
    }

    // Each failure must give its decode slot back, or the third bad file would block everyone.
    @Test
    void failuresDoNotUseUpTheDecodeSlots() {
        for (int i = 0; i < 6; i++) {
            assertRefused(new byte[]{1, 2, 3}, AvatarImages.NOT_AN_IMAGE);
        }
        process(TestImages.png(10, 10, Color.RED));
    }

    /** Each extra scan is a few bytes that make the decoder walk all the pixels again. */
    @Test
    void aJpegWithManyScansIsRefusedWithoutDecodingIt() {
        byte[] picture = progressiveJpeg();
        byte[] lastScan = {(byte) 0xFF, (byte) 0xDA, 0, 8, 1, 1, 0, 1, 63, 0, 0};
        ByteArrayOutputStream bomb = new ByteArrayOutputStream();
        bomb.write(picture, 0, picture.length - 2);
        for (int i = 0; i < 2_000; i++) {
            bomb.write(lastScan, 0, lastScan.length);
        }
        bomb.write(picture, picture.length - 2, 2);

        assertTimeoutPreemptively(Duration.ofSeconds(1),
                () -> assertRefused(bomb.toByteArray(), AvatarImages.NOT_AN_IMAGE));
    }

    @Test
    void anOrdinaryProgressiveJpegIsAccepted() {
        assertThat(TestImages.decode(images.process(progressiveJpeg())).getWidth()).isEqualTo(AvatarImages.SIZE);
    }

    private static byte[] progressiveJpeg() {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ImageOutputStream out = ImageIO.createImageOutputStream(bytes)) {
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setProgressiveMode(ImageWriteParam.MODE_DEFAULT);
            writer.setOutput(out);
            writer.write(null, new IIOImage(
                    TestImages.filled(600, 400, BufferedImage.TYPE_INT_RGB, Color.RED), null, null), param);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } finally {
            writer.dispose();
        }
        return bytes.toByteArray();
    }
}
