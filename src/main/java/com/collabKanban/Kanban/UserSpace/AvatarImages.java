package com.collabKanban.Kanban.UserSpace;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.Rectangle;
import java.awt.RenderingHints;
import java.awt.color.ColorSpace;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.awt.image.Raster;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

/**
 * Turns an uploaded file into the stored picture: a 256x256 JPEG, centre-cropped, with nothing of the original
 * file kept but its pixels. The content decides what the file is; its name and Content-Type are never read.
 *
 * The upload is hostile input, so: only the JPEG and PNG readers are used, the dimensions are checked before any
 * pixel is decoded, only the centre square is decoded (subsampled when large), and few decodes run at once.
 */
@Component
public class AvatarImages {

    static final int SIZE = 256;
    static final long MAX_PIXELS = 16_000_000;
    private static final float QUALITY = 0.9f;
    private static final int MAX_CONCURRENT = 2;
    private static final int WAIT_SECONDS = 10;

    /**
     * A progressive JPEG stores its picture as several scans, about 10 in normal files. Each one makes the
     * decoder walk the whole image again but costs only a few bytes, so a 20 KB file could take a minute.
     */
    static final int MAX_JPEG_SCANS = 20;

    static final String NOT_AN_IMAGE = "That file is not a readable JPEG or PNG picture";
    static final String TOO_MANY_PIXELS = "That picture has too many pixels. The limit is 16 megapixels.";

    static {
        // Uploads are small: keep them in memory rather than in ImageIO's temporary files.
        ImageIO.setUseCache(false);
    }

    private final Semaphore slots = new Semaphore(MAX_CONCURRENT, true);

    /** The JPEG to store; 400 if the bytes are not a usable picture, 429 if too many are being processed. */
    public byte[] process(byte[] upload) {
        // Encoding is outside the try: a failure there is the server's, not the file's.
        return encode(decode(upload));
    }

    private BufferedImage decode(byte[] upload) {
        acquireSlot();
        try {
            return convert(upload);
        } catch (IOException | RuntimeException e) {
            if (e instanceof ResponseStatusException refused) {
                throw refused;
            }
            // Decoders report damaged files with many exception types; all of them are the file's fault.
            throw invalid(NOT_AN_IMAGE);
        } finally {
            slots.release();
        }
    }

