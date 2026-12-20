package com.collabKanban.Kanban.Invite;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

/**
 * Weekly tidy-up. Expired rows are already ignored everywhere they are read, so this only frees space (a free
 * host may be asleep when the cron fires; nothing depends on it running).
 * Deletes: join requests past their expiry (pending after 14 days, declined after 7), links that expired more
 * than 7 days ago, and revoked links created more than 7 days ago.
 */
@Component
public class InviteCleanupJob {

    private static final Logger log = LoggerFactory.getLogger(InviteCleanupJob.class);
    static final Duration GRACE = Duration.ofDays(7);

    private final BoardInviteRepo inviteRepo;
    private final JoinRequestRepo requestRepo;
    private final Clock clock;

    public InviteCleanupJob(BoardInviteRepo inviteRepo, JoinRequestRepo requestRepo, Clock clock) {
        this.inviteRepo = inviteRepo;
        this.requestRepo = requestRepo;
        this.clock = clock;
    }

    @Scheduled(cron = "${cleanup.cron:0 15 3 * * SUN}", zone = "UTC")
    public void scheduled() {
        run();
    }

    /** @return {requestsDeleted, linksDeleted} */
    @Transactional
    public int[] run() {
        Instant now = clock.instant();
        int requests = requestRepo.deleteExpired(now);
        int links = inviteRepo.deleteStale(now.minus(GRACE), now.minus(GRACE));
        log.info("invite_cleanup requests_deleted={} links_deleted={}", requests, links);
        return new int[]{requests, links};
    }
}
