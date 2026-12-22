package com.collabKanban.Kanban.UserSpace;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.Map;

/**
 * Picture uploads cost CPU and memory, so each person gets 10 per 10 minutes, whether or not the file turns out
 * to be usable. In memory and per instance, like InviteRateLimiter. A rejected call is not recorded.
 */
@Component
public class AvatarRateLimiter {

    static final String TOO_MANY = "Too many picture uploads. Please wait a few minutes.";
    static final int UPLOADS_PER_USER = 10;
    static final Duration WINDOW = Duration.ofMinutes(10);

    private final Clock clock;
    private final Map<Long, Deque<Long>> hits = new HashMap<>();
    private long lastSweep;

    public AvatarRateLimiter(Clock clock) {
        this.clock = clock;
        this.lastSweep = clock.millis();
    }

    public synchronized void check(Long userId) {
        long now = clock.millis();
        long cutoff = now - WINDOW.toMillis();
        sweep(now, cutoff);
        Deque<Long> times = hits.computeIfAbsent(userId, k -> new ArrayDeque<>());
        while (!times.isEmpty() && times.peekFirst() <= cutoff) {
            times.pollFirst();
        }
        if (times.size() >= UPLOADS_PER_USER) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, TOO_MANY);
        }
        times.addLast(now);
    }

    /** Drops people with no upload inside the window, at most once a minute. */
    private void sweep(long now, long cutoff) {
        if (now - lastSweep < 60_000) {
            return;
        }
        lastSweep = now;
        hits.values().removeIf(times -> times.isEmpty() || times.peekLast() <= cutoff);
    }
}
