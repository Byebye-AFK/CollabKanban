package com.collabKanban.Kanban.Team;

import com.collabKanban.Kanban.Access.AccessChangedEvent;
import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Boards.BoardService;
import com.collabKanban.Kanban.DTO.CreateTeamReq;
import com.collabKanban.Kanban.Response.TeamResponse;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.Workspace;
import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
import com.collabKanban.Kanban.WorkSpace.WorkspaceRepo;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@Service
public class TeamService {

    private static final Logger log = LoggerFactory.getLogger(TeamService.class);

    private final TeamRepo repo;
    private final TeamMemberRepo teamMemberRepo;
    private final WorkspaceRepo workspaceRepo;
    private final WorkspaceAccess access;
    private final BoardService boardService;
    private final ApplicationEventPublisher events;

    public TeamService(TeamRepo repo, WorkspaceRepo workspaceRepo, TeamMemberRepo teamMemberRepo,
                       WorkspaceAccess access, BoardService boardService, ApplicationEventPublisher events) {
        this.repo = repo;
        this.workspaceRepo = workspaceRepo;
        this.teamMemberRepo = teamMemberRepo;
        this.access = access;
        this.boardService = boardService;
        this.events = events;
    }

    // ── Creating a team ────────────────────────────────────────
    // Only a workspace manager may create teams. The creator becomes the
    // team's first Team Leader in the same transaction, so the team, its
    // leader and its count of 1 are saved together or not at all.
    @Transactional
    public TeamResponse createTeam(CreateTeamReq req) {
        String name = req == null || req.getTeamName() == null ? "" : req.getTeamName().trim();
        if (name.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Give the team a name");
        }
        if (req.getWorkSpaceId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "workSpaceId is required");
        }

        Workspace workspace = workspaceRepo.findById(req.getWorkSpaceId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Workspace not found"));
        access.requireCanCreateTeam(workspace);
        Users creator = access.currentUser();

        Team team = new Team();
        team.setName(name);
        team.setWorkspaces(workspace);
        team.setCount(1);
        Team saved = repo.save(team);

        TeamMembers leader = new TeamMembers();
        leader.setTeams(saved);
        leader.setMembers(creator);
        leader.setRole(TeamRole.TEAM_LEADER);
        leader.setAddedBy(creator);
        leader.setAddedAt(Instant.now());
        teamMemberRepo.save(leader);
        saved.getTeamMembers().add(leader);

        log.info("team_created team={} workspace={} by={}", saved.getTeamId(), workspace.getWorkspaceId(),
                creator.getUserId());
        return TeamMapper.toResponse(saved, creator, true);
    }

    // ── Deleting a team ────────────────────────────────────────
    // Manager only, and the caller must type the exact team name. The team's
    // boards go first through BoardService (columns and cards cascade from
    // the board), then the team with its memberships (cascade from the team).
    @Transactional
    public TeamResponse deleteTeam(Long teamId, String confirm) {
        Team team = teamId == null ? null : repo.findById(teamId).orElse(null);
        if (team == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Team not found");
        }
        access.requireCanDeleteTeam(team);
        if (confirm == null || !confirm.equals(team.getName())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Type the team name to confirm");
        }
        // The row lock keeps a concurrent add/remove/role change from touching a team that is being deleted.
        repo.lockTeam(teamId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Team not found"));
        Users caller = access.currentUser();
        TeamResponse response = TeamMapper.toResponse(team, caller, true);

        List<Board> boards = new ArrayList<>(team.getBoards());
        for (Board board : boards) {
            boardService.deleteBoardUnchecked(board);
        }
        team.getBoards().clear();

        Workspace workspace = team.getWorkspaces();
        if (workspace != null && workspace.getTeamsBworkspace() != null) {
            workspace.getTeamsBworkspace().remove(team);
        }
        repo.delete(team);
        repo.flush();

        log.info("team_deleted team={} workspace={} boards={} by={}", team.getTeamId(),
                workspace == null ? null : workspace.getWorkspaceId(), boards.size(), caller.getUserId());
        events.publishEvent(AccessChangedEvent.everyone());
        return response;
    }
}
