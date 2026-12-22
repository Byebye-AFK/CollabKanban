package com.collabKanban.Kanban.Invite;

import com.collabKanban.Kanban.Access.AccessChangedEvent;
import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Invite.InviteDtos.*;
import com.collabKanban.Kanban.Response.UserResponse;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.Team.TeamMembers;
import com.collabKanban.Kanban.Team.TeamMapper;
import com.collabKanban.Kanban.Team.TeamRepo;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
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
import java.util.List;

/**
 * Join requests: listing, approving, rejecting, and the caller's own view. A decision locks the team row, then
 * re-reads the request and compares the version the Team Leader saw, so two leaders deciding at once (or the
 * same one twice) get exactly one winner and a 409 for the rest.
 */
@Service
public class JoinRequestService {

    private static final Logger log = LoggerFactory.getLogger(JoinRequestService.class);

    static final String ALREADY_DECIDED = "Someone else already decided this request";
    static final Duration REJECTED_KEPT = Duration.ofDays(7);

    private final JoinRequestRepo requestRepo;
    private final TeamRepo teamRepo;
    private final TeamMemberRepo teamMemberRepo;
    private final AccessPolicy policy;
    private final WorkspaceAccess access;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    public JoinRequestService(JoinRequestRepo requestRepo, TeamRepo teamRepo, TeamMemberRepo teamMemberRepo,
                              AccessPolicy policy, WorkspaceAccess access, ApplicationEventPublisher events,
                              Clock clock) {
        this.requestRepo = requestRepo;
        this.teamRepo = teamRepo;
        this.teamMemberRepo = teamMemberRepo;
        this.policy = policy;
        this.access = access;
        this.events = events;
        this.clock = clock;
    }

    // ── Pending requests of a team (Team Leader / manager) ───
    @Transactional(readOnly = true)
    public List<RequestItem> listForTeam(Long teamId) {
        Users caller = access.currentUser();
        Team team = teamId == null ? null : teamRepo.findByteamId(teamId);
        if (team == null || !AccessPolicy.canRead(policy.isManager(caller, team.getWorkspaces()),
                policy.teamRole(caller, team))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Team not found");
        }
        requireCanDecide(caller, team);
        return requestRepo.findPendingOfTeam(teamId, clock.instant()).stream().map(r -> {
            Users creator = r.getInvite() == null ? null : r.getInvite().getCreatedBy();
            return new RequestItem(r.getId(), TeamMapper.toUserResponse(r.getInvited()), r.getRequestedRole(),
                    creator == null ? null : new PersonRef(creator.getUserId(), creator.getName(), creator.avatarPath()),
                    r.getBoard() == null ? null : r.getBoard().getBoardId(),
                    r.getBoard() == null ? null : r.getBoard().getName(),
                    r.getCreatedAt(), r.getExpiresAt(), r.getVersion());
        }).toList();
    }

    // ── Approve ──────────────────────────────────────────────
    @Transactional
    public Approved approve(Long requestId, ApproveReq req) {
        if (req == null || req.version() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The request's version is required");
        }
        if (req.role() == TeamRole.TEAM_LEADER) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose Member or Viewer");
        }
        Users caller = access.currentUser();
        JoinRequest request = lockAndLoad(caller, requestId, req.version());
        Team team = request.getTeam();
        Users person = request.getInvited();
        TeamRole role = req.role() == null ? request.getRequestedRole() : req.role();
        Long teamId = team.getTeamId();
        Long personId = person.getUserId();

        if (!teamMemberRepo.existsByMembersAndTeams(person, team)) {
            TeamMembers member = new TeamMembers();
            member.setMembers(person);
            member.setTeams(team);
            member.setRole(role);
            member.setAddedBy(caller);
            member.setAddedAt(clock.instant());
            teamMemberRepo.save(member);
        }
        requestRepo.delete(request);
        requestRepo.flush();
        teamRepo.recount(teamId);
        log.info("join_request_approved request={} team={} user={} by={}", requestId, teamId, personId,
                caller.getUserId());
        events.publishEvent(new AccessChangedEvent(personId));
        return new Approved(requestId, personId, teamId, role);
    }

    // ── Reject ───────────────────────────────────────────────
    @Transactional
    public Rejected reject(Long requestId, RejectReq req) {
        if (req == null || req.version() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The request's version is required");
        }
        Users caller = access.currentUser();
        JoinRequest request = lockAndLoad(caller, requestId, req.version());
        Instant now = clock.instant();
        request.setStatus(JoinRequestStatus.REJECTED);
        request.setDecidedBy(caller);
        request.setDecidedAt(now);
        request.setExpiresAt(now.plus(REJECTED_KEPT));
        requestRepo.saveAndFlush(request);
        log.info("join_request_rejected request={} team={} user={} by={}", requestId,
                request.getTeam().getTeamId(), request.getInvited().getUserId(), caller.getUserId());
        return new Rejected(requestId, JoinRequestStatus.REJECTED.name(), request.getExpiresAt());
    }

    /**
     * Checks the caller may decide, locks the team, and returns the request only if it is still pending,
     * unexpired and at the version the caller saw. A request that is gone (decided a moment ago) is a 409 too.
     */
    private JoinRequest lockAndLoad(Users caller, Long requestId, Long version) {
        // A request that does not exist and one in a team the caller cannot manage look the same: 404, so ids
        // cannot be probed. Only a request that vanishes AFTER the check (decided a moment ago) is a 409.
        Long teamId = requestId == null ? null : requestRepo.findTeamId(requestId).orElse(null);
        Team team = teamId == null ? null : teamRepo.findByteamId(teamId);
        if (team == null || !policy.canManageTeam(caller, team)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Request not found");
        }
        teamRepo.lockTeam(teamId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, ALREADY_DECIDED));
        JoinRequest request = requestRepo.findById(requestId).orElse(null);
        if (request == null || request.getStatus() != JoinRequestStatus.PENDING
                || !request.getExpiresAt().isAfter(clock.instant())
                || !version.equals(request.getVersion())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, ALREADY_DECIDED);
        }
        return request;
    }

    private void requireCanDecide(Users caller, Team team) {
        if (team == null || !policy.canManageTeam(caller, team)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Only workspace managers and this team's Team Leaders can do that");
        }
    }

    // ── The caller's own view ────────────────────────────────
    @Transactional(readOnly = true)
    public Status status(Long teamId) {
        Users caller = access.currentUser();
        Team team = teamId == null ? null : teamRepo.findByteamId(teamId);
        if (team == null) {
            return new Status("NONE");
        }
        if (policy.isManager(caller, team.getWorkspaces()) || policy.teamRole(caller, team) != null) {
            return new Status("JOINED");
        }
        JoinRequest request = requestRepo.findByInvitedAndTeam(caller, team).orElse(null);
        if (request == null || !request.getExpiresAt().isAfter(clock.instant())) {
            return new Status("NONE");
        }
        return new Status(request.getStatus() == JoinRequestStatus.REJECTED ? "DECLINED" : "PENDING");
    }

    @Transactional(readOnly = true)
    public List<MyRequest> mine() {
        Users caller = access.currentUser();
        return requestRepo.findOf(caller, clock.instant()).stream()
                .map(r -> new MyRequest(r.getId(), r.getTeam().getTeamId(), r.getTeam().getName(),
                        r.getBoard() == null ? null : r.getBoard().getBoardId(),
                        r.getBoard() == null ? null : r.getBoard().getName(),
                        r.getStatus().name(), r.getCreatedAt()))
                .toList();
    }
}
