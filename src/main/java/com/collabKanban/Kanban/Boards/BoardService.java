package com.collabKanban.Kanban.Boards;

import com.collabKanban.Kanban.DTO.CreateBoardReq;
import com.collabKanban.Kanban.DTO.KanbanModeReq;
import com.collabKanban.Kanban.Response.BoardResponse;
import com.collabKanban.Kanban.Access.AccessChangedEvent;
import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.Team.TeamMembers;
import com.collabKanban.Kanban.Team.TeamRepo;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.UserSpace.Users;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import com.collabKanban.Kanban.WorkSpace.Workspace;
import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
import com.collabKanban.Kanban.WorkSpace.WorkspaceRepo;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;
import java.util.Objects;

@Service
public class BoardService {

    private static final Logger log = LoggerFactory.getLogger(BoardService.class);

    private final WorkspaceRepo workspaceRepo;
    private final BoardRepo boardRepo;
    private final TeamRepo teamRepo;
    private final TeamMemberRepo teamMemberRepo;
    private final WorkspaceAccess access;
    private final AccessPolicy policy;
    private final ApplicationEventPublisher events;

    public BoardService(WorkspaceRepo workspaceRepo, BoardRepo boardRepo, TeamRepo teamRepo,
                        TeamMemberRepo teamMemberRepo, WorkspaceAccess access, AccessPolicy policy,
                        ApplicationEventPublisher events) {
        this.workspaceRepo = workspaceRepo;
        this.boardRepo = boardRepo;
        this.teamRepo = teamRepo;
        this.teamMemberRepo = teamMemberRepo;
        this.access = access;
        this.policy = policy;
        this.events = events;
    }

    // ── Create ───────────────────────────────────────────────────────────
    // Every board belongs to a team. With a team picked, only a workspace
    // manager or that team's Team Leader may add a board to it. With no team
    // picked, only a manager may create the board, and the server creates a
    // team named after it with the creator as its Team Leader. (This is why
    // nobody can become leader of an existing team just by creating a board.)
    // A picked team must live in the same workspace, or the board would leak across.
    @Transactional
    public BoardResponse createBoard(CreateBoardReq req) {
        if (req == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Board details are missing");
        }
        String name = BoardMapper.requireName(req.getName(), "Board name is required");
        if (req.getWorkspaceId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Workspace is required");
        }
        Workspace workspace = workspaceRepo.findById(req.getWorkspaceId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Workspace not found"));

        Board board = new Board();
        board.setName(name);
        board.setPosition(req.getPosition());
        board.setWorkspace(workspace);

        boolean manager;
        TeamRole myRole;
        Users caller;
        if (req.getTeamId() != null) {
            Team team = teamRepo.findById(req.getTeamId())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Team not found"));
            access.requireCanCreateBoardIn(team);
            requireSameWorkspace(team, workspace);
            caller = access.currentUser();
            board.setTeam(team);
            manager = policy.isManager(caller, workspace);
            myRole = policy.teamRole(caller, team);
        } else {
            access.requireCanCreateBoardWithNewTeam(workspace);
            caller = access.currentUser();
            board.setTeam(createTeamFor(name, workspace, caller));
            manager = true;
            myRole = TeamRole.TEAM_LEADER;
        }

        // A new board has no columns, so this maps to an empty columns list.
        return toResponse(boardRepo.save(board), manager, myRole);
    }

    private Team createTeamFor(String name, Workspace workspace, Users creator) {
        Team team = new Team();
        team.setName(name);
        team.setWorkspaces(workspace);
        team.setCount(1);
        Team saved = teamRepo.save(team);

        TeamMembers leader = new TeamMembers();
        leader.setTeams(saved);
        leader.setMembers(creator);
        leader.setRole(TeamRole.TEAM_LEADER);
        leader.setAddedBy(creator);
        leader.setAddedAt(Instant.now());
        teamMemberRepo.save(leader);
        if (saved.getTeamMembers() != null) {
            saved.getTeamMembers().add(leader);
        }
        log.info("team_created team={} workspace={} by={} via=board", saved.getTeamId(),
                workspace.getWorkspaceId(), creator.getUserId());
        return saved;
    }

    private static void requireSameWorkspace(Team team, Workspace workspace) {
        Workspace teamWorkspace = team.getWorkspaces();
        if (teamWorkspace == null || !Objects.equals(teamWorkspace.getWorkspaceId(), workspace.getWorkspaceId())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "That team belongs to another workspace");
        }
    }

