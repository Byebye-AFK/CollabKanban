package com.collabKanban.Kanban.WorkSpace;

import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Boards.BoardService;
import com.collabKanban.Kanban.DTO.CreateWorkspaceReq;
import com.collabKanban.Kanban.Access.AccessChangedEvent;
import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Invite.JoinRequestRepo;
import com.collabKanban.Kanban.Response.BoardResponse;
import com.collabKanban.Kanban.Response.TeamResponse;
import com.collabKanban.Kanban.Response.UserResponse;
import com.collabKanban.Kanban.Response.WorkSpaceResponse;
import com.collabKanban.Kanban.Response.WorkspaceCapabilities;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMapper;
import com.collabKanban.Kanban.Team.TeamRepo;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.UserSpace.Users;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.collabKanban.Kanban.Team.TeamMembers;
import java.util.ArrayList;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;
import java.util.List;

@Service
public class WorkspaceService {

    private static final Logger log = LoggerFactory.getLogger(WorkspaceService.class);

    private final WorkspaceRepo workspaceRepo;
    private final WorkspaceMemberRepo workspaceMemberRepo;
    private final BoardService boardService;
    private final TeamRepo teamRepo;
    private final WorkspaceAccess access;
    private final ApplicationEventPublisher events;
    private final JoinRequestRepo joinRequestRepo;
    private final java.time.Clock clock;

    public WorkspaceService(WorkspaceRepo workspaceRepo, WorkspaceMemberRepo workspaceMemberRepo,
                            BoardService boardService, TeamRepo teamRepo, WorkspaceAccess access,
                            ApplicationEventPublisher events, JoinRequestRepo joinRequestRepo,
                            java.time.Clock clock) {
        this.joinRequestRepo = joinRequestRepo;
        this.clock = clock;
        this.workspaceRepo = workspaceRepo;
        this.workspaceMemberRepo = workspaceMemberRepo;
        this.boardService = boardService;
        this.teamRepo = teamRepo;
        this.access = access;
        this.events = events;
    }

    // ── Creating a workspace ───────────────────────────────────
    // The creator becomes its first manager and its owner in the same
    // transaction, otherwise nobody could ever see or manage the new
    // workspace. A DTO is returned rather than the entity, whose members
    // relation points back at the workspace and would recurse when serialised.
    @Transactional
    public WorkSpaceResponse createWorkspace(CreateWorkspaceReq req) {
        String name = req == null || req.getName() == null ? "" : req.getName().trim();
        if (name.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Give the workspace a name");
        }
        Users creator = access.currentUser();

        Workspace workspace = new Workspace();
        workspace.setName(name);
        workspace.setOwner(creator);
        Workspace saved = workspaceRepo.save(workspace);

        WorkspaceMembers manager = new WorkspaceMembers();
        manager.setWorkspace(saved);
        manager.setUser(creator);
        manager.setRole(WorkspaceRole.MANAGER);
        workspaceMemberRepo.save(manager);
        log.info("workspace_created workspace={} owner={}", saved.getWorkspaceId(), creator.getUserId());

        UserResponse self = TeamMapper.toUserResponse(creator);
        WorkSpaceResponse response = new WorkSpaceResponse();
        response.setWorkSpaceId(saved.getWorkspaceId());
        response.setName(saved.getName());
        response.setMe(self);
        response.setIsManager(true);
        response.setIsOwner(true);
        response.setCapabilities(new WorkspaceCapabilities(true, true, true, true));
        response.setBoards(List.of());
        response.setTeams(List.of());
        response.setMembers(List.of(self));
        response.setManagers(List.of(self));
        return response;
    }

