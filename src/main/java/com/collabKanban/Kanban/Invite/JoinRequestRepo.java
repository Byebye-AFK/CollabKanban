package com.collabKanban.Kanban.Invite;

import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.UserSpace.Users;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface JoinRequestRepo extends JpaRepository<JoinRequest, Long> {

    Optional<JoinRequest> findByInvitedAndTeam(Users invited, Team team);

    /** The team a request belongs to, as a plain id, so the team can be locked before the request is loaded. */
    @Query("SELECT r.team.teamId FROM JoinRequest r WHERE r.id = :id")
    Optional<Long> findTeamId(@Param("id") Long id);

    @Query("SELECT COUNT(r) FROM JoinRequest r WHERE r.team.teamId = :teamId AND r.status = com.collabKanban.Kanban.Invite.JoinRequestStatus.PENDING AND r.expiresAt > :now AND NOT EXISTS (SELECT 1 FROM TeamMembers tm WHERE tm.members = r.invited AND tm.teams = r.team)")
    long countPending(@Param("teamId") Long teamId, @Param("now") Instant now);

    /** Unexpired pending requests of a team, oldest first, with the person, the link's creator and the board. */
    @Query("""
            SELECT r FROM JoinRequest r JOIN FETCH r.invited LEFT JOIN FETCH r.board
            LEFT JOIN FETCH r.invite i LEFT JOIN FETCH i.createdBy
            WHERE r.team.teamId = :teamId AND r.status = com.collabKanban.Kanban.Invite.JoinRequestStatus.PENDING
              AND r.expiresAt > :now
              AND NOT EXISTS (SELECT 1 FROM TeamMembers tm WHERE tm.members = r.invited AND tm.teams = r.team)
            ORDER BY r.createdAt, r.id
            """)
    List<JoinRequest> findPendingOfTeam(@Param("teamId") Long teamId, @Param("now") Instant now);

    /** The caller's own pending and declined requests that have not expired. */
    @Query("""
            SELECT r FROM JoinRequest r JOIN FETCH r.team LEFT JOIN FETCH r.board
            WHERE r.invited = :user AND r.expiresAt > :now
            ORDER BY r.createdAt DESC, r.id DESC
            """)
    List<JoinRequest> findOf(@Param("user") Users user, @Param("now") Instant now);

    /**
     * One grouped query for the workspace listing: unexpired pending requests per team, for every team the user
     * can manage (manager of its workspace, or its Team Leader). Rows are {teamId, count}.
     */
    @Query("""
            SELECT r.team.teamId, COUNT(r) FROM JoinRequest r
            WHERE r.status = com.collabKanban.Kanban.Invite.JoinRequestStatus.PENDING AND r.expiresAt > :now
              AND NOT EXISTS (SELECT 1 FROM TeamMembers tm WHERE tm.members = r.invited AND tm.teams = r.team)
              AND (EXISTS (SELECT 1 FROM WorkspaceMembers m WHERE m.user = :user AND m.workspace = r.team.workspaces)
                   OR EXISTS (SELECT 1 FROM TeamMembers t WHERE t.members = :user AND t.teams = r.team
                              AND t.role = com.collabKanban.Kanban.Team.TeamRole.TEAM_LEADER))
            GROUP BY r.team.teamId
            """)
    List<Object[]> countPendingForManager(@Param("user") Users user, @Param("now") Instant now);

    /** Unexpired pending requests that came through one link (for the per-link cap). */
    @Query("SELECT COUNT(r) FROM JoinRequest r WHERE r.invite.id = :inviteId AND r.status = com.collabKanban.Kanban.Invite.JoinRequestStatus.PENDING AND r.expiresAt > :now")
    long countPendingOfInvite(@Param("inviteId") Long inviteId, @Param("now") Instant now);

    /** Revoking a link takes its still-waiting requests with it. */
    @Transactional
    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM JoinRequest r WHERE r.invite.id = :inviteId AND r.status = com.collabKanban.Kanban.Invite.JoinRequestStatus.PENDING")
    int deletePendingOfInvite(@Param("inviteId") Long inviteId);

    /** The person was added to the team by hand: whatever request they had (waiting or declined) is moot. */
    @Transactional
    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM JoinRequest r WHERE r.invited = :user AND r.team.teamId = :teamId")
    int deleteOf(@Param("user") Users user, @Param("teamId") Long teamId);

    @Transactional
    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM JoinRequest r WHERE r.expiresAt < :now")
    int deleteExpired(@Param("now") Instant now);
}