    // ── Kanban mode ──────────────────────────────────────────────────────
    // Turns the team-size WIP limits on or off for everyone on the board.
    @Transactional
    public BoardResponse setKanbanMode(Long boardId, KanbanModeReq req) {
        if (req == null || req.getEnabled() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Say whether Kanban mode is on or off");
        }
        Board board = requireBoard(boardId);
        access.requireBoardEditor(board);
        board.setKanbanMode(req.getEnabled());
        BoardResponse response = toResponse(boardRepo.save(board), access.currentUser());
        events.publishEvent(new BoardChangedEvent(board.getBoardId(), "kanban-mode"));
        return response;
    }

    private Board requireBoard(Long boardId) {
        if (boardId == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Board not found");
        }
        return boardRepo.findById(boardId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Board not found"));
    }

    // ── Delete ───────────────────────────────────────────────────────────
    // A workspace manager or the board's Team Leader may delete a board.
    // Columns and cards go with it through the board's cascade. The board is
    // taken off its team and workspace first: the team does not cascade to
    // boards, and the workspace does, so a board left in either collection is
    // an FK error or is saved again on flush.
    @Transactional
    public BoardResponse deleteBoard(Long boardId) {
        if (boardId == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Board not found");
        }
        Board board = boardRepo.findById(boardId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Board not found"));
        access.requireCanDeleteBoard(board);
        // Before the columns and cards are read, so nothing can be pushed onto the board once they are.
        boardRepo.lockBoard(boardId);

        BoardResponse response = toResponse(board, access.currentUser());
        deleteBoardUnchecked(board);
        events.publishEvent(AccessChangedEvent.everyone());
        return response;
    }

    /**
     * The delete path without an access check, for callers that already
     * authorised a bigger action (deleting a team or a workspace).
     */
    @Transactional
    public void deleteBoardUnchecked(Board board) {
        // First lock taken, in the order whiteboard writes use (board, task, column); otherwise deleting the
        // board's tasks and a push onto it could each wait for the other.
        boardRepo.lockBoard(board.getBoardId());
        detach(board);
        boardRepo.delete(board);
        boardRepo.flush();
    }

    private void detach(Board board) {
        Team team = board.getTeam();
        if (team != null) {
            removeById(team.getBoards(), board.getBoardId());
        }
        Workspace workspace = board.getWorkspace();
        if (workspace != null) {
            removeById(workspace.getBoards(), board.getBoardId());
        }
    }

    private static void removeById(List<Board> boards, Long boardId) {
        if (boards == null || boardId == null) {
            return;
        }
        boards.removeIf(existing -> existing != null && boardId.equals(existing.getBoardId()));
    }

    // ── Read ─────────────────────────────────────────────────────────────
    @Transactional(readOnly = true)
    public BoardResponse findBoards(Long boardId) {
        if (boardId == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Board not found");
        }
        Board board = boardRepo.findById(boardId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Board not found"));
        access.requireBoardReader(board);
        return toResponse(board, access.currentUser());
    }

    /** Maps a board for a viewer, looking up the viewer's manager flag and team role. */
    private BoardResponse toResponse(Board board, Users viewer) {
        return toResponse(board, policy.isManager(viewer, board.getWorkspace()),
                policy.teamRole(viewer, board.getTeam()));
    }

    /**
     * Maps an already-loaded board, with columns and cards sorted by position,
     * for a viewer whose manager flag and team role the caller already knows.
     * No access check and no query: a workspace listing uses this to avoid
     * one lookup per board.
     */
    @Transactional(readOnly = true)
    public BoardResponse toResponse(Board board, boolean viewerIsManager, TeamRole viewerRole) {
        return BoardMapper.toBoardResponse(board, viewerIsManager, viewerRole);
    }
}
