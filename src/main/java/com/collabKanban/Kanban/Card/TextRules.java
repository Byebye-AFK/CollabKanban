package com.collabKanban.Kanban.Card;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * What a title and a description may hold, for cards and for the whiteboard tasks that become cards. Checked here so
 * that the person is told what is wrong: left to the database, an over-long value reads as "That already exists"
 * and a NUL character is a 500.
 */
public final class TextRules {

    public static final int MAX_TITLE = 255;
    public static final int MAX_DESCRIPTION = 2000;

    private static final String UNSAVABLE = "That text has characters that can't be saved";

    private TextRules() {
    }

    /** The trimmed one-line title; 400 when nothing in it shows, or it is over-long or holding a control character. */
    public static String title(String value, String blankMessage, String tooLongMessage) {
        String title = value == null ? "" : value.strip();
        if (title.codePoints().noneMatch(TextRules::isVisible)) {
            throw badRequest(blankMessage);
        }
        if (title.chars().anyMatch(Character::isISOControl)) {
            throw badRequest(UNSAVABLE);
        }
        if (length(title) > MAX_TITLE) {
            throw badRequest(tooLongMessage);
        }
        return title;
    }

    /** The description, or null when there is nothing in it. Newlines and tabs are the only control characters. */
    public static String description(String value) {
        String text = text(value, "Descriptions can be up to " + MAX_DESCRIPTION + " characters");
        return text.isBlank() ? null : text;
    }

    /** Multi-line text of up to {@link #MAX_DESCRIPTION} characters, kept as typed; "" for null. */
    public static String text(String value, String tooLongMessage) {
        if (value == null) {
            return "";
        }
        String text = value.replace("\r\n", "\n").replace('\r', '\n');
        if (text.chars().anyMatch(c -> Character.isISOControl(c) && c != '\n' && c != '\t')) {
            throw badRequest(UNSAVABLE);
        }
        if (length(text) > MAX_DESCRIPTION) {
            throw badRequest(tooLongMessage);
        }
        return text;
    }

    /** Whether a character shows at all: a name of only zero-width or filler characters would look empty. */
    private static boolean isVisible(int c) {
        return !Character.isWhitespace(c) && !Character.isSpaceChar(c) && !Character.isISOControl(c)
                && Character.getType(c) != Character.FORMAT
                // Hangul fillers and the empty braille pattern count as letters and symbols, but are blank.
                && c != 0x115F && c != 0x1160 && c != 0x3164 && c != 0xFFA0 && c != 0x2800;
    }

    // Code points, which is what Postgres counts.
    private static int length(String text) {
        return text.codePointCount(0, text.length());
    }

    private static ResponseStatusException badRequest(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