    private void acquireSlot() {
        try {
            if (slots.tryAcquire(WAIT_SECONDS, TimeUnit.SECONDS)) {
                return;
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "The server is busy with other pictures. Please try again in a moment.");
    }

    // Start-of-scan markers (FF DA). Compressed data cannot contain the pair, since JPEG escapes every FF in it.
    // Counting them everywhere, rather than parsing the file, leaves no way to hide one from this check.
    private static int countScans(byte[] jpeg) {
        int scans = 0;
        for (int i = 0; i + 1 < jpeg.length; i++) {
            if (jpeg[i] == (byte) 0xFF && jpeg[i + 1] == (byte) 0xDA) {
                scans++;
            }
        }
        return scans;
    }

    private BufferedImage convert(byte[] upload) throws IOException {
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(upload))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) {
                throw invalid(NOT_AN_IMAGE);
            }
            ImageReader reader = readers.next();
            try {
                String format = reader.getFormatName();
                boolean jpeg = format.equalsIgnoreCase("JPEG");
                if (!jpeg && !format.equalsIgnoreCase("png")) {
                    throw invalid(NOT_AN_IMAGE);
                }
                if (jpeg && countScans(upload) > MAX_JPEG_SCANS) {
                    throw invalid(NOT_AN_IMAGE);
                }
                reader.setInput(in, true, true);
                BufferedImage square = flatten(decodeCentreSquare(reader));
                BufferedImage scaled = scale(square);
                return jpeg ? orient(scaled, ExifOrientation.of(upload)) : scaled;
            } finally {
                reader.dispose();
            }
        }
    }

    private static BufferedImage decodeCentreSquare(ImageReader reader) throws IOException {
        int width = reader.getWidth(0);
        int height = reader.getHeight(0);
        if (width < 1 || height < 1) {
            throw invalid(NOT_AN_IMAGE);
        }
        if ((long) width * height > MAX_PIXELS) {
            throw invalid(TOO_MANY_PIXELS);
        }
        int side = Math.min(width, height);
        ImageReadParam param = reader.getDefaultReadParam();
        param.setSourceRegion(new Rectangle((width - side) / 2, (height - side) / 2, side, side));
        // Keep at least twice the output size, so the smooth scaling below has something to average.
        int step = Math.max(1, side / (SIZE * 2));
        param.setSourceSubsampling(step, step, 0, 0);

        // The JPEG reader only warns about a cut-off file and fills the rest with grey.
        boolean[] truncated = {false};
        reader.addIIOReadWarningListener((source, warning) -> {
            if (warning.contains("Premature end") || warning.contains("Truncated")) {
                truncated[0] = true;
            }
        });
        BufferedImage image = reader.read(0, param);
        if (truncated[0]) {
            throw invalid(NOT_AN_IMAGE);
        }
        return image;
    }

    /** Onto opaque RGB with a white background, since JPEG has no transparency. */
    private static BufferedImage flatten(BufferedImage source) {
        BufferedImage picture = isPlainGray(source) ? grayToRgb(source) : source;
        BufferedImage flat = new BufferedImage(picture.getWidth(), picture.getHeight(), BufferedImage.TYPE_INT_RGB);
        Graphics2D g = flat.createGraphics();
        try {
            g.setColor(Color.WHITE);
            g.fillRect(0, 0, flat.getWidth(), flat.getHeight());
            g.drawImage(picture, 0, 0, null);
        } finally {
            g.dispose();
        }
        return flat;
    }

    private static boolean isPlainGray(BufferedImage image) {
        return image.getColorModel().getColorSpace().getType() == ColorSpace.TYPE_GRAY
                && !image.getColorModel().hasAlpha();
    }

    // Java treats gray samples as linear light, so drawing them onto RGB would visibly brighten the picture.
    private static BufferedImage grayToRgb(BufferedImage gray) {
        Raster raster = gray.getRaster();
        int bits = raster.getSampleModel().getSampleSize(0);
        int max = (1 << bits) - 1;
        BufferedImage rgb = new BufferedImage(gray.getWidth(), gray.getHeight(), BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < gray.getHeight(); y++) {
            for (int x = 0; x < gray.getWidth(); x++) {
                int v = raster.getSample(x, y, 0) * 255 / max;
                rgb.setRGB(x, y, v << 16 | v << 8 | v);
            }
        }
        return rgb;
    }

    /** Halves repeatedly before the last step; one big jump would skip most source pixels. */
    private static BufferedImage scale(BufferedImage source) {
        BufferedImage current = source;
        while (current.getWidth() >= SIZE * 2) {
            current = draw(current, current.getWidth() / 2, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        }
        return draw(current, SIZE, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
    }

    private static BufferedImage draw(BufferedImage source, int size, Object interpolation) {
        BufferedImage target = new BufferedImage(size, size, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = target.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, interpolation);
            g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            g.drawImage(source, 0, 0, size, size, null);
        } finally {
            g.dispose();
        }
        return target;
    }

    /** Applies an EXIF orientation to the square picture. */
    private static BufferedImage orient(BufferedImage source, int orientation) {
        int n = source.getWidth();
        // AffineTransform(m00, m10, m01, m11, m02, m12): x' = m00 x + m01 y + m02, y' = m10 x + m11 y + m12.
        AffineTransform transform = switch (orientation) {
            case 2 -> new AffineTransform(-1, 0, 0, 1, n, 0);
            case 3 -> new AffineTransform(-1, 0, 0, -1, n, n);
            case 4 -> new AffineTransform(1, 0, 0, -1, 0, n);
            case 5 -> new AffineTransform(0, 1, 1, 0, 0, 0);
            case 6 -> new AffineTransform(0, 1, -1, 0, n, 0);
            case 7 -> new AffineTransform(0, -1, -1, 0, n, n);
            case 8 -> new AffineTransform(0, -1, 1, 0, 0, n);
            default -> null;
        };
        if (transform == null) {
            return source;
        }
        BufferedImage target = new BufferedImage(n, n, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = target.createGraphics();
        try {
            g.drawImage(source, transform, null);
        } finally {
            g.dispose();
        }
        return target;
    }

    // No metadata is passed to the writer, so nothing from the source file (EXIF, location) survives.
    private static byte[] encode(BufferedImage image) {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ImageOutputStream out = ImageIO.createImageOutputStream(bytes)) {
            writer.setOutput(out);
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(QUALITY);
            writer.write(null, new IIOImage(image, null, null), param);
        } catch (IOException e) {
            throw new IllegalStateException("Could not encode the picture", e);
        } finally {
            writer.dispose();
        }
        return bytes.toByteArray();
    }

    private static ResponseStatusException invalid(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
