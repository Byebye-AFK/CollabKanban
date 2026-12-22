package com.collabKanban.Kanban.UserSpace;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AvatarRateLimiterTest {

    @Test
    void limitsEachPersonAndFreesUpAsTheWindowPasses() {
        Clock clock = mock(Clock.class);
        long start = Instant.parse("2026-01-01T00:00:00Z").toEpochMilli();
        when(clock.millis()).thenReturn(start);
        AvatarRateLimiter limiter = new AvatarRateLimiter(clock);

        for (int i = 0; i < AvatarRateLimiter.UPLOADS_PER_USER; i++) {
            limiter.check(1L);
        }
        assertThatThrownBy(() -> limiter.check(1L)).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("429");
        limiter.check(2L);

        when(clock.millis()).thenReturn(start + AvatarRateLimiter.WINDOW.toMillis());
        limiter.check(1L);
    }
}
