package com.collabKanban.Kanban.Invite;

import org.junit.jupiter.api.Test;

import java.util.HashSet;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class InviteTokensTest {

    @Test
    void tokensAre43CharBase64UrlAndUnique() {
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < 1000; i++) {
            String t = InviteTokens.newToken();
            assertTrue(t.matches("^[A-Za-z0-9_-]{43}$"), t);
            assertTrue(InviteTokens.looksValid(t));
            assertTrue(seen.add(t));
        }
    }

    @Test
    void hashIs64HexCharsAndStable() {
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", InviteTokens.hash("abc"));
        assertEquals(64, InviteTokens.hash(InviteTokens.newToken()).length());
    }

    @Test
    void malformedTokensAreRejected() {
        assertFalse(InviteTokens.looksValid(null));
        assertFalse(InviteTokens.looksValid(""));
        assertFalse(InviteTokens.looksValid("short"));
        assertFalse(InviteTokens.looksValid("x".repeat(129)));
        assertFalse(InviteTokens.looksValid("a".repeat(30) + "!"));
        assertFalse(InviteTokens.looksValid("a".repeat(30) + " ../"));
        assertTrue(InviteTokens.looksValid("a".repeat(20)));
    }

    @Test
    void secretsAreRedactedInToString() {
        String token = InviteTokens.newToken();
        assertFalse(new InviteDtos.TokenReq(token).toString().contains(token));
        InviteDtos.CreatedInvite created = new InviteDtos.CreatedInvite(1L, token,
                com.collabKanban.Kanban.Team.TeamRole.MEMBER, java.time.Instant.now(), 10, true, 2L, "T", 3L, "B");
        assertFalse(created.toString().contains(token));
        assertTrue(created.toString().contains("inviteId=1"));
    }
}