    // ── Deleting a workspace ───────────────────────────────────
    // Only the owner may delete one (any manager once the owner has deleted
    // their account). Children are removed in FK order and flushed before the
    // parent, because a board's teamId points at a team and both are cascaded
    // from the workspace: deleting the team while a board still references it
    // fails the constraint. Boards go first (columns and cards cascade from
    // the board), then teams (team members cascade from the team), then
    // memberships, then the workspace itself. Collections are cleared first
    // so the workspace cascade does not try to delete a row that is already gone.
    @Transactional
    public WorkSpaceResponse deleteWorkspace(Long workspaceId) {
        if (workspaceId == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Workspace not found");
        }
        Workspace workspace = workspaceRepo.findById(workspaceId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Workspace not found"));
        access.requireCanDeleteWorkspace(workspace);

        Users user = access.currentUser();
        WorkSpaceResponse response = toWorkspaceResponse(workspace, user, Map.of());

        List<Board> boards = workspace.getBoards() == null ? List.of() : new ArrayList<>(workspace.getBoards());
        for (Board board : boards) {
            boardService.deleteBoardUnchecked(board);
        }
        // deleteBoardUnchecked already drops each board from this collection. Clear
        // whatever is left so the workspace cascade cannot re-save a board
        // whose row is already gone.
        if (workspace.getBoards() != null) {
            workspace.getBoards().clear();
        }

        List<Team> teams = new ArrayList<>(
                workspace.getTeamsBworkspace() == null ? List.of() : workspace.getTeamsBworkspace());
        if (workspace.getTeamsBworkspace() != null) {
            workspace.getTeamsBworkspace().clear();
        }
        for (Team team : teams) {
            if (team.getBoards() != null) {
                team.getBoards().clear();
            }
            teamRepo.delete(team);
        }
        teamRepo.flush();

        List<WorkspaceMembers> members = new ArrayList<>(
                workspace.getMembers() == null ? List.of() : workspace.getMembers());
        if (workspace.getMembers() != null) {
            workspace.getMembers().clear();
        }
        for (WorkspaceMembers member : members) {
            workspaceMemberRepo.delete(member);
        }
        workspaceMemberRepo.flush();

        workspaceRepo.delete(workspace);
        log.info("workspace_deleted workspace={} by={}", workspaceId, user.getUserId());
        events.publishEvent(AccessChangedEvent.everyone());
        return response;
    }

    // ── The caller's workspaces ────────────────────────────────
    // One read-only transaction so the lazy boards/teams collections load
    // in a single session. A workspace is listed when the caller is a manager
    // or is on any of its teams. Managers see every team and board; everyone
    // else only the teams they are on and those teams' boards. Boards are
    // mapped from the already-loaded entities instead of being re-fetched.
    @Transactional(readOnly = true)
    public List<WorkSpaceResponse> getMyWorkspaces() {
        Users user = access.currentUser();
        List<Workspace> workspaces = workspaceMemberRepo.findWorkspacesOf(user);
        if (!workspaces.isEmpty()) {
            // One query loads every team of these workspaces with its members and their users; the entities
            // are then already in the session when the mapping below walks them.
            teamRepo.findAllWithMembers(workspaces);
        }
        // One grouped query: waiting join requests per team the caller can manage.
        Map<Long, Long> pending = new java.util.HashMap<>();
        if (!workspaces.isEmpty()) {
            for (Object[] row : joinRequestRepo.countPendingForManager(user, clock.instant())) {
                pending.put((Long) row[0], (Long) row[1]);
            }
        }
        return workspaces.stream()
                .map(workspace -> toWorkspaceResponse(workspace, user, pending))
                .toList();
    }

    // Everything is derived from data already loaded for this workspace: the manager list, the teams with
    // their members, the boards. (Teams are primed with one JOIN FETCH query in getMyWorkspaces.)
    //
    // Who sees whom: managers and Team Leaders (they run the "add from workspace" picker) get the whole
    // workspace's people with emails. Everyone else gets only the people of their own teams, and the managers
    // by name only (no email), so a plain member cannot harvest the workspace's email addresses.
    private WorkSpaceResponse toWorkspaceResponse(Workspace workspace, Users user, Map<Long, Long> pending) {
        List<Users> managerUsers = workspaceMemberRepo.findManagers(workspace);
        boolean manager = managerUsers.stream().anyMatch(m -> sameUser(m, user));
        boolean hasOwner = workspace.getOwner() != null;
        boolean owner = hasOwner && sameUser(workspace.getOwner(), user);

        List<Team> allTeams = workspace.getTeamsBworkspace();
        boolean leaderSomewhere = allTeams.stream()
                .anyMatch(t -> TeamMapper.roleOf(t.getTeamMembers(), user) == TeamRole.TEAM_LEADER);
        boolean seesEveryone = manager || leaderSomewhere;

        WorkSpaceResponse response = new WorkSpaceResponse();
        response.setWorkSpaceId(workspace.getWorkspaceId());
        response.setName(workspace.getName());
        response.setMe(TeamMapper.toUserResponse(user));
        response.setIsManager(manager);
        response.setIsOwner(owner);
        response.setCapabilities(new WorkspaceCapabilities(
                manager,
                AccessPolicy.canDeleteWorkspace(manager, owner, hasOwner),
                manager,
                manager));

        List<Team> visibleTeams = new ArrayList<>();
        for (Team team : allTeams) {
            if (manager || TeamMapper.roleOf(team.getTeamMembers(), user) != null) {
                visibleTeams.add(team);
            }
        }
        List<TeamResponse> teams = new ArrayList<>();
        for (Team team : visibleTeams) {
            TeamResponse teamResponse = TeamMapper.toResponse(team, user, manager);
            if (teamResponse.getCapabilities().getCanManageTeam()) {
                teamResponse.setPendingRequests(pending.getOrDefault(team.getTeamId(), 0L).intValue());
            }
            teams.add(teamResponse);
        }
        response.setTeams(teams);

        if (seesEveryone) {
            response.setManagers(managerUsers.stream().map(TeamMapper::toUserResponse).toList());
            response.setMembers(workspaceMemberRepo.findEveryoneIn(workspace).stream()
                    .map(TeamMapper::toUserResponse)
                    .toList());
        } else {
            response.setManagers(managerUsers.stream().map(WorkspaceService::withoutEmail).toList());
            Map<Long, UserResponse> own = new TreeMap<>();
            for (Team team : visibleTeams) {
                for (TeamMembers row : team.getTeamMembers()) {
                    own.putIfAbsent(row.getMembers().getUserId(), TeamMapper.toUserResponse(row.getMembers()));
                }
            }
            response.setMembers(new ArrayList<>(own.values()));
        }

        List<BoardResponse> boards = new ArrayList<>();
        for (Board board : workspace.getBoards()) {
            TeamRole role = board.getTeam() == null ? null : TeamMapper.roleOf(board.getTeam().getTeamMembers(), user);
            if (AccessPolicy.canRead(manager, role)) {
                boards.add(boardService.toResponse(board, manager, role));
            }
        }
        response.setBoards(boards);
        return response;
    }

    private static boolean sameUser(Users a, Users b) {
        return a != null && b != null && Objects.equals(a.getUserId(), b.getUserId());
    }

    private static UserResponse withoutEmail(Users user) {
        UserResponse response = TeamMapper.toUserResponse(user);
        response.setUserEmail(null);
        return response;
    }
}
