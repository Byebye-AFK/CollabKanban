package com.collabKanban.Kanban.Invite;

import com.collabKanban.Kanban.Access.AccessChangedEvent;
import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Boards.BoardRepo;
import com.collabKanban.Kanban.Invite.InviteDtos.*;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.Team.TeamMembers;
import com.collabKanban.Kanban.Team.TeamRepo;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.Workspace;
import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
import com.collabKanban.Kanban.WorkSpace.WorkspaceMemberRepo;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Share links. Whether a link joins people at once or asks a Team Leader is decided when someone USES it, from
 * the creator's standing at that moment (see {@link #evaluate}); nothing is frozen at creation. The token is
 * never stored or logged: only its hash is kept, and log lines carry ids only.
 */
@Service
public class InviteService {

    private static final Logger log = LoggerFactory.getLogger(InviteService.class);

    static final int DEFAULT_EXPIRY_DAYS = 7;
    static final Set<Integer> EXPIRY_CHOICES = Set.of(1, 7, 30);
    static final int DEFAULT_MAX_USES = 10;
    static final int MAX_USES_LIMIT = 100;
    static final int MAX_PENDING_PER_TEAM = 50;
    static final int MAX_PENDING_PER_LINK = 10;
    static final int MAX_LIVE_LINKS_PER_CREATOR = 50;
    static final Duration REQUEST_LIFETIME = Duration.ofDays(14);

    static final String ABOVE_YOUR_OWN = "You can't give a role above your own";

    private final BoardRepo boardRepo;
    private final TeamRepo teamRepo;
    private final TeamMemberRepo teamMemberRepo;
    private final WorkspaceMemberRepo workspaceMemberRepo;
    private final BoardInviteRepo inviteRepo;
    private final JoinRequestRepo requestRepo;
    private final AccessPolicy policy;
    private final WorkspaceAccess access;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    public InviteService(BoardRepo boardRepo, TeamRepo teamRepo, TeamMemberRepo teamMemberRepo,
                         WorkspaceMemberRepo workspaceMemberRepo, BoardInviteRepo inviteRepo,
                         JoinRequestRepo requestRepo, AccessPolicy policy, WorkspaceAccess access,
                         ApplicationEventPublisher events, Clock clock) {
        this.boardRepo = boardRepo;
        this.teamRepo = teamRepo;
        this.teamMemberRepo = teamMemberRepo;
        this.workspaceMemberRepo = workspaceMemberRepo;
        this.inviteRepo = inviteRepo;
        this.requestRepo = requestRepo;
        this.policy = policy;
        this.access = access;
        this.events = events;
        this.clock = clock;
    }

    // ── Create ───────────────────────────────────────────────
    @Transactional
    public CreatedInvite create(CreateInviteReq req) {
        if (req == null || req.boardId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Pick a board for the link");
        }
        Users caller = access.currentUser();
        Board board = boardRepo.findById(req.boardId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Board not found"));
        // Reading a board means being on its team or managing its workspace; anyone else gets the same 404.
        access.requireBoardReader(board);
        if (req.role() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Pick a role for the link");
        }
        int days = req.expiresInDays() == null ? DEFAULT_EXPIRY_DAYS : req.expiresInDays();
        if (!EXPIRY_CHOICES.contains(days)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A link can last 1, 7 or 30 days");
        }
        int maxUses = req.maxUses() == null ? DEFAULT_MAX_USES : req.maxUses();
        if (maxUses < 1 || maxUses > MAX_USES_LIMIT) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "A link can be used between 1 and " + MAX_USES_LIMIT + " times");
        }

