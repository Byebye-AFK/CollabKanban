package com.collabKanban.Kanban.UserSpace;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.text.Normalizer;

/**
 * The rules for a name set on the profile page: NFC, trimmed, 1 to 50 code points, nothing that is invisible or
 * that reorders the surrounding text. Signup and OAuth keep their own, looser rules.
 */
final class ProfileNames {

    static final int MAX_CODE_POINTS = 50;
    /** Far beyond any accepted name; stops a huge body before it is normalised. */
    private static final int MAX_RAW_LENGTH = 1000;

    /** Stacked accents beyond this spill over neighbouring rows; no script needs more. */
    private static final int MAX_STACKED_MARKS = 5;

    private static final int ZWNJ = 0x200C;
    private static final int ZWJ = 0x200D;

    private ProfileNames() {
    }

    /** The name as it should be stored, or 400 with a message for the person. */
    static String clean(String raw) {
        if (raw == null) {
            throw invalid("Enter your name");
        }
        if (raw.length() > MAX_RAW_LENGTH) {
            throw tooLong();
        }
        String name = trim(Normalizer.normalize(raw, Normalizer.Form.NFC)).replaceAll("([ \\p{Zs}])[ \\p{Zs}]+", "$1");
        if (name.codePoints().anyMatch(ProfileNames::isForbidden) || hasMessyRun(name)) {
            throw invalid("Your name contains characters that are not allowed");
        }
        if (name.codePoints().noneMatch(ProfileNames::isVisible)) {
            throw invalid("Enter your name");
        }
        if (name.codePointCount(0, name.length()) > MAX_CODE_POINTS) {
            throw tooLong();
        }
        return name;
    }

    /** Too many accents on one letter, or joiners in a row, which are invisible padding. */
    private static boolean hasMessyRun(String name) {
        int marks = 0;
        int previous = -1;
        for (int c : name.codePoints().toArray()) {
            marks = isMark(c) ? marks + 1 : 0;
            if (marks > MAX_STACKED_MARKS || (isJoiner(c) && isJoiner(previous))) {
                return true;
            }
            previous = c;
        }
        return false;
    }

    private static boolean isJoiner(int c) {
        return c == ZWJ || c == ZWNJ;
    }

    private static boolean isMark(int c) {
        int type = Character.getType(c);
        return type == Character.NON_SPACING_MARK || type == Character.ENCLOSING_MARK
                || type == Character.COMBINING_SPACING_MARK;
    }

    // String.strip() leaves no-break spaces, and a joiner or direction mark at either end does nothing useful.
    private static String trim(String value) {
        int start = 0;
        int end = value.length();
        while (start < end && isPadding(value.codePointAt(start))) {
            start += Character.charCount(value.codePointAt(start));
        }
        while (end > start && isPadding(value.codePointBefore(end))) {
            end -= Character.charCount(value.codePointBefore(end));
        }
        return value.substring(start, end);
    }

    private static boolean isPadding(int c) {
        return Character.isWhitespace(c) || Character.isSpaceChar(c) || isJoiner(c)
                || c == 0x200E || c == 0x200F;
    }

    // Cc and Cf cover the controls, the bidi overrides and isolates, zero-width space, BOM and soft hyphen.
    // ZWJ and ZWNJ are Cf too, but several scripts and emoji sequences need them. The last group are characters
    // that draw nothing although Unicode files them as letters, marks, symbols or not yet assigned. Variation
    // selectors stay allowed: emoji and some Japanese names use them.
    private static boolean isForbidden(int c) {
        if (isJoiner(c)) {
            return false;
        }
        return switch (Character.getType(c)) {
            case Character.CONTROL, Character.FORMAT, Character.SURROGATE, Character.PRIVATE_USE,
                 Character.LINE_SEPARATOR, Character.PARAGRAPH_SEPARATOR -> true;
            default -> c == 0x115F || c == 0x1160 || c == 0x3164 || c == 0xFFA0 || c == 0x2800
                    || c == 0x034F || c == 0x17B4 || c == 0x17B5 || c == 0x1D159 || c == 0x2065
                    || (c >= 0xFFF0 && c <= 0xFFF8) || (c >= 0xE01F0 && c <= 0xE0FFF);
        };
    }

    // Accents, variation selectors and spaces alone would leave the name looking empty.
    private static boolean isVisible(int c) {
        return !isPadding(c) && !isMark(c);
    }

    private static ResponseStatusException tooLong() {
        return invalid("Your name can be at most " + MAX_CODE_POINTS + " characters");
    }

    private static ResponseStatusException invalid(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
