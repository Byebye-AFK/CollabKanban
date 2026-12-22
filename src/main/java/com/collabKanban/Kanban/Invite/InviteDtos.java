package com.collabKanban.Kanban.Invite;

import com.collabKanban.Kanban.Response.UserResponse;
import com.collabKanban.Kanban.Team.TeamRole;

import java.time.Instant;

/** Request and response shapes of the share-link and join-request endpoints (the JSON names are the contract). */
public final class InviteDtos {

    private InviteDtos() {
    }

    // ── Requests ─────────────────────────────────────────────
    public record CreateInviteReq(Long boardId, TeamRole role, Integer expiresInDays, Integer maxUses) {
    }

    public record TokenReq(String token) {
        /** The token is a secret: keep it out of any log line that prints the request. */
        @Override
        public String toString() {
            return "TokenReq[token=***]";
        }
    }

    public record ApproveReq(TeamRole role, Long version) {
    }

    public record RejectReq(Long version) {
    }

    // ── Responses ────────────────────────────────────────────
    /** The only response that ever carries the token. */
    public record CreatedInvite(Long inviteId, String token, TeamRole role, Instant expiresAt, int maxUses,
                                boolean joinsDirectly, Long teamId, String teamName, Long boardId,
                                String boardName) {
        /** The token appears only in the JSON response; never in a log line that prints this object. */
        @Override
        public String toString() {
            return "CreatedInvite[inviteId=" + inviteId + ", token=***, role=" + role + ", teamId=" + teamId
                    + ", boardId=" + boardId + "]";
        }
    }

    public record Preview(String outcome, Long boardId, String boardName, Long teamId, String teamName, TeamRole role,
                          boolean joinsDirectly, Instant expiresAt) {
    }

    public record Accepted(String outcome, Long boardId, String boardName, Long teamId, Long workspaceId,
                           Long requestId) {
    }

    public record PersonRef(Long userId, String userName, String avatarPath) {
    }

    public record InviteItem(Long inviteId, TeamRole role, PersonRef createdBy, Instant createdAt,
                             Instant expiresAt, int useCount, int maxUses, boolean joinsDirectly, Long boardId,
                             String boardName) {
    }

    public record RequestItem(Long requestId, UserResponse user, TeamRole requestedRole, PersonRef invitedBy,
                              Long boardId, String boardName, Instant createdAt, Instant expiresAt,
                              Long version) {
    }

    public record Revoked(Long inviteId, boolean revoked) {
    }

    public record Approved(Long requestId, Long userId, Long teamId, TeamRole role) {
    }

    public record Rejected(Long requestId, String status, Instant expiresAt) {
    }

    public record Status(String status) {
    }

    public record MyRequest(Long requestId, Long teamId, String teamName, Long boardId, String boardName,
                            String status, Instant createdAt) {
    }
}
