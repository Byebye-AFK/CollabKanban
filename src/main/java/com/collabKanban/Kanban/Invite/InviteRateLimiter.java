package com.collabKanban.Kanban.Invite;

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
 * Simple in-memory sliding-window limits, per instance (a restart or a second instance resets them; that is
 * accepted for a small deployment). Previewing and accepting share one budget, so a leaked link cannot be
 * hammered: 20 per user and 60 per IP per 10 minutes. Creating links: 30 per user per hour.
 * A rejected call is not recorded, so the window frees up as the oldest calls age out.
 */
@Component
public class InviteRateLimiter {

    static final String TOO_MANY = "Too many attempts. Please wait a few minutes.";

    static final int ATTEMPTS_PER_USER = 20;
    static final int ATTEMPTS_PER_IP = 60;
    static final Duration ATTEMPT_WINDOW = Duration.ofMinutes(10);
    static final int CREATES_PER_USER = 30;
    static final Duration CREATE_WINDOW = Duration.ofHours(1);

    private final Clock clock;
    private final Map<String, Deque<Long>> hits = new HashMap<>();
    private long lastSweep;

    public InviteRateLimiter(Clock clock) {
        this.clock = clock;
        this.lastSweep = clock.millis();
    }

    /** Preview or accept: counts against the user and against the IP. 429 when either is over. */
    public synchronized void checkAttempt(Long userId, String ip) {
        long now = clock.millis();
        String userKey = "attempt-user:" + userId;
        String ipKey = "attempt-ip:" + ip;
        long cutoff = now - ATTEMPT_WINDOW.toMillis();
        if (count(userKey, cutoff) >= ATTEMPTS_PER_USER || count(ipKey, cutoff) >= ATTEMPTS_PER_IP) {
            throw tooMany();
        }
        record(userKey, now);
        record(ipKey, now);
        sweep(now);
    }

    /** Creating a link: counts against the user only. */
    public synchronized void checkCreate(Long userId) {
        long now = clock.millis();
        String key = "create-user:" + userId;
        if (count(key, now - CREATE_WINDOW.toMillis()) >= CREATES_PER_USER) {
            throw tooMany();
        }
        record(key, now);
        sweep(now);
    }

    private int count(String key, long cutoff) {
        Deque<Long> times = hits.get(key);
        if (times == null) {
            return 0;
        }
        while (!times.isEmpty() && times.peekFirst() <= cutoff) {
            times.pollFirst();
        }
        return times.size();
    }

    private void record(String key, long now) {
        hits.computeIfAbsent(key, k -> new ArrayDeque<>()).addLast(now);
    }

    /** Drops keys whose every hit is older than the longest window, at most once a minute. */
    private void sweep(long now) {
        if (now - lastSweep < 60_000) {
            return;
        }
        lastSweep = now;
        long cutoff = now - CREATE_WINDOW.toMillis();
        hits.values().removeIf(times -> times.isEmpty() || times.peekLast() <= cutoff);
    }

    private static ResponseStatusException tooMany() {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, TOO_MANY);
    }
}
