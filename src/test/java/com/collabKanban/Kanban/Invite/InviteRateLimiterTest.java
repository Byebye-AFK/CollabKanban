package com.collabKanban.Kanban.Invite;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.junit.jupiter.api.Assertions.*;

class InviteRateLimiterTest {

    static class MutableClock extends Clock {
        Instant now = Instant.parse("2026-01-01T00:00:00Z");
        public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
        public Clock withZone(java.time.ZoneId zone) { return this; }
        public Instant instant() { return now; }
        void advance(Duration d) { now = now.plus(d); }
    }

    MutableClock clock = new MutableClock();
    InviteRateLimiter limiter = new InviteRateLimiter(clock);

    private static void assertTooMany(Runnable r) {
        ResponseStatusException e = assertThrows(ResponseStatusException.class, r::run);
        assertEquals(HttpStatus.TOO_MANY_REQUESTS.value(), e.getStatusCode().value());
        assertEquals("Too many attempts. Please wait a few minutes.", e.getReason());
    }

    @Test
    void twentyAttemptsPerUserThenTooMany() {
        for (int i = 0; i < 20; i++) {
            limiter.checkAttempt(1L, "10.0.0." + i);
        }
        assertTooMany(() -> limiter.checkAttempt(1L, "10.9.9.9"));
        limiter.checkAttempt(2L, "10.9.9.9"); // another user is unaffected
    }

    @Test
    void sixtyAttemptsPerIpAcrossUsers() {
        for (int i = 0; i < 60; i++) {
            limiter.checkAttempt((long) i, "1.2.3.4");
        }
        assertTooMany(() -> limiter.checkAttempt(999L, "1.2.3.4"));
        limiter.checkAttempt(999L, "5.6.7.8");
    }

    @Test
    void theWindowSlides() {
        for (int i = 0; i < 10; i++) {
            limiter.checkAttempt(1L, "ip");
        }
        clock.advance(Duration.ofMinutes(6));
        for (int i = 0; i < 10; i++) {
            limiter.checkAttempt(1L, "ip");
        }
        assertTooMany(() -> limiter.checkAttempt(1L, "ip"));
        clock.advance(Duration.ofMinutes(5)); // the first ten are now older than 10 minutes
        for (int i = 0; i < 10; i++) {
            limiter.checkAttempt(1L, "ip");
        }
        assertTooMany(() -> limiter.checkAttempt(1L, "ip"));
    }

    @Test
    void aRefusedAttemptIsNotCounted() {
        for (int i = 0; i < 20; i++) {
            limiter.checkAttempt(1L, "ip");
        }
        for (int i = 0; i < 5; i++) {
            assertTooMany(() -> limiter.checkAttempt(1L, "ip"));
        }
        clock.advance(Duration.ofMinutes(10).plusSeconds(1));
        limiter.checkAttempt(1L, "ip");
    }

    @Test
    void thirtyCreatesPerUserPerHour() {
        for (int i = 0; i < 30; i++) {
            limiter.checkCreate(1L);
        }
        assertTooMany(() -> limiter.checkCreate(1L));
        limiter.checkCreate(2L);
        clock.advance(Duration.ofMinutes(61));
        limiter.checkCreate(1L);
    }

    @Test
    void createsAndAttemptsHaveSeparateBudgets() {
        for (int i = 0; i < 20; i++) {
            limiter.checkAttempt(1L, "ip");
        }
        limiter.checkCreate(1L);
    }
}
