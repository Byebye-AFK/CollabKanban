package com.collabKanban.Kanban.UserSpace;

/**
 * Reads the orientation tag (1 to 8) of a JPEG's EXIF block, so a sideways phone photo is stored upright after
 * the metadata is dropped. Anything missing or malformed means 1 (as stored).
 */
final class ExifOrientation {

    private static final int ORIENTATION_TAG = 0x0112;

    private ExifOrientation() {
    }

    static int of(byte[] jpeg) {
        int i = 2; // past the start-of-image marker
        while (i + 4 <= jpeg.length && (jpeg[i] & 0xFF) == 0xFF) {
            int marker = jpeg[i + 1] & 0xFF;
            if (marker == 0xDA) { // image data starts: no EXIF block
                break;
            }
            int length = u16(jpeg, i + 2, false);
            int end = i + 2 + length;
            if (length < 2 || end > jpeg.length) {
                break;
            }
            if (marker == 0xE1 && length >= 16 && jpeg[i + 4] == 'E' && jpeg[i + 5] == 'x' && jpeg[i + 6] == 'i'
                    && jpeg[i + 7] == 'f') {
                return fromTiff(jpeg, i + 10, end);
            }
            i = end;
        }
        return 1;
    }

    private static int fromTiff(byte[] data, int tiff, int end) {
        boolean little = data[tiff] == 'I';
        long directory = tiff + u32(data, tiff + 4, little);
        if (directory < tiff || directory + 2 > end) {
            return 1;
        }
        int entries = u16(data, (int) directory, little);
        for (int n = 0; n < entries; n++) {
            long entry = directory + 2 + 12L * n;
            if (entry + 12 > end) {
                break;
            }
            if (u16(data, (int) entry, little) == ORIENTATION_TAG) {
                int value = u16(data, (int) entry + 8, little);
                return value >= 1 && value <= 8 ? value : 1;
            }
        }
        return 1;
    }

    private static int u16(byte[] d, int at, boolean little) {
        int a = d[at] & 0xFF;
        int b = d[at + 1] & 0xFF;
        return little ? a | b << 8 : a << 8 | b;
    }

    private static long u32(byte[] d, int at, boolean little) {
        long first = u16(d, at, little);
        long second = u16(d, at + 2, little);
        return little ? first | second << 16 : first << 16 | second;
    }
}
