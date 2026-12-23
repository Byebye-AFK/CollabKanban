package com.collabKanban.Kanban.Card;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class TextRulesTest {

    private static String title(String value) {
        return TextRules.title(value, "blank", "long");
    }

    @Test
    void titlesAreTrimmedAndOneLine() {
        assertEquals("a b", title("  a b \n"));
        for (String bad : new String[]{null, "", "  ", "a\u0000b", "a\nb", "a\tb", "x".repeat(256)}) {
            assertThrows(ResponseStatusException.class, () -> title(bad));
        }
        for (String blank : new String[]{"\u200B", "\u00A0", "\u3164", "\u2800 \uFEFF"}) {
            assertEquals("blank", assertThrows(ResponseStatusException.class, () -> title(blank)).getReason());
        }
        // Joiners stay allowed inside a name: emoji and several scripts need them.
        assertEquals("👩\u200D💻", title("👩\u200D💻"));
        // Counted as Postgres counts: 255 characters outside the BMP are 510 Java chars.
        assertEquals(510, title("😀".repeat(255)).length());
    }

    @Test
    void descriptionsKeepNewlinesAndTabsAndAreNullWhenEmpty() {
        assertEquals("a\nb\nc\td", TextRules.description("a\r\nb\rc\td"));
        assertNull(TextRules.description(null));
        assertNull(TextRules.description(""));
        assertNull(TextRules.description(" \n "));
        assertThrows(ResponseStatusException.class, () -> TextRules.description("a\u0000"));
        assertThrows(ResponseStatusException.class, () -> TextRules.description("a\u0007"));
        assertThrows(ResponseStatusException.class, () -> TextRules.description("x".repeat(2001)));
        assertEquals(2000, TextRules.description("x".repeat(2000)).length());
    }
}
