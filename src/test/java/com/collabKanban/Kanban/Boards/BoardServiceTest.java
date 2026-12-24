package com.collabKanban.Kanban.Boards;

import com.collabKanban.Kanban.DTO.CreateBoardReq;
import com.collabKanban.Kanban.DTO.KanbanModeReq;
import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.Team.TeamMembers;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.UserSpace.Users;
import org.mockito.ArgumentCaptor;
import com.collabKanban.Kanban.Response.BoardResponse;
import com.collabKanban.Kanban.Response.CardResponse;
import com.collabKanban.Kanban.Response.ColumResponse;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamRepo;
import com.collabKanban.Kanban.WorkSpace.Workspace;
import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
import com.collabKanban.Kanban.WorkSpace.WorkspaceRepo;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static com.collabKanban.Kanban.Boards.BoardFixtures.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class BoardServiceTest {

    @Mock WorkspaceRepo workspaceRepo;
    @Mock BoardRepo boardRepo;
    @Mock TeamRepo teamRepo;
    @Mock TeamMemberRepo teamMemberRepo;
    @Mock AccessPolicy policy;
    @Mock WorkspaceAccess access;
    @Mock ApplicationEventPublisher events;

    BoardService service;

    @BeforeEach
    void setUp() {
        service = new BoardService(workspaceRepo, boardRepo, teamRepo, teamMemberRepo, access, policy, events);
    }

    private static CreateBoardReq boardReq(String name, Long workspaceId, Long teamId) {
        CreateBoardReq req = new CreateBoardReq();
        req.setName(name);
        req.setWorkspaceId(workspaceId);
        req.setTeamId(teamId);
        req.setPosition(3L);
        return req;
    }

    @Test
    void findBoardsReturns404ForUnknownBoard() {
        when(boardRepo.findById(99L)).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.findBoards(99L));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
        assertEquals("Board not found", ex.getReason());
        verifyNoInteractions(access);
    }

    @Test
    void findBoardsChecksReadAccessAndSortsColumnsAndCardsByPosition() {
        Board board = board(1L, workspace(5L));
        board.setPosition(2L);
        Colum second = column(11L, 2000L, board,
                card(103L, null, null), card(101L, 200L, null), card(102L, 100L, null));
        Colum unpositioned = column(10L, null, board);
        Colum first = column(12L, 1000L, board);
        board.setColumns(new ArrayList<>(List.of(second, unpositioned, first)));
        when(boardRepo.findById(1L)).thenReturn(Optional.of(board));

        BoardResponse response = service.findBoards(1L);

        verify(access).requireBoardReader(board);
        assertEquals(List.of(12L, 11L, 10L), response.getColumns().stream().map(ColumResponse::getColumnId).toList());
        assertEquals(List.of(1000L, 2000L), response.getColumns().subList(0, 2).stream().map(ColumResponse::getPosition).toList());
        assertEquals(List.of(102L, 101L, 103L),
                response.getColumns().get(1).getCards().stream().map(CardResponse::getCardId).toList());
        assertEquals(2L, response.getPosition());
    }

    @Test
    void findBoardsPropagatesAccessDenial() {
        Board board = board(1L, workspace(5L));
        when(boardRepo.findById(1L)).thenReturn(Optional.of(board));
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN)).when(access).requireBoardReader(board);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.findBoards(1L));

        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
    }

    @Test
    void toResponseHandlesBoardWithoutTeamAndUnassignedCard() {
        Board board = board(1L, workspace(5L));
        Colum column = column(10L, 1000L, board, card(100L, 1000L, null), card(101L, 2000L, user(7L)));
        board.setColumns(new ArrayList<>(List.of(column)));

        BoardResponse response = service.toResponse(board, false, null);

        assertNull(response.getTeamId());
        assertNull(response.getTeamName());
        assertEquals("Board 1", response.getName());
        List<CardResponse> cards = response.getColumns().get(0).getCards();
        assertEquals(10L, cards.get(0).getColumnId());
        assertNull(cards.get(0).getAssignedTo());
        assertEquals(1000L, cards.get(0).getVersion());
        assertEquals("Description 100", cards.get(0).getDescription());
        assertEquals(7L, cards.get(1).getAssignedTo());
        verifyNoInteractions(access, boardRepo);
    }

    @Test
    void createBoardRejectsTeamFromAnotherWorkspace() {
        Workspace workspace = workspace(5L);
        Team foreignTeam = team(8L, workspace(6L));
        when(workspaceRepo.findById(5L)).thenReturn(Optional.of(workspace));
        when(teamRepo.findById(8L)).thenReturn(Optional.of(foreignTeam));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.createBoard(boardReq("Roadmap", 5L, 8L)));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        assertEquals("That team belongs to another workspace", ex.getReason());
        verify(boardRepo, never()).save(any());
    }

    @Test
    void createBoardReturns404ForUnknownTeam() {
        when(workspaceRepo.findById(5L)).thenReturn(Optional.of(workspace(5L)));
        when(teamRepo.findById(8L)).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.createBoard(boardReq("Roadmap", 5L, 8L)));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }

    @Test
    void createBoardReturns404ForUnknownWorkspace() {
        when(workspaceRepo.findById(5L)).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.createBoard(boardReq("Roadmap", 5L, null)));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
        verifyNoInteractions(access);
    }

    @Test
    void createBoardRejectsBlankName() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.createBoard(boardReq("   ", 5L, null)));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verifyNoInteractions(workspaceRepo, boardRepo);
    }

    private void savingAssignsId() {
        when(boardRepo.save(any(Board.class))).thenAnswer(inv -> {
            Board saved = inv.getArgument(0);
            saved.setBoardId(42L);
            return saved;
        });
    }

    @Test
    void teamLeaderCreatesABoardInTheirTeam() {
        Workspace workspace = workspace(5L);
        Team team = team(8L, workspace(5L));
        Users leader = user(7L);
        when(workspaceRepo.findById(5L)).thenReturn(Optional.of(workspace));
        when(teamRepo.findById(8L)).thenReturn(Optional.of(team));
        when(access.currentUser()).thenReturn(leader);
        when(policy.teamRole(leader, team)).thenReturn(TeamRole.TEAM_LEADER);
        savingAssignsId();

        BoardResponse response = service.createBoard(boardReq(" Roadmap ", 5L, 8L));

        verify(access).requireCanCreateBoardIn(team);
        verify(teamRepo, never()).save(any());
        assertEquals(42L, response.getBoardId());
        assertEquals("Roadmap", response.getName());
        assertEquals(8L, response.getTeamId());
        assertEquals("Team 8", response.getTeamName());
        assertEquals(TeamRole.TEAM_LEADER, response.getMyRole());
        assertTrue(response.getCanManage());
        assertEquals(3L, response.getPosition());
        assertTrue(response.getColumns().isEmpty());
    }

    @Test
    void plainMemberCannotCreateABoardInTheTeam() {
        Workspace workspace = workspace(5L);
        Team team = team(8L, workspace(5L));
        when(workspaceRepo.findById(5L)).thenReturn(Optional.of(workspace));
        when(teamRepo.findById(8L)).thenReturn(Optional.of(team));
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Only this team's Team Leaders can create boards in it"))
                .when(access).requireCanCreateBoardIn(team);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.createBoard(boardReq("Roadmap", 5L, 8L)));

        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        verify(boardRepo, never()).save(any());
    }

    @Test
    void managerWithNoTeamPickedCreatesATeamNamedAfterTheBoardAndLeadsIt() {
        Workspace workspace = workspace(5L);
        Users manager = user(7L);
        when(workspaceRepo.findById(5L)).thenReturn(Optional.of(workspace));
        when(access.currentUser()).thenReturn(manager);
        when(teamRepo.save(any(Team.class))).thenAnswer(inv -> {
            Team saved = inv.getArgument(0);
            saved.setTeamId(77L);
            return saved;
        });
        savingAssignsId();

        BoardResponse response = service.createBoard(boardReq(" Roadmap ", 5L, null));

        verify(access).requireCanCreateBoardWithNewTeam(workspace);
        ArgumentCaptor<Team> team = ArgumentCaptor.forClass(Team.class);
        verify(teamRepo).save(team.capture());
        assertEquals("Roadmap", team.getValue().getName());
        assertSame(workspace, team.getValue().getWorkspaces());
        assertEquals(1, team.getValue().getCount());
        ArgumentCaptor<TeamMembers> leader = ArgumentCaptor.forClass(TeamMembers.class);
        verify(teamMemberRepo).save(leader.capture());
        assertSame(manager, leader.getValue().getMembers());
        assertSame(manager, leader.getValue().getAddedBy());
        assertEquals(TeamRole.TEAM_LEADER, leader.getValue().getRole());
        assertEquals(77L, response.getTeamId());
        assertEquals("Roadmap", response.getTeamName());
        assertEquals(TeamRole.TEAM_LEADER, response.getMyRole());
        assertTrue(response.getIsManager());
        assertTrue(response.getCanEdit());
    }

    @Test
    void nonManagerWithNoTeamPickedGets403_andNothingIsCreated() {
        Workspace workspace = workspace(5L);
        when(workspaceRepo.findById(5L)).thenReturn(Optional.of(workspace));
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Only workspace managers can create a board with a new team"))
                .when(access).requireCanCreateBoardWithNewTeam(workspace);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.createBoard(boardReq("Roadmap", 5L, null)));

        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        verify(teamRepo, never()).save(any());
        verify(boardRepo, never()).save(any());
    }

    @Test
    void deleteBoardReturns404ForUnknownBoard() {
        when(boardRepo.findById(99L)).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.deleteBoard(99L));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
        assertEquals("Board not found", ex.getReason());
        verify(boardRepo, never()).delete(any());
        verifyNoInteractions(access);
    }

    @Test
    void deleteBoardReturns404ForANullId() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.deleteBoard(null));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
        verifyNoInteractions(boardRepo, access);
    }

    @Test
    void deleteBoardPropagatesDeleteDenial() {
        Board board = board(1L, workspace(5L));
        when(boardRepo.findById(1L)).thenReturn(Optional.of(board));
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN)).when(access).requireCanDeleteBoard(board);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.deleteBoard(1L));

        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        verify(boardRepo, never()).delete(any());
    }

    @Test
    void deleteBoardDetachesTeamAndWorkspaceThenDeletes() {
        Workspace workspace = workspace(5L);
        Team team = team(8L, workspace);
        Board board = board(1L, workspace);
        board.setName("Roadmap");
        board.setPosition(3L);
        board.setTeam(team);
        workspace.getBoards().add(board);
        team.getBoards().add(board);
        when(boardRepo.findById(1L)).thenReturn(Optional.of(board));

        BoardResponse response = service.deleteBoard(1L);

        verify(access).requireCanDeleteBoard(board);
        verify(events).publishEvent(com.collabKanban.Kanban.Access.AccessChangedEvent.everyone());
        verify(boardRepo).delete(board);
        verify(boardRepo).flush();
        assertFalse(workspace.getBoards().contains(board));
        assertFalse(team.getBoards().contains(board));
        assertSame(workspace, board.getWorkspace());
        assertEquals(1L, response.getBoardId());
        assertEquals("Roadmap", response.getName());
        assertEquals(8L, response.getTeamId());
        assertEquals(3L, response.getPosition());
    }

    @Test
    void deleteBoardsOfATeamSkipsTheAccessCheck() {
        Workspace workspace = workspace(5L);
        Team team = team(8L, workspace);
        Board board = board(1L, workspace);
        board.setTeam(team);
        workspace.getBoards().add(board);
        team.getBoards().add(board);

        service.deleteBoardUnchecked(board);

        verify(boardRepo).delete(board);
        assertTrue(workspace.getBoards().isEmpty());
        assertTrue(team.getBoards().isEmpty());
        verifyNoInteractions(access);
    }

    private static Team teamOf(int size, Workspace workspace) {
        Team team = team(8L, workspace);
        for (int i = 0; i < size; i++) {
            TeamMembers member = new TeamMembers();
            member.setTeams(team);
            team.getTeamMembers().add(member);
        }
        return team;
    }

    @Test
    void toResponseCarriesKanbanLimitsFromTeamSize() {
        Workspace workspace = workspace(5L);
        Board board = board(1L, workspace);
        board.setTeam(teamOf(4, workspace));
        board.setKanbanMode(true);

        BoardResponse response = service.toResponse(board, false, null);

        assertTrue(response.isKanbanMode());
        assertEquals(4, response.getTeamSize());
        assertEquals(4, response.getTodoLimit());
        assertEquals(2, response.getInProgressLimit());
    }

    @Test
    void responseCarriesTheViewersFlags() {
        Workspace workspace = workspace(5L);
        Board board = board(1L, workspace);
        board.setTeam(teamOf(1, workspace));

        BoardResponse viewer = service.toResponse(board, false, TeamRole.VIEWER);
        assertEquals(TeamRole.VIEWER, viewer.getMyRole());
        assertFalse(viewer.getIsManager());
        assertFalse(viewer.getCanEdit());
        assertFalse(viewer.getCanManage());

        BoardResponse member = service.toResponse(board, false, TeamRole.MEMBER);
        assertTrue(member.getCanEdit());
        assertFalse(member.getCanManage());

        BoardResponse manager = service.toResponse(board, true, null);
        assertNull(manager.getMyRole());
        assertTrue(manager.getIsManager());
        assertTrue(manager.getCanEdit());
        assertTrue(manager.getCanManage());
    }

    @Test
    void findBoardsComputesTheViewersFlagsThroughThePolicy() {
        Workspace workspace = workspace(5L);
        Board board = board(1L, workspace);
        Team team = team(8L, workspace);
        board.setTeam(team);
        Users viewer = user(7L);
        when(boardRepo.findById(1L)).thenReturn(Optional.of(board));
        when(access.currentUser()).thenReturn(viewer);
        when(policy.isManager(viewer, workspace)).thenReturn(false);
        when(policy.teamRole(viewer, team)).thenReturn(TeamRole.MEMBER);

        BoardResponse response = service.findBoards(1L);

        assertEquals(TeamRole.MEMBER, response.getMyRole());
        assertTrue(response.getCanEdit());
        assertFalse(response.getCanManage());
    }

    @Test
    void kanbanModeIsOffWhenNeverSetAndOddTeamsRoundHalfUp() {
        Workspace workspace = workspace(5L);
        Board board = board(1L, workspace);
        board.setTeam(teamOf(3, workspace));

        BoardResponse response = service.toResponse(board, false, null);

        assertFalse(response.isKanbanMode());
        assertEquals(3, response.getTodoLimit());
        assertEquals(2, response.getInProgressLimit());
        assertEquals(1, KanbanRules.inProgressLimit(1));
        assertEquals(0, KanbanRules.inProgressLimit(0));
    }

    @Test
    void setKanbanModeRequiresEditorSavesAndBroadcasts() {
        Board board = board(1L, workspace(5L));
        when(boardRepo.findById(1L)).thenReturn(Optional.of(board));
        when(boardRepo.save(board)).thenReturn(board);
        KanbanModeReq req = new KanbanModeReq();
        req.setEnabled(true);

        BoardResponse response = service.setKanbanMode(1L, req);

        verify(access).requireBoardEditor(board);
        assertTrue(board.isKanbanModeOn());
        assertTrue(response.isKanbanMode());
        verify(events).publishEvent(new BoardChangedEvent(1L, "kanban-mode"));
    }

    @Test
    void setKanbanModeRejectsMissingFlag() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.setKanbanMode(1L, new KanbanModeReq()));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verifyNoInteractions(boardRepo, access);
    }

    @Test
    void setKanbanModePropagatesEditorDenial() {
        Board board = board(1L, workspace(5L));
        when(boardRepo.findById(1L)).thenReturn(Optional.of(board));
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN)).when(access).requireBoardEditor(board);
        KanbanModeReq req = new KanbanModeReq();
        req.setEnabled(true);

        assertThrows(ResponseStatusException.class, () -> service.setKanbanMode(1L, req));

        verify(boardRepo, never()).save(any());
        verifyNoInteractions(events);
    }
}
