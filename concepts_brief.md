# Team Share Links, Per-Team Roles, and Forced Logout on Release

* **Author:** Byebye-AFK
* **Date:** 2026-12-19

## Overview

CollabKanban gives people one role per workspace today (OWNER, ADMIN, MEMBER, VIEWER). A team is only a grouping: team-membership rows carry no role, and only a workspace OWNER or ADMIN can put someone on a team, and only if that person is already in the workspace. Any workspace member can read every board.

This concept changes four things:

1. **Roles move to teams.** Each team-membership row holds TEAM_LEADER, MEMBER or VIEWER. Only members of a board's team can see the board. Team Leaders and Members can edit and move cards; Viewers are read-only. Every team must always have at least one Team Leader. A Team Leader manages their team's membership and roles and may step down only while another Team Leader remains.
2. **The workspace keeps only managers.** Managers rename or delete the workspace, create teams, delete any team or board, and add or remove managers. The workspace creator is the first manager, and a workspace must always have one. Every board must belong to a team. Only a team's Team Leaders create boards in it. Only a manager may create a board without picking a team; the server then creates a new team for it with the creator as Team Leader. This stops anyone from becoming leader of an existing team by creating a board.
3. **Share links with approval.** A share icon on the board page lets any team member create a link `/invite/<random token>` and choose whether the joiner becomes Member or Viewer (never above the sharer's own role). The server stores only a hash of the token and finds the board, team and workspace from that row; the link holds no ids. A Team Leader's link adds the joiner at once. Anyone else's link creates a join request that a Team Leader must approve. A visitor who is not signed in signs in first, and ends on the board. Join requests live in their own table with optimistic locking, an expiry, and a weekly cleanup. There is no searching for users outside the team.
4. **Forced logout on each backend release.** Every login token carries the release id (Render's `RENDER_GIT_COMMIT`, with the build time as a fallback). The server rejects tokens from a different release, so each deploy signs everyone out. Plain restarts do not.

The users are workspace managers, Team Leaders, and the people they invite. The value is letting a team grow itself through a link, with the team's own leaders deciding who gets in, instead of routing every addition through a workspace owner.

## Analysis

### Reviewer status

All seven lenses were dispatched directly from the main session, each in a fresh context, and all completed. (An earlier attempt through the synthesizer could not start any lens; its draft was discarded and none of its text was given to the reviewers.)

| Lens | Status |
| --- | --- |
| egm-design (cost, scale, concurrency) | completed |
| egm-codebase-details (observability, operations) | completed |
| egm-zoom-out (contrarian, YAGNI) | completed |
| egm-comprehension (UX, ergonomics) | completed |
| egm-implementation-readiness (migration, rollout) | completed |
| egm-structural (long-term maintenance) | completed |
| egm-inventive-catalyst (contradictions) | completed |

The lenses agree on the main point: the riskiest part is not the invite feature. It is moving existing data and every permission check from workspace roles to team roles, with no migration tool and with permission checks spread across more files than `WorkspaceAccess`.

### Blockers

**1. Existing data cannot be moved with the current setup, and the obvious mapping takes access away from people. (all seven lenses)**

- The app runs with `spring.jpa.hibernate.ddl-auto=update` and has no Flyway or Liquibase. `update` only adds tables and nullable columns. It does not copy or rewrite data, does not make `board.team_id` NOT NULL, cannot add a NOT NULL `role` column to the non-empty `team_members` table, and does not change existing constraints.
- `WorkspaceMembers.role` is stored as text (`@Enumerated(STRING)`). Hibernate 6 adds a CHECK constraint listing the allowed values when it creates such a table, so inserting `MANAGER` may be refused by the database. Removing `MEMBER`/`VIEWER` from the Java enum while rows still hold them makes every load of those rows fail, which breaks the dashboard and every permission check with a 500.
- Rolling back is also unsafe: once a row says `MANAGER`, the previous release cannot read it.
- The concept does not say who leads the teams that exist today (no team records its creator, and some teams have no members), so the "every team has a leader" rule is broken on the first day.
- Today any workspace member reads every board, and OWNER/ADMIN/MEMBER edit team-less boards. Under the proposal, workspace Members and Viewers who are on no team lose everything, and team-less boards end up visible only to the workspace owner, including to the people who created them.
- What `ADMIN` becomes is undefined. If admins become managers, any admin can delete the workspace (today only OWNER can). If not, they are demoted.

What the lenses ask for:
- Add Flyway (baseline the current schema) and switch `ddl-auto` to `validate`, or at minimum one idempotent, transactional startup migration guarded by a marker row and a Postgres advisory lock. Render must not route traffic until it has finished (health-check path).
- Write an explicit old-to-new mapping table, with the acceptance rule "nobody gains or loses read or edit access to a board they have today". For example: OWNER becomes MANAGER; each existing team member keeps their workspace role on that team (MEMBER to MEMBER, VIEWER to VIEWER, OWNER/ADMIN to TEAM_LEADER); each existing team gets a deterministic leader; workspace Members and Viewers on no team, and the editors of team-less boards, are copied into the teams for those boards (or into one "General" team per workspace, which also avoids one team per board).
- Change the schema in two releases (expand, then contract): first add the new columns and tables and keep old values readable; later rewrite the old values, drop them, and add the NOT NULL and CHECK constraints.
- Run a dry-run report before shipping that lists who would lose access, and log a per-workspace summary when the migration runs.

**2. Forced logout has no working client side, loops during deploys, and gives no security benefit. (all seven lenses; two rate it a blocker)**

- No frontend code handles a 401. `boardApi.js`, `dashboardApi.js` and `teamsApi.js` each read the token themselves, and `App.jsx` treats a saved `kanban_user` as signed in. After a deploy, users would see scattered error messages, not a sign-in screen.
- The server rejects WebSocket logins with a STOMP error frame, not a 401. `socket.js` only logs it and retries every 5 seconds forever, each retry costing a database lookup.
- During a Render zero-downtime deploy, old and new instances both serve traffic. A token issued by one is rejected by the other, so a user can be logged out, sign in, and be logged out again.
- The frontend lives in the same repository, so a frontend-only or docs-only commit also redeploys the backend under a new `RENDER_GIT_COMMIT` and logs everyone out.
- The fallback does not exist yet: `pom.xml` does not run Spring Boot's `build-info` goal. The concept does not say what happens when neither value is present (local development, tests); comparing two empty values could switch the check off.
- Unsaved card edits are lost; the open board is lost because it is kept only in React state; every active user signs in again at once, and password logins use BCrypt(12) on a small server.
- Tokens hold only the user's email and expiry. Roles are read from the database on every request, so role changes, including this migration, already take effect immediately. Logging everyone out on release does not revoke anything that is not already revoked.

What the lenses ask for: move this out of this feature into its own concept, or drop it. If a one-time logout is wanted when per-team roles ship, rotate the existing `jwtsecret` value on Render once, with no code. Build one shared frontend fetch wrapper with a single "session ended" handler, and make `socket.js` stop and sign out on an authentication error, in any case (24-hour token expiry already needs this). If release-based logout is kept: compare the token's issue time against a cutoff (so both instances accept new tokens during a deploy) rather than an exact release id; add Render build filters so frontend commits do not redeploy the backend; fail startup if no release value can be found; return a machine-readable reason with the 401 (for example `release_changed`) and expose it through CORS; log the running release id at startup; and save card drafts locally so a logout does not lose them. Alternatives raised: a per-user `token_version` column for targeted logout ("sign out everywhere"), or a release header that makes the frontend reload itself without touching the login.

**3. The raw invite token in the URL path will be written to logs. (codebase-details; design and inventive-catalyst rate it minor)**

`POST /invites/{token}/accept` and the page `/invite/<token>` put the secret in a path. Render and Vercel request logs record paths, every error response from `GlobalExceptionHandler` echoes the path, and browser history keeps it. Anyone with log access could then use live links, which defeats storing only the hash. The project already avoids this for login tokens by using a `#fragment` (`OauthService`, `consumeOauthCallback`).

What the lenses ask for: use `/invite#<token>`, remove it from the address bar with `history.replaceState` as soon as it is read, send it to the server in the request body, set `Referrer-Policy: no-referrer`, and never write the raw token in a log line, error body or metric. Store a SHA-256 hash in a unique-indexed column (a slow password hash is not needed for a random token).

### Major issues

**4. Permission checks live in more places than `WorkspaceAccess`, and all of them must change together. (all seven lenses)**

- `StompAuthInterceptor.authorizeSubscribe` checks workspace membership directly. Team-only users would be refused live updates; or, if left as is, anyone in the workspace could subscribe to a private team board.
- `WorkspaceService.getMyWorkspaces` finds workspaces only through `workspace_members` rows (team-only users would see no workspaces) and returns every board, with all columns, cards and member emails, to anyone in the workspace. That is a leak once boards are team-private, and it is already the most expensive endpoint.
- `TeamMembersService.addMembers` requires a workspace row first, and `CardService.findAssignee` accepts any user id as a card's assignee.
- Removing someone from a team only affects new subscriptions; an open board keeps receiving their old team's live updates until they reconnect.
- The frontend decides which buttons to show from a single `workspace.role` in `canManageTeam`, `canDeleteBoard`, `canDeleteWorkspace`, `useBoardTeam`, `CreateBoardModal`, `BoardPage` and `TeamsPage`. A person can now lead one team and view another, so one role per workspace is no longer enough.

What the lenses ask for: one access-policy function that takes the user and the board, team or workspace explicitly (no security-context dependency), for example `canRead`, `canEdit`, `canManageTeam`, `canManageWorkspace`, used by both the HTTP checks and the WebSocket checks. One query defines "member of a workspace" (managers plus anyone on any of its teams), used by every listing. The dashboard returns only boards on the caller's teams, as summaries. When someone is removed or demoted, close their WebSocket subscriptions for that team, or document the delay. The server sends the caller's role per team and a manager flag (or ready-made `canEdit`/`canShare` flags), so frontend and backend cannot disagree. Write a full actor-by-action permission table.

**5. "At least one Team Leader / manager" can be broken by two people at once, and by deleting an account. (design, structural, zoom-out, inventive-catalyst)**

Two leaders who step down at the same moment each see the other still there, both commit, and the team has none. Managers have the same problem. `UserService.deleteUser` deletes the user, and the `CascadeType.ALL` relations on `Users` remove their team and workspace rows, with no check, so a sole leader or manager can orphan a team or workspace. The new `board_invite.createdBy` and join-request foreign keys will also either block account deletion or need a cascade nobody has designed.

What the lenses ask for: every change to a team's leaders or a workspace's managers first locks the parent row (`PESSIMISTIC_WRITE`, or a `@Version` on Team and Workspace that every change bumps) and re-counts inside the same transaction. These rules live in one service. Account deletion goes through the same rule: refuse it while the user is a sole leader or manager, or hand the role over. State the on-delete behaviour of every new foreign key.

**6. Managers can delete what they cannot see, cannot repair a team, and can remove each other. (comprehension, readiness, zoom-out, inventive-catalyst, design)**

Under "only team members see a board", a manager who is not on a team cannot see the boards they are allowed to delete. Managers cannot appoint a Team Leader, so if a team's only leader leaves, the only fix is deleting the team and all its boards. Any newly added manager can remove the workspace's creator and delete the workspace, a smaller version of the takeover the author rejected for Team Leaders.

What the lenses ask for: decide what managers can see on teams they are not on (at least names, member counts and last activity). Give managers an "appoint Team Leader" action (or make managers count as leaders on every team, which matches today's `MANAGERS` short-cut in `WorkspaceAccess.requireBoardEditor`). Protect the workspace from one manager acting alone: an owner rank that peers cannot remove, or a confirmation step for deleting the workspace. Team deletion must list the boards it will delete before confirming.

**7. Join requests are keyed by board, but people join a team. (all seven lenses)**

A person with links to two boards of the same team gets two pending requests. Approving one makes the other stale, and approving the second hits the `team_members (userId, teamId)` unique constraint. Deleting a board drops a pending request for a team the person still wants to join. The request does not record which link produced it, so revoking a leaked link does not cancel its requests, and leaders cannot see who vouched for a joiner. Deleting decided requests means a rejected person can request again immediately through the same link, forever. Expired rows still occupy the unique key until the weekly job runs, so a person whose request expired cannot ask again for up to a week (likely a 500).

What the lenses ask for: make the unique key `(invited_id, team_id)` and keep `board_id` only as where to land after joining. Add `invite_id`, removed with the link. When a new request arrives, delete any expired row for the same person and team in the same transaction. Approving someone who is already a member deletes the request and succeeds. Record rejections for a short time (or revoke the link for that person) so a rejected person cannot immediately ask again.

**8. A link's power is fixed when it is made, not when it is used. (inventive-catalyst, design, comprehension)**

The "joins immediately" rule and the role cap are based on the creator's role at creation time. A Team Leader who is later demoted or removed keeps working instant-join links. A leader link posted publicly lets any Google account join as Member until someone notices. There is no use limit, no stated default expiry, and no rate limiting anywhere in the app.

What the lenses ask for: at accept time, look up the creator's current role. If they are no longer a Team Leader, the link falls back to approval; if they have left the team, the link stops working. Add `use_count` and a limit; once a leader link passes its limit or an age threshold, it switches to creating requests instead of admitting people, so a leaked link shows up as a queue. State default expiries for links and requests. Revoke a user's links when they are demoted or removed. Rate-limit accepts per user and per IP, and cap pending requests per team.

**9. Nobody is told anything: leaders do not learn about requests, and joiners do not learn about approval. (all seven lenses)**

The joiner cannot subscribe to the board's live updates because they are not a member yet, so "taken to the board after approval" has no delivery path. Leaders have no inbox or badge. A joiner who closes the tab has no way to see their pending request again, and because decided requests are deleted, "rejected" and "expired" look the same as "never asked".

What the lenses ask for: a pending-requests list for Team Leaders (name, email, requested role, who shared the link, when) with a count badge loaded with the dashboard; a "My requests" status for joiners that survives a reload, backed by `GET /join-requests/mine` returning member, pending or none; and a per-user WebSocket destination (`/user/queue/notifications`) for "request created" and "request decided" events, with polling every 30 seconds or more as a fallback.

**10. Error messages and outcomes will be wrong or indistinguishable. (codebase-details, comprehension, structural, design, readiness)**

`GlobalExceptionHandler` answers every optimistic-lock failure with "Someone else changed this card first", so a Team Leader who loses an approval race reads a message about a card. A duplicate accept (double click, two tabs after Google sign-in) hits a unique constraint and gets "That already exists", contradicting "already a member counts as success". Accepting a link can end many ways (joined, already a member, pending, expired, revoked, unknown, board deleted); if they collapse into generic 403/404/409 codes, neither the user nor whoever is on call can tell them apart.

What the lenses ask for: return an outcome code in the body (`JOINED`, `ALREADY_MEMBER`, `PENDING`, `EXPIRED`, `REVOKED`, `INVALID`, `BOARD_GONE`) with its own message ("Already approved by <name>", "Your request is already waiting", "This link has expired, ask <sharer> for a new one"; one shared message for revoked and unknown links, to avoid leaking information). Catch the conflicts in the services and throw specific errors; make the global message generic. Give permission refusals a reason code (`NOT_TEAM_MEMBER`, `VIEWER_READ_ONLY`, `NOT_TEAM_LEADER`, `LAST_TEAM_LEADER`, `LAST_MANAGER`), and grey out controls with the reason instead of failing after a click ("You're the only Team Leader of <team>. Make someone else a Team Leader first.").

**11. Deleting things gets two more tables to clean up by hand, and team deletion is new. (structural, readiness, design, zoom-out)**

`WorkspaceService.deleteWorkspace` and `BoardService.deleteBoard` remove child rows in a hand-written order. New `board_invite` and join-request rows will make them fail with foreign-key errors unless every delete path (board, team, workspace, user account) is updated. There is no team-delete path today, and `Team.boards` does not cascade.

What the lenses ask for: declare `ON DELETE CASCADE` foreign keys in the migration (or `@OnDelete`), or send every deletion through one ordered deletion service; list each parent-to-child rule in the design; and add tests that delete a board, team, workspace and user that have live links and requests. Consider soft-deleting teams, since team deletion takes boards with it.

**12. The invite landing page and the saved token need a defined lifecycle. (comprehension, structural, inventive-catalyst, design, codebase-details)**

Accepting the invite as soon as the page opens means a signed-in user joins (or files a request) on a click, without seeing which account they are using. A token saved before an abandoned sign-in is accepted at the next sign-in, possibly days later or by a different person on a shared computer. Only Google sign-in is described; email/password login and sign-up must resume the invite too. Clearing the session on a forced logout must not wipe an invite that is half-way through.

What the lenses ask for: an invitation screen with an explicit button ("You're invited to <board> (<team>) as <role>. Signed in as <email>. [Join] [Use a different account]"), backed by a `GET` preview. Store the token with a timestamp and a short client-side lifetime, use it once whatever the outcome, and clear it on sign-out. Resume after all three sign-in paths. Check the token's length and characters before prompting sign-in. The accept response returns the board id, board name and a workspace summary so the app can open the board.

**13. The app has no web addresses for pages, and one more special case makes it worse. (structural, comprehension, zoom-out)**

`App.jsx` keeps the open board only in state and reads one path by hand (`/oauth2/callback`). `/invite/...` would be a second hand-written path, and "go to the board" is lost on reload. `frontend/vercel.json` already sends every path to the app, so only the client side is missing.

What the lenses ask for: one small module that reads every incoming address (`/oauth2/callback`, `/invite`, and board addresses such as `/board/42`), or a minimal router. Board addresses then come with it.

**14. The frontend and backend ship separately, and neither order is safe as described. (implementation-readiness)**

If the backend ships first, users are logged out onto a dashboard whose calls all fail, and the current frontend shows controls based on role values whose meaning has changed.

What the lenses ask for: ship the frontend first, with the shared 401 handler and support for both the old and the new role values. Then ship the backend. Add new response fields (`isManager`, a role per team) next to the existing `role` for one release instead of changing its meaning.

**15. The share dialog and the wording must explain what will happen. (comprehension)**

Whether the joiner needs approval depends on the sharer's role, which the sharer may not think about. The link can be copied only once (only its hash is kept). "Member" is both a team role and a general word; "Owner" and "Admin" disappear while existing text still uses them; and a link made on one board actually grants access to every board of that team.

What the lenses ask for: the dialog says "People who use this link will need a Team Leader's approval" or "...will join <team> immediately", offers only roles the sharer can give (others disabled with the reason), shows the expiry, and warns "copy now, this link will not be shown again". Label the action "Invite to team <name>". Give Team Leaders and link creators a list of links with revoke buttons. Use labels that say what a role can do ("Can manage / Can edit / Can view") and keep the enum names internal. Separate "Add from workspace" and "Share link" in the board header. Remove the fake dashboard "Invite" link (`/invite/<name>-wk21`) in the same release, because it will otherwise hit the real route and fail.

**16. There is no record of who let whom in, and the rollout cannot be watched. (codebase-details)**

The backend has no metrics, no request id, and only two warning-level log lines. Every rejection and conflict is logged at DEBUG. Deleting decided requests and revoked links leaves no answer to "who let this person into my team?" or "why can't I get into board X?", and `TeamMembers` has no `added_by` or `added_at`.

What the lenses ask for: an INFO-level audit event for every link, request, membership, role, manager, team and board change, with who did it, to whom, and through which path; either a small append-only audit table, or an explicit statement that Render's log retention is the only record. Add `added_by` and `added_at` to team membership now, while that row is changing anyway. Count login rejections, accept outcomes and permission refusals by reason. Add a request id to every log line.

### Minor points

- **`@Version` on rows that are only ever deleted does nothing useful.** The version never changes; the delete is what decides. A plain `DELETE ... WHERE id = ?` where the caller that removes exactly one row wins (and inserts the member in the same transaction) gives the same single-winner guarantee with no version column. (zoom-out, inventive-catalyst)
- **The weekly cleanup job is new infrastructure.** There is no `@EnableScheduling` in the app. A sleeping Render free instance may skip the run, and several instances would each run it (harmless for a plain delete). Expiry checked on read is the real safeguard. The job should also delete expired and revoked links, log how many rows it removed, and use a cron schedule. (all lenses)
- **`Team.count` is recalculated by hand after each change**, and this feature adds several more places that change membership. Compute it in a query, or update it in one place. (structural, design)
- **One team per board will clutter the Teams page.** Define the auto-team naming rule and record "move board to another team" and "merge teams" as follow-ups. (structural, design, comprehension)
- **Two enums with the same value names** (team `MEMBER`/`VIEWER` and the old workspace values) are easy to mix up during the migration. Use separate types such as `TeamRole` and `WorkspaceRole`. (structural)

### Counter-argument: a much smaller first version

The contrarian lens argues this concept bundles three independent changes: a rewrite of the permission model, invite links with approval, and logout on release. Only a small part of the first is needed for the second, and the third is unrelated. Its minimal version:

- Keep workspace roles and `WorkspaceMembers` as they are.
- Only Team Leaders (or, before per-team roles exist, workspace owners and admins) can create links, and accepting a link joins immediately. A member who wants to invite someone asks a leader. This removes the request table, the locking, the cleanup job, the leader inbox and the joiner notification.
- On accept, add a workspace row with the link's role if missing, then the team row.
- Make team boards team-private for non-managers with a one-method change to `requireBoardReader`.
- Introduce per-team leaders later, as a separate change, if delegating to them turns out to be needed.

The author has stated that a Member's link must go through approval and that roles move to teams, so this is recorded as a counter-argument, not adopted. It is the strongest objection to the scope: the per-team role change carries most of the risk and is not required for share links to work.

### Contradictions in the design and how to resolve them

| Contradiction | Resolution suggested |
| --- | --- |
| Stricter data rules versus keeping existing data and access working | Do the preliminary work first: a migration that copies today's access into teams, then tighten constraints in a second release (expand, then contract). |
| Fresh sessions versus not interrupting users | Tie logout to a security reason (per-user token version, or a global value an operator bumps on purpose) instead of to every commit. If the goal is "users get the new UI", reload the page on a new release header and leave the login alone. |
| Instant joining through a leader's link versus the team keeping control | Check the creator's role when the link is used; a link that passes its use limit or age turns into a request queue instead of admitting people. |
| Simple table of pending requests versus correct de-duplication and no spam | Key requests by person and team, keep the board only as a landing hint, link each request to its invite, remember rejections briefly. |
| Live updates versus immediate removal | One access-policy function for HTTP and WebSockets, plus closing a removed member's subscriptions. |
| Self-service leadership changes versus "always one leader" | Serialize changes on the team row, and give managers a recovery action. |

### Ideal Final Result

One function, reading live membership, decides access for both page requests and live updates. A share link is a revocable permission that is never stronger than its creator is at that moment, and when it is abused it turns into a request queue instead of silently admitting people. There is one pending request per person per team, it reaches the right leaders, and the joiner sees the outcome without refreshing. Existing users keep exactly the access they have today when the new model ships. Deploys are invisible to users except for a page refresh, and logouts happen only for a security reason.

## Goals vs. Non-Goals

* **In-Scope Goals:**
  * Per-team roles: Team Leader, Member, Viewer. Members and Team Leaders move and edit cards; Viewers read.
  * A per-workspace manager role that controls the workspace and is the only role that creates teams.
  * At least one Team Leader per team and one manager per workspace, enforced against simultaneous changes and account deletion.
  * Every board belongs to a team; board creation never makes someone leader of an existing team.
  * Share links from the board page with a chosen role (never above the sharer's), stored as a hash, expiring and revocable.
  * Join requests for links made by non-leaders, approved or rejected by a Team Leader, with a leader inbox and a joiner status view.
  * Sign-in (Google, email/password, sign-up) in the middle of accepting a link, ending on the board.
  * A migration that keeps every current user's access.
  * One shared frontend handler for ended sessions, and an authentication error on the live connection that signs out instead of retrying.
* **Out-of-Scope Non-Goals:**
  * Searching for users outside the team or workspace.
  * Email or push notifications outside the app.
  * Moving boards between teams and merging teams (follow-ups).
  * Board-level membership separate from team membership.
  * Single-use links bound to a specific email address.

## Alternatives Weighed

* **TEAM_LEADER as a workspace-wide role.** Rejected by author: a leader leads one team, not every team in the workspace.
* **A PENDING/ACTIVE status column on team membership instead of a request table.** Rejected by author: every access check would have to filter out pending rows, and one forgotten filter would let an unapproved person read or move cards.
* **Putting the team or board id in the share link.** Rejected by author: anyone could change the id to join a different team.
* **A self-contained signed link with no database row.** Rejected by author: it cannot be revoked and its uses cannot be counted.
* **Requiring approval for every link.** Rejected by author: a Team Leader's link should add people immediately.
* **Letting any Team Leader control the workspace.** Rejected by author: combined with board creation creating a new team, anyone could become a Team Leader and delete the whole workspace.
* **Making the creator of a board in an existing team that team's leader.** Rejected by author: it is a route to promote yourself.
* **Logging users out with a random signing key on every server start.** Rejected by author: `jwtsecret` is set in production, and this would also log everyone out on plain restarts.
* **Searching all users.** Rejected by author: it would let anyone list every account; out of scope for now.

## Key Decisions & Staging for Next Steps

### Decisions already made by the author

1. Roles are per team (TEAM_LEADER, MEMBER, VIEWER). Members and Team Leaders move cards; Viewers are read-only.
2. Workspaces keep only managers, who control the workspace; only managers create teams.
3. Every team has at least one Team Leader; a Team Leader may step down only while another remains.
4. Every board belongs to a team. Only that team's Team Leaders create boards in it; only managers create a board with a new team, of which they become leader.
5. Any team member can create a share link and choose Member or Viewer; a Team Leader's link adds immediately, anyone else's creates a join request.
6. Join requests are stored in their own table, protected against two leaders deciding at once, deleted once decided, and expired requests are cleared weekly. Deleting a team deletes its boards and their requests.
7. No search for users outside the team.
8. The backend runs on Render.

### Decisions taken after the review (approved 2026-12-20)

1. **Migration:** Flyway with `baseline-on-migrate`; `ddl-auto` becomes `validate` (overridable with the `ddlauto` env var). One forward-only release, with a Render Postgres backup taken just before deploy as the rollback. OWNER and ADMIN become MANAGER; the workspace creator is recorded as owner, cannot be removed by other managers, and is the only one who can delete the workspace. Existing team members keep their workspace role on the team (OWNER/ADMIN become TEAM_LEADER); a team without a leader gets the first manager as leader. Team-less boards move into one "General" team per workspace containing all current workspace members. The one intended loss: non-managers no longer read other teams' boards.
2. **Forced logout:** no code. The author changes `jwtsecret` on Render by hand whenever everyone must sign in again. The frontend's shared 401 handler and the socket's sign-out on authentication errors make that land on the sign-in screen.
3. **Requests and links:** join requests are unique per person and team (board kept only as the landing place) and record the invite that produced them. A link's power is re-checked against its creator's current role at accept time. Links have a use count and limit, default expiry 7 days (maximum 30); requests expire after 14 days.
4. **Managers:** read and edit every board in their workspace and can appoint Team Leaders on any team.
5. **Rejections:** a rejected request is kept for 7 days so the person sees "declined" and cannot immediately ask again; approved requests are deleted.
6. **Notifications:** polling (joiner waiting screen every 30 s; leader badge loaded with the dashboard). Per-user push later.
7. **Audit:** structured INFO log lines plus `added_by` / `added_at` on team membership; no audit table.
8. **Page addresses:** `/board/<id>` alongside `/invite#<token>` and `/oauth2/callback`, read by one module.
9. **Scope:** the author's design, not the smaller contrarian version.

### Decisions the author still needed to make (raised by the review; now resolved above)

1. **Migration tool and mapping.** Adopt Flyway (or a guarded startup migration), and approve a written old-to-new role mapping that keeps everyone's current access. What ADMIN becomes; who leads each existing team; where workspace Members and Viewers on no team go; one team per old team-less board, or one "General" team per workspace.
2. **Forced logout.** Keep it, move it to its own concept, or replace it with a one-time `jwtsecret` rotation plus per-user token versions. If kept: issue-time cutoff instead of exact match, and Render build filters for frontend commits.
3. **Request key and link power.** Key requests by team instead of board; check the creator's current role when the link is used; add a use count and limit; set default expiries for links and requests.
4. **Manager powers.** What managers can see on teams they are not on; whether they can appoint Team Leaders; how to stop one manager deleting the workspace alone.
5. **Rejections.** Whether a rejected person is told, and when they may ask again.
6. **Notifications.** Per-user WebSocket messages or polling for the leader inbox and the joiner's status.
7. **Audit trail.** An audit table, or logs only.
8. **Board addresses.** Add page addresses such as `/board/42` alongside `/invite`.
9. **Scope.** Whether to ship share links on the existing workspace roles first (the contrarian proposal) and per-team roles afterwards.

### Suggested order of work

1. **Groundwork, no behaviour change.** Flyway baseline; one access-policy function used by HTTP and WebSockets; frontend: shared fetch wrapper with the session-ended handler, WebSocket sign-out on authentication errors, one address-reading module, remove the fake invite link. Ship the frontend first.
2. **Per-team roles (expand).** New role column and manager rows added alongside the old values; migration that copies today's access; leader and manager rules with row locking, including account deletion; dashboard and listings filtered by team; frontend reads per-team roles and manager flags.
3. **Share links and join requests.** `board_invite` and join-request tables with team-based keys and cascading deletes; invitation screen and sign-in resume; outcome codes; leader inbox and joiner status; audit events.
4. **Contract.** Remove the old workspace role values; add NOT NULL and CHECK constraints; delete the migration code.
5. **Forced logout, if kept, as its own change.**

Next step: once the open decisions above are settled, start `/egm:egm-draft` to turn this brief into a full design document; it reads `concepts_brief.md` automatically.
