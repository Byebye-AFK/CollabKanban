package com.collabKanban.Kanban.Invite;

import com.collabKanban.Kanban.UserSpace.Users;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface BoardInviteRepo extends JpaRepository<BoardInvite, Long> {

    Optional<BoardInvite> findByTokenHash(String tokenHash);

    /** The team a link belongs to, as a plain id, so no stale link entity is loaded before the team is locked. */
    @Query("SELECT i.team.teamId FROM BoardInvite i WHERE i.tokenHash = :hash")
    Optional<Long> findTeamIdByTokenHash(@Param("hash") String hash);

    /**
     * Spends one use if any is left. 0 rows means someone else spent the last one first. This is the arbiter
     * of a link's use limit; the check that came before it is only a shortcut.
     */
    @Transactional
    @Modifying(flushAutomatically = true)
    @Query("UPDATE BoardInvite i SET i.useCount = i.useCount + 1 WHERE i.id = :id AND i.useCount < i.maxUses")
    int consumeUse(@Param("id") Long id);

    /** Live (not revoked, not expired) links of a team, newest first, with creator and board loaded. */
    @Query("""
            SELECT i FROM BoardInvite i JOIN FETCH i.createdBy JOIN FETCH i.board
            WHERE i.team.teamId = :teamId AND i.revoked = false AND i.expiresAt > :now
            ORDER BY i.createdAt DESC, i.id DESC
            """)
    List<BoardInvite> findLive(@Param("teamId") Long teamId, @Param("now") Instant now);

    @Query("""
            SELECT i FROM BoardInvite i JOIN FETCH i.createdBy JOIN FETCH i.board
            WHERE i.team.teamId = :teamId AND i.createdBy = :creator AND i.revoked = false AND i.expiresAt > :now
            ORDER BY i.createdAt DESC, i.id DESC
            """)
    List<BoardInvite> findLiveBy(@Param("teamId") Long teamId, @Param("creator") Users creator,
                                 @Param("now") Instant now);

    /** Sets only the flag, so a concurrent accept's use_count is never overwritten with a stale value. */
    @Transactional
    @Modifying(flushAutomatically = true)
    @Query("UPDATE BoardInvite i SET i.revoked = true WHERE i.id = :id")
    int markRevoked(@Param("id") Long id);

    /** Live links one person has made for a team (for the per-creator cap). */
    @Query("SELECT COUNT(i) FROM BoardInvite i WHERE i.team.teamId = :teamId AND i.createdBy = :creator AND i.revoked = false AND i.expiresAt > :now")
    long countLiveBy(@Param("teamId") Long teamId, @Param("creator") Users creator, @Param("now") Instant now);

    /** A person leaves or is removed from a team: their links for that team die with their membership. */
    @Transactional
    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM BoardInvite i WHERE i.team.teamId = :teamId AND i.createdBy = :creator")
    int deleteByTeamAndCreator(@Param("teamId") Long teamId, @Param("creator") Users creator);

    /**
     * Weekly cleanup: links that expired before {@code expiredBefore}, and revoked links created before
     * {@code revokedCreatedBefore} (the table keeps no revoke time; a revoked link is dead either way).
     */
    @Transactional
    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM BoardInvite i WHERE i.expiresAt < :expiredBefore OR (i.revoked = true AND i.createdAt < :revokedCreatedBefore)")
    int deleteStale(@Param("expiredBefore") Instant expiredBefore,
                    @Param("revokedCreatedBefore") Instant revokedCreatedBefore);
}
