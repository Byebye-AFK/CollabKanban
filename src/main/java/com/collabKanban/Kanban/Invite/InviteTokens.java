package com.collabKanban.Kanban.Invite;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.regex.Pattern;

/**
 * Share-link tokens: 32 random bytes, base64url without padding (43 characters). The database keeps only the
 * hex SHA-256 of the token, so a leaked database does not leak working links. 256 bits of randomness make a
 * plain (unsalted) hash safe: there is nothing to guess.
 */
public final class InviteTokens {

    private static final SecureRandom RANDOM = new SecureRandom();
    // Same shape the frontend accepts before it ever calls the API.
    private static final Pattern SHAPE = Pattern.compile("^[A-Za-z0-9_-]{20,128}$");

    private InviteTokens() {
    }

    public static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    public static boolean looksValid(String token) {
        return token != null && SHAPE.matcher(token).matches();
    }

    /** Lower-case hex SHA-256, 64 characters. */
    public static String hash(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is always available", e);
        }
    }
}
