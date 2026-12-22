package com.collabKanban.Kanban.UserSpace;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ProfileNamesTest {

    private static final String GRIN = Character.toString(0x1F600);

    private static void assertRefused(String raw, String message) {
        assertThatThrownBy(() -> ProfileNames.clean(raw))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                    assertThat(e.getStatusCode().value()).isEqualTo(400);
                    assertThat(e.getReason()).isEqualTo(message);
                });
    }

    private static String with(int codePoint) {
        return "Ann" + Character.toString(codePoint) + "Lee";
    }

    @Test
    void trimsAndNormalises() {
        assertThat(ProfileNames.clean("  Ann Lee \n")).isEqualTo("Ann Lee");
        assertThat(ProfileNames.clean("\u00A0\u3000Ann\u200D")).isEqualTo("Ann");
        assertThat(ProfileNames.clean("Jose\u0301")).isEqualTo("Jos\u00E9");
    }

    @Test
    void blankNamesAreRefused() {
        for (String raw : new String[]{null, "", "   ", "\u00A0", "\u200D\u200C", "\uFE0F", "\u0301"}) {
            assertRefused(raw, "Enter your name");
        }
    }

    @Test
    void lengthIsCountedInCodePointsAfterTrimming() {
        assertThat(ProfileNames.clean("  " + "a".repeat(50) + "  ")).hasSize(50);
        // 50 emoji are 100 Java chars and still fit.
        assertThat(ProfileNames.clean(GRIN.repeat(50))).isEqualTo(GRIN.repeat(50));
        String tooLong = "Your name can be at most 50 characters";
        assertRefused(GRIN.repeat(51), tooLong);
        assertRefused("a".repeat(51), tooLong);
        assertRefused("a".repeat(100_000), tooLong);
    }

    @Test
    void invisibleControlAndReorderingCharactersAreRefused() {
        int[] bad = {0x0000, 0x0009, 0x000A, 0x007F, 0x00AD, 0x200B, 0x200E, 0x200F, 0x202A, 0x202E, 0x2066,
                0x2069, 0x2028, 0x2029, 0x2060, 0xFEFF, 0xD800, 0xE000, 0x3164, 0x2800, 0xE0041};
        for (int c : bad) {
            assertRefused(with(c), "Your name contains characters that are not allowed");
        }
    }

    @Test
    void joinersInsideANameAreKept() {
        assertThat(ProfileNames.clean(with(0x200C))).isEqualTo(with(0x200C));
        String family = Character.toString(0x1F469) + "\u200D" + Character.toString(0x1F4BB);
        assertThat(ProfileNames.clean(family)).isEqualTo(family);
    }

    @Test
    void charactersThatDrawNothingAreRefused() {
        for (int c : new int[]{0x034F, 0x17B4, 0x17B5, 0x1D159, 0x2065, 0xFFF0, 0xE01F0}) {
            assertRefused(with(c), "Your name contains characters that are not allowed");
        }
    }

    @Test
    void messyRunsAreTidiedOrRefused() {
        assertThat(ProfileNames.clean("Ann    Lee")).isEqualTo("Ann Lee");
        assertThat(ProfileNames.clean("\u5C71\u3000\u3000\u7530")).isEqualTo("\u5C71\u3000\u7530");
        String notAllowed = "Your name contains characters that are not allowed";
        assertRefused("Z" + "\u0335".repeat(6), notAllowed);
        assertRefused("Ann\u200D\u200DLee", notAllowed);
    }

    @Test
    void realNamesInManyScriptsAreKept() {
        // Hebrew with points, Thai with stacked marks, Hindi with a joiner, and a Japanese kanji variant.
        for (String name : new String[]{"\u05E9\u05C1\u05B8\u05DC\u05D5\u05B9\u05DD", "\u0E19\u0E49\u0E33",
                "\u0915\u094D\u200D\u0937", "\u845B\uDB40\uDD00", "Nguy\u1EC5n", "O'Brien-Smith"}) {
            assertThat(ProfileNames.clean(name)).isEqualTo(java.text.Normalizer.normalize(name, java.text.Normalizer.Form.NFC));
        }
        // A direction mark that a phone keyboard leaves at the end is dropped, not refused.
        assertThat(ProfileNames.clean("\u05D3\u05DF\u200F")).isEqualTo("\u05D3\u05DF");
    }
}
