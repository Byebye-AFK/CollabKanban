package com.collabKanban.Kanban.Team;

import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Boards.BoardService;
import com.collabKanban.Kanban.DTO.CreateTeamReq;
import com.collabKanban.Kanban.Response.TeamResponse;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.Workspace;
import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
import com.collabKanban.Kanban.WorkSpace.WorkspaceRepo;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class TeamServiceTest {

    @Mock TeamRepo repo;
    @Mock TeamMemberRepo teamMemberRepo;
    @Mock WorkspaceRepo workspaceRepo;
    @Mock WorkspaceAccess access;
    @Mock BoardService boardService;
    @Mock org.springframework.context.ApplicationEventPublisher events;

    TeamService service;
    Workspace workspace;
    Users manager;

    @BeforeEach
    void setUp() {
        service = new TeamService(repo, workspaceRepo, teamMemberRepo, access, boardService, events);
        workspace = new Workspace();
        workspace.setWorkspaceId(1L);
        manager = new Users();
        manager.setUserId(7L);
    }

    private static CreateTeamReq req(String name, Long workspaceId) {
        CreateTeamReq req = new CreateTeamReq();
        req.setTeamName(name);
        req.setWorkSpaceId(workspaceId);
        return req;
    }

    @Test
    void managerCreatesATeamAndBecomesItsLeader() {
        when(workspaceRepo.findById(1L)).thenReturn(Optional.of(workspace));
        when(access.currentUser()).thenReturn(manager);
        when(repo.save(any(Team.class))).thenAnswer(inv -> {
            Team t = inv.getArgument(0);
            t.setTeamId(5L);
            return t;
        });

        TeamResponse res = service.createTeam(req(" Platform ", 1L));

        verify(access).requireCanCreateTeam(workspace);
        ArgumentCaptor<TeamMembers> member = ArgumentCaptor.forClass(TeamMembers.class);
        verify(teamMemberRepo).save(member.capture());
        assertSame(manager, member.getValue().getMembers());
        assertSame(manager, member.getValue().getAddedBy());
        assertEquals(TeamRole.TEAM_LEADER, member.getValue().getRole());
        assertNotNull(member.getValue().getAddedAt());
        assertEquals(5L, member.getValue().getTeams().getTeamId());
        assertEquals(5L, res.getTeamId());
        assertEquals("Platform", res.getTeamName());
        assertEquals(1, res.getCount());
        assertEquals(TeamRole.TEAM_LEADER, res.getMyRole());
        assertEquals(1, res.getMembers().size());
        assertTrue(res.getCapabilities().getCanDelete());
    }

    @Test
    void nonManagerCannotCreateATeam() {
        when(workspaceRepo.findById(1L)).thenReturn(Optional.of(workspace));
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Only workspace managers can create a team"))
                .when(access).requireCanCreateTeam(workspace);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.createTeam(req("Platform", 1L)));

        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        verify(repo, never()).save(any());
        verify(teamMemberRepo, never()).save(any());
    }

    @Test
    void blankNameGets400() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.createTeam(req("  ", 1L)));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verifyNoInteractions(workspaceRepo, repo, access);
    }

    @Test
    void missingWorkspaceGets404() {
        when(workspaceRepo.findById(1L)).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.createTeam(req("Platform", 1L)));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }

    // ── delete ───────────────────────────────────────────────────
    private Team teamWithBoard() {
        Team team = new Team();
        team.setTeamId(5L);
        team.setName("Platform");
        team.setWorkspaces(workspace);
        workspace.getTeamsBworkspace().add(team);
        Board board = new Board();
        board.setBoardId(100L);
        board.setTeam(team);
        board.setWorkspace(workspace);
        team.getBoards().add(board);
        return team;
    }

    @Test
    void deleteWithTheExactNameRemovesBoardsThenTheTeam() {
        Team team = teamWithBoard();
        Board board = team.getBoards().get(0);
        when(repo.findById(5L)).thenReturn(Optional.of(team));
        when(repo.lockTeam(5L)).thenReturn(Optional.of(team));
        when(access.currentUser()).thenReturn(manager);

        TeamResponse res = service.deleteTeam(5L, "Platform");

        InOrder order = inOrder(access, repo, boardService);
        order.verify(access).requireCanDeleteTeam(team);
        order.verify(repo).lockTeam(5L);
        verify(events).publishEvent(com.collabKanban.Kanban.Access.AccessChangedEvent.everyone());
        order.verify(boardService).deleteBoardUnchecked(board);
        order.verify(repo).delete(team);
        assertTrue(workspace.getTeamsBworkspace().isEmpty());
        assertEquals(5L, res.getTeamId());
        assertEquals("Platform", res.getTeamName());
    }

    @Test
    void deleteWithAWrongNameIs400AndDeletesNothing() {
        Team team = teamWithBoard();
        when(repo.findById(5L)).thenReturn(Optional.of(team));

        for (String wrong : new String[]{"platform", "Platform ", "", null}) {
            ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                    () -> service.deleteTeam(5L, wrong));
            assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
            assertEquals("Type the team name to confirm", ex.getReason());
        }

        verifyNoInteractions(boardService);
        verify(repo, never()).delete(any());
    }

    @Test
    void deleteByANonManagerIs403BeforeTheNameIsEvenChecked() {
        Team team = teamWithBoard();
        when(repo.findById(5L)).thenReturn(Optional.of(team));
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Only workspace managers can delete a team"))
                .when(access).requireCanDeleteTeam(team);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.deleteTeam(5L, "Platform"));

        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        verifyNoInteractions(boardService);
        verify(repo, never()).delete(any());
    }

    @Test
    void deleteUnknownTeamIs404() {
        when(repo.findById(5L)).thenReturn(Optional.empty());

        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.deleteTeam(5L, "x")).getStatusCode());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.deleteTeam(null, "x")).getStatusCode());
    }
}
