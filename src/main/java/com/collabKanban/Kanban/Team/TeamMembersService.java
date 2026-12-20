package com.collabKanban.Kanban.Team;

import com.collabKanban.Kanban.Access.AccessChangedEvent;
import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Access.LeadershipService;
import com.collabKanban.Kanban.DTO.TeamMemberCreateReq;
import com.collabKanban.Kanban.Invite.BoardInviteRepo;
import com.collabKanban.Kanban.Invite.JoinRequestRepo;
import com.collabKanban.Kanban.Response.TeamMemberRes;
import com.collabKanban.Kanban.Response.TeamResponse;
import com.collabKanban.Kanban.UserSpace.UserRepo;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.Workspace;
import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.Objects;

@Service
public class TeamMembersService {

    private static final Logger log = LoggerFactory.getLogger(TeamMembersService.class);

    private final UserRepo userRepo;
    private final TeamRepo teamRepo;
    private final TeamMemberRepo repo;
    private final AccessPolicy policy;
    private final WorkspaceAccess access;
    private final LeadershipService leadership;
    private final ApplicationEventPublisher events;
    private final BoardInviteRepo inviteRepo;
    private final JoinRequestRepo joinRequestRepo;

    public TeamMembersService(TeamMemberRepo repo, TeamRepo teamRepo, UserRepo userRepo,
                              AccessPolicy policy, WorkspaceAccess access, LeadershipService leadership,
                              ApplicationEventPublisher events, BoardInviteRepo inviteRepo,
                              JoinRequestRepo joinRequestRepo) {
        this.inviteRepo = inviteRepo;
        this.joinRequestRepo = joinRequestRepo;
        this.repo = repo;
        this.teamRepo = teamRepo;
        this.userRepo = userRepo;
        this.policy = policy;
        this.access = access;
        this.leadership = leadership;
        this.events = events;
    }

    // ── Adding a team member ───────────────────────────────────
    // A workspace manager or the team's Team Leader may add someone who is
    // already in the workspace (a manager, or on one of its teams). The role
    // defaults to MEMBER. Order: find the team, check the caller's right, take
    // the team's row lock, and only then look at the target, so an outsider
    // learns nothing about which user ids exist. The lock also serialises the
    // head count; it is recomputed with one UPDATE, not by saving the team.
    @Transactional
    public TeamMemberRes addMembers(TeamMemberCreateReq req) {
        requireIds(req);
        Team team = findTeam(req.getTeamId());
        access.requireCanManageTeam(team);
        lockTeam(team);
        Workspace workspace = workspaceOf(team);

        Users user = userRepo.findByuserId(req.getUserId());
        if (user == null || !policy.isWorkspaceMember(user, workspace)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "That person is not in this workspace");
        }
        if (repo.existsByMembersAndTeams(user, team)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "That person is already on this team");
        }

        Users caller = access.currentUser();
        TeamRole role = req.getRole() == null ? TeamRole.MEMBER : req.getRole();
        TeamMembers newMember = new TeamMembers();
        newMember.setMembers(user);
        newMember.setTeams(team);
        newMember.setRole(role);
        newMember.setAddedBy(caller);
        newMember.setAddedAt(Instant.now());
        repo.save(newMember);
        // Added by hand: any request they had for this team (waiting or declined) no longer means anything.
        joinRequestRepo.deleteOf(user, team.getTeamId());
        teamRepo.recount(team.getTeamId());

        log.info("team_member_added team={} user={} role={} by={}",
                team.getTeamId(), user.getUserId(), role, caller.getUserId());
        events.publishEvent(new AccessChangedEvent(user.getUserId()));
        return toRes(user.getUserId(), team.getTeamId());
    }

    // ── Removing a team member ─────────────────────────────────
    // A manager or Team Leader may remove anyone; anyone may remove
    // themselves (leave). The last Team Leader can never go.
    @Transactional
    public TeamMemberRes removeMembers(TeamMemberCreateReq req) {
        requireIds(req);
        Team team = findTeam(req.getTeamId());
        Users caller = access.currentUser();
        boolean leaving = Objects.equals(caller.getUserId(), req.getUserId());
        if (!leaving) {
            access.requireCanManageTeam(team);
        }
        lockTeam(team);

        Users user = leaving ? caller : userRepo.findByuserId(req.getUserId());
        if (user == null || !repo.existsByMembersAndTeams(user, team)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "That person is not on this team");
        }
        leadership.guardLeaderLoss(team, user);

        teamRepo.deleteByUserandTeam(user, team);
        teamRepo.recount(team.getTeamId());
        // Their share links for this team die with their place on it.
        inviteRepo.deleteByTeamAndCreator(team.getTeamId(), user);

        log.info("team_member_removed team={} user={} by={}", team.getTeamId(), user.getUserId(), caller.getUserId());
        events.publishEvent(new AccessChangedEvent(user.getUserId()));
        return toRes(user.getUserId(), team.getTeamId());
    }

    // ── Changing a role ────────────────────────────────────────
    @Transactional
    public TeamResponse changeRole(Long teamId, Long userId, TeamRole role) {
        if (role == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "role is required");
        }
        if (teamId == null || userId == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "userId and teamId are required");
        }
        Team team = findTeam(teamId);
        access.requireCanManageTeam(team);
        lockTeam(team);
        Users caller = access.currentUser();

        Users user = userRepo.findByuserId(userId);
        TeamMembers row = user == null ? null : repo.findByMembersAndTeams(user, team).orElse(null);
        if (row == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "That person is not on this team");
        }
        TeamRole from = row.getRole();
        if (role != TeamRole.TEAM_LEADER) {
            leadership.guardLeaderLoss(team, user);
        }
        row.setRole(role);
        repo.save(row);

        log.info("team_role_changed team={} user={} from={} to={} by={}",
                team.getTeamId(), user.getUserId(), from, role, caller.getUserId());
        events.publishEvent(new AccessChangedEvent(user.getUserId()));
        return TeamMapper.toResponse(team, caller, policy.isManager(caller, workspaceOf(team)));
    }

    /** Takes the team's row lock for the rest of the transaction (after the caller's right was checked). */
    private void lockTeam(Team team) {
        teamRepo.lockTeam(team.getTeamId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Team not found"));
    }

    // ── Helpers ────────────────────────────────────────────────

    private static void requireIds(TeamMemberCreateReq req) {
        if (req == null || req.getUserId() == null || req.getTeamId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "userId and teamId are required");
        }
    }

    private Team findTeam(Long teamId) {
        Team team = teamRepo.findByteamId(teamId);
        if (team == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Team not found");
        }
        return team;
    }

    private static Workspace workspaceOf(Team team) {
        Workspace workspace = team.getWorkspaces();
        if (workspace == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Team is not attached to a workspace");
        }
        return workspace;
    }

    private static TeamMemberRes toRes(Long userId, Long teamId) {
        TeamMemberRes res = new TeamMemberRes();
        res.setUserId(userId);
        res.setTeamId(teamId);
        return res;
    }
}
