# Invite

## Overview
Share links and join requests. A team member (any team role) or a workspace manager makes a link from a
board page; the link is for the board's TEAM (the board is only where the person lands). Whether using a link
joins someone at once or asks a Team Leader is decided when the link is USED, from its creator's standing at that
moment, so a leaked or stale link never carries more power than its creator has today.

## Rules
- Grantable roles: a TEAM_LEADER, MEMBER or manager may give MEMBER or VIEWER; a VIEWER only VIEWER; never
  TEAM_LEADER (403 "You can't give a role above your own"). Stated once in `AccessPolicy.grantableRoles`.
- Accept: creator gone from the team (and not a manager) -> INVALID. Creator is TEAM_LEADER or manager, link live and
  `use_count < max_uses` -> JOINED (member row with `added_by` = creator, role = link role capped by what the creator can
  give now). Otherwise a join request (PENDING). The use is spent with a conditional UPDATE; 0 rows -> request.
- One request per person per team (unique). Second accept while pending -> PENDING with the same request id; after a
  rejection -> DECLINED for 7 days. More than 50 pending requests on a team -> LIMITED. Requests expire after 14 days.
- Defaults: expiry 7 days (1, 7 or 30 allowed), max uses 10 (1-100). A leader or manager link admits up to
  `max_uses` people directly, by design: that is the power the creator already has, and the cap bounds a leak.
- Spam caps: at most 10 PENDING requests per link and 50 per team (beyond: LIMITED); at most 50 live links per
  creator per team (403 "You have too many active links for this team. Revoke some first."). Revoking a link
  deletes its still-pending requests. Adding someone to the team by hand deletes their request for it, and
  pending counts and lists ignore people already on the team.
- Removing someone from a team deletes their links for that team; deleting an account removes its links and requests
  (database cascades). Demotion needs nothing: the check happens at accept.
- Expired rows are filtered whenever read; `InviteCleanupJob` (`cleanup.cron`, default Sunday 03:15 UTC) only frees space.

## Interface (all need sign-in; JSON names are the frontend contract, see `InviteDtos`)
- `POST /invites {boardId, role, expiresInDays?, maxUses?}` -> `{inviteId, token, role, expiresAt, maxUses, joinsDirectly, teamId, teamName, boardId, boardName}`. The only place the token ever appears.
- `POST /invites/preview {token}` -> `{outcome, boardId, boardName, teamId, teamName, role, joinsDirectly, expiresAt}`; outcome READY | ALREADY_MEMBER | PENDING | DECLINED | EXPIRED | INVALID (board/team fields null for EXPIRED and INVALID). Always 200. No use counted.
- `POST /invites/accept {token}` -> `{outcome, boardId, boardName, teamId, workspaceId, requestId}`; outcome JOINED | ALREADY_MEMBER | PENDING | DECLINED | EXPIRED | INVALID | LIMITED. Always 200.
- `GET /teams/{teamId}/invites` -> Team Leader / manager: every live link; other members: only their own; outsiders 404.
- `DELETE /invites/{id}` -> creator, Team Leader or manager; 404 otherwise. Returns `{inviteId, revoked}`.
- `GET /teams/{teamId}/join-requests` -> Team Leader / manager; pending, unexpired, with `version`.
- `POST /join-requests/{id}/approve {role?, version}` -> `{requestId, userId, teamId, role}`; `POST /join-requests/{id}/reject {version}` -> `{requestId, status, expiresAt}`. Stale version or already decided: 409 "Someone else already decided this request".
- `GET /join-requests/status?teamId=` -> `{status: JOINED | PENDING | DECLINED | NONE}`; `GET /join-requests/mine` -> `[{requestId, teamId, teamName, boardId, boardName, status: PENDING | REJECTED, createdAt}]`.
- Approve/reject: an id that does not exist and one in a team the caller cannot manage both give 404 "Request not found".
- Rate limits (`InviteRateLimiter`, in memory, per instance, sliding window): preview + accept 20 per user and 60 per IP per 10 minutes; creating links 30 per user per hour; 429 "Too many attempts. Please wait a few minutes."

## Client IP and the per-IP limit
The per-USER limit is the primary control; the per-IP limit is defence in depth. `server.forward-headers-strategy=framework`
makes Spring trust the LEFTMOST `X-Forwarded-For` entry, which a client controls, so the limiter does not use it.
`ClientIpFilter` (ordered before Spring's `ForwardedHeaderFilter`, which `InviteConfig` moves back one place; a test
checks the order) reads the raw header and stores the entry `invite.trusted-proxy-hops` (default 1) places from the
RIGHT as a request attribute; with no header, or fewer entries, it uses the socket address. Set the property to the
number of proxies in front of the app.

## Invariants
- The token is 32 random bytes, base64url, 43 chars. Only its hex SHA-256 is stored; the token is never logged and
  travels only in request bodies. Log lines carry ids only.
- Accept and every decision lock the team row first, then re-read the link or request, so concurrent accepts and
  concurrent decisions queue; the loser of two decisions gets a 409. A request that no longer exists is a 409 too.

## Verification
`InviteFlowIntegrationTest`, `InviteConcurrencyIntegrationTest` (real threads), `InviteRateLimiterTest`,
`InviteTokensTest`, `InviteControllerTest`, `ClientIpFilterTest`. Run `mvn test`.