        Team team = board.getTeam();
        boolean manager = policy.isManager(caller, board.getWorkspace());
        TeamRole myRole = policy.teamRole(caller, team);
        if (!AccessPolicy.grantableRoles(manager, myRole).contains(req.role())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, ABOVE_YOUR_OWN);
        }

        Instant now = clock.instant();
        if (inviteRepo.countLiveBy(team.getTeamId(), caller, now) >= MAX_LIVE_LINKS_PER_CREATOR) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "You have too many active links for this team. Revoke some first.");
        }
        String token = InviteTokens.newToken();
        BoardInvite invite = new BoardInvite();
        invite.setTokenHash(InviteTokens.hash(token));
        invite.setTeam(team);
        invite.setBoard(board);
        invite.setCreatedBy(caller);
        invite.setRole(req.role());
        invite.setCreatedAt(now);
        invite.setExpiresAt(now.plus(Duration.ofDays(days)));
        invite.setMaxUses(maxUses);
        BoardInvite saved = inviteRepo.save(invite);

        boolean direct = AccessPolicy.canInviteDirectly(manager, myRole);
        log.info("invite_created invite={} team={} board={} by={} role={} direct={}",
                saved.getId(), team.getTeamId(), board.getBoardId(), caller.getUserId(), req.role(), direct);
        return new CreatedInvite(saved.getId(), token, saved.getRole(), saved.getExpiresAt(), maxUses, direct,
                team.getTeamId(), team.getName(), board.getBoardId(), board.getName());
    }

    // ── Preview (no side effects, no use counted) ────────────
    @Transactional(readOnly = true)
    public Preview preview(String token) {
        Users user = access.currentUser();
        BoardInvite invite = InviteTokens.looksValid(token)
                ? inviteRepo.findByTokenHash(InviteTokens.hash(token)).orElse(null) : null;
        Verdict verdict = evaluate(user, invite, clock.instant());
        if (!verdict.hasLink()) {
            return new Preview(verdict.outcome().name(), null, null, null, null, null, false, null);
        }
        return new Preview(verdict.outcome().name(), invite.getBoard().getBoardId(), invite.getBoard().getName(),
                invite.getTeam().getTeamId(), invite.getTeam().getName(), verdict.role(), verdict.direct(), invite.getExpiresAt());
    }

    // ── Accept ───────────────────────────────────────────────
    // The team row is locked first, so two people using the same link, or a decision on a request and a new
    // request for the same team, take turns. The link is read AFTER the lock, so it is never stale. The use
    // counter is still spent with a conditional UPDATE: it, not the earlier check, decides who gets the last use.
    @Transactional
    public Accepted accept(String token) {
        Users user = access.currentUser();
        Instant now = clock.instant();
        String hash = InviteTokens.looksValid(token) ? InviteTokens.hash(token) : null;
        Long teamId = hash == null ? null : inviteRepo.findTeamIdByTokenHash(hash).orElse(null);
        if (teamId == null || teamRepo.lockTeam(teamId).isEmpty()) {
            return finish(user, null, Outcome.INVALID, null);
        }
        BoardInvite invite = inviteRepo.findByTokenHash(hash).orElse(null);
        Verdict verdict = evaluate(user, invite, now);

        switch (verdict.outcome()) {
            case INVALID, EXPIRED, ALREADY_MEMBER, DECLINED -> {
                return finish(user, invite, verdict.outcome(), null);
            }
            case PENDING -> {
                return finish(user, invite, Outcome.PENDING, verdict.existing().getId());
            }
            default -> {
                // READY: fall through to joining or asking.
            }
        }

        Team team = invite.getTeam();
        if (verdict.existing() != null) {
            // An old, expired request: clear it so a new one can take its place.
            requestRepo.delete(verdict.existing());
            requestRepo.flush();
        }
        if (verdict.direct() && inviteRepo.consumeUse(invite.getId()) == 1) {
            return join(user, invite, team, verdict.role());
        }
        if (requestRepo.countPending(team.getTeamId(), now) >= MAX_PENDING_PER_TEAM
                || requestRepo.countPendingOfInvite(invite.getId(), now) >= MAX_PENDING_PER_LINK) {
            return finish(user, invite, Outcome.LIMITED, null);
        }
        JoinRequest request = new JoinRequest();
        request.setInvited(user);
        request.setTeam(team);
        request.setBoard(invite.getBoard());
        request.setInvite(invite);
        request.setRequestedRole(verdict.role());
        request.setStatus(JoinRequestStatus.PENDING);
        request.setCreatedAt(now);
        request.setExpiresAt(now.plus(REQUEST_LIFETIME));
        JoinRequest saved = requestRepo.save(request);
        log.info("join_request_created request={} team={} user={} by={}", saved.getId(), team.getTeamId(),
                user.getUserId(), invite.getCreatedBy().getUserId());
        return finish(user, invite, Outcome.PENDING, saved.getId());
    }

    private Accepted join(Users user, BoardInvite invite, Team team, TeamRole role) {
        TeamMembers member = new TeamMembers();
        member.setMembers(user);
        member.setTeams(team);
        member.setRole(role);
        member.setAddedBy(invite.getCreatedBy());
        member.setAddedAt(clock.instant());
        teamMemberRepo.save(member);
        Accepted result = finish(user, invite, Outcome.JOINED, null);
        // Recount last: it clears the session, so everything above is read before it.
        teamRepo.recount(team.getTeamId());
        events.publishEvent(new AccessChangedEvent(user.getUserId()));
        return result;
    }

    private Accepted finish(Users user, BoardInvite invite, Outcome outcome, Long requestId) {
        log.info("invite_accepted invite={} user={} outcome={}", invite == null ? null : invite.getId(),
                user.getUserId(), outcome);
        boolean showLink = invite != null && outcome != Outcome.INVALID && outcome != Outcome.EXPIRED;
        if (!showLink) {
            return new Accepted(outcome.name(), null, null, null, null, null);
        }
        Team team = invite.getTeam();
        Workspace workspace = team.getWorkspaces();
        return new Accepted(outcome.name(), invite.getBoard().getBoardId(), invite.getBoard().getName(),
                team.getTeamId(), workspace == null ? null : workspace.getWorkspaceId(), requestId);
    }

    // ── What using a link would do, now ──────────────────────
    enum Outcome { READY, JOINED, ALREADY_MEMBER, PENDING, DECLINED, EXPIRED, INVALID, LIMITED }

    /**
     * @param existing the person's request for this team, if any (for READY it is an expired one to clear)
     * @param role     the role they would get (the link's role capped by what the creator can give now)
     * @param direct   would join at once rather than ask
     */
    record Verdict(Outcome outcome, JoinRequest existing, TeamRole role, boolean direct, boolean hasLink) {
    }

    private Verdict evaluate(Users user, BoardInvite invite, Instant now) {
        if (invite == null || invite.isRevoked()) {
            return new Verdict(Outcome.INVALID, null, null, false, false);
        }
        if (!invite.getExpiresAt().isAfter(now)) {
            return new Verdict(Outcome.EXPIRED, null, null, false, false);
        }
        Team team = invite.getTeam();
        Workspace workspace = team.getWorkspaces();
        Users creator = invite.getCreatedBy();
        boolean creatorManager = policy.isManager(creator, workspace);
        TeamRole creatorRole = policy.teamRole(creator, team);
        List<TeamRole> grantable = AccessPolicy.grantableRoles(creatorManager, creatorRole);
        if (grantable.isEmpty()) {
            // The creator left the team (and is no manager): the link is dead.
            return new Verdict(Outcome.INVALID, null, null, false, false);
        }
        TeamRole role = grantable.contains(invite.getRole()) ? invite.getRole() : TeamRole.VIEWER;
        boolean direct = AccessPolicy.canInviteDirectly(creatorManager, creatorRole)
                && invite.getUseCount() < invite.getMaxUses();

        if (policy.isManager(user, workspace) || policy.teamRole(user, team) != null) {
            return new Verdict(Outcome.ALREADY_MEMBER, null, role, direct, true);
        }
        JoinRequest existing = requestRepo.findByInvitedAndTeam(user, team).orElse(null);
        if (existing != null && existing.getExpiresAt().isAfter(now)) {
            Outcome outcome = existing.getStatus() == JoinRequestStatus.REJECTED ? Outcome.DECLINED : Outcome.PENDING;
            return new Verdict(outcome, existing, role, direct, true);
        }
        return new Verdict(Outcome.READY, existing, role, direct, true);
    }

    // ── A team's links ───────────────────────────────────────
    @Transactional(readOnly = true)
    public List<InviteItem> listForTeam(Long teamId) {
        Users caller = access.currentUser();
        Team team = teamId == null ? null : teamRepo.findByteamId(teamId);
        if (team == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Team not found");
        }
        Workspace workspace = team.getWorkspaces();
        boolean manager = policy.isManager(caller, workspace);
        TeamRole role = policy.teamRole(caller, team);
        if (!AccessPolicy.canRead(manager, role)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Team not found");
        }
        Instant now = clock.instant();
        List<BoardInvite> links = AccessPolicy.canManage(manager, role)
                ? inviteRepo.findLive(teamId, now) : inviteRepo.findLiveBy(teamId, caller, now);

        Set<Long> direct = new HashSet<>(teamMemberRepo.findLeaderIds(team));
        for (Users m : workspaceMemberRepo.findManagers(workspace)) {
            direct.add(m.getUserId());
        }
        return links.stream().map(i -> new InviteItem(i.getId(), i.getRole(),
                new PersonRef(i.getCreatedBy().getUserId(), i.getCreatedBy().getName(),
                        i.getCreatedBy().avatarPath()),
                i.getCreatedAt(), i.getExpiresAt(), i.getUseCount(), i.getMaxUses(),
                direct.contains(i.getCreatedBy().getUserId()) && i.getUseCount() < i.getMaxUses(),
                i.getBoard().getBoardId(), i.getBoard().getName())).toList();
    }

    // ── Revoke ───────────────────────────────────────────────
    @Transactional
    public Revoked revoke(Long inviteId) {
        Users caller = access.currentUser();
        BoardInvite invite = inviteId == null ? null : inviteRepo.findById(inviteId).orElse(null);
        boolean mine = invite != null && invite.getCreatedBy().getUserId().equals(caller.getUserId());
        if (invite == null || !(mine || policy.canManageTeam(caller, invite.getTeam()))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Link not found");
        }
        // Bulk UPDATE of the flag only: saving the entity would write back a possibly stale use_count.
        inviteRepo.markRevoked(invite.getId());
        // Requests that came through this link and still wait for a decision go with it.
        int dropped = requestRepo.deletePendingOfInvite(invite.getId());
        log.info("invite_revoked invite={} by={} pending_requests_dropped={}", invite.getId(), caller.getUserId(), dropped);
        return new Revoked(invite.getId(), true);
    }
}
