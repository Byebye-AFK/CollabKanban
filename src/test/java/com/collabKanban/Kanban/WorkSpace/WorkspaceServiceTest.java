package com.collabKanban.Kanban.WorkSpace;

import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Boards.BoardService;
import com.collabKanban.Kanban.DTO.CreateWorkspaceReq;
import com.collabKanban.Kanban.Response.BoardResponse;
import com.collabKanban.Kanban.Response.WorkSpaceResponse;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMembers;
import com.collabKanban.Kanban.Team.TeamRepo;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.UserSpace.Users;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class WorkspaceServiceTest {

    @Mock com.collabKanban.Kanban.Invite.JoinRequestRepo joinRequestRepo;
    @Mock WorkspaceRepo workspaceRepo;
    @Mock WorkspaceMemberRepo workspaceMemberRepo;
    @Mock BoardService boardService;
    @Mock TeamRepo teamRepo;
    @Mock WorkspaceAccess access;
    @Mock org.springframework.context.ApplicationEventPublisher events;

    WorkspaceService service;
    Users caller;

    @BeforeEach
    void setUp() {
        service = new WorkspaceService(workspaceRepo, workspaceMemberRepo, boardService, teamRepo, access, events, joinRequestRepo, java.time.Clock.systemUTC());
        caller = new Users();
        caller.setUserId(7L);
        caller.setName("Ada");
    }

    private static CreateWorkspaceReq req(String name) {
        CreateWorkspaceReq req = new CreateWorkspaceReq();
        req.setName(name);
        return req;
    }

    @Test
    void createWorkspaceMakesTheCreatorItsManagerAndOwner() {
        when(access.currentUser()).thenReturn(caller);
        when(workspaceRepo.save(any(Workspace.class))).thenAnswer(inv -> {
            Workspace w = inv.getArgument(0);
            w.setWorkspaceId(42L);
            return w;
        });

        WorkSpaceResponse res = service.createWorkspace(req("  Product  "));

        ArgumentCaptor<WorkspaceMembers> member = ArgumentCaptor.forClass(WorkspaceMembers.class);
        verify(workspaceMemberRepo).save(member.capture());
        assertSame(caller, member.getValue().getUser());
        assertEquals(WorkspaceRole.MANAGER, member.getValue().getRole());
        assertEquals(42L, member.getValue().getWorkspace().getWorkspaceId());
        ArgumentCaptor<Workspace> saved = ArgumentCaptor.forClass(Workspace.class);
        verify(workspaceRepo).save(saved.capture());
        assertSame(caller, saved.getValue().getOwner());

        assertEquals(42L, res.getWorkSpaceId());
        assertEquals("Product", res.getName());
        assertTrue(res.getIsManager());
        assertTrue(res.getIsOwner());
        assertTrue(res.getCapabilities().getCanDeleteWorkspace());
        assertEquals(7L, res.getMe().getUserId());
        assertEquals(List.of(), res.getBoards());
        assertEquals(List.of(), res.getTeams());
        assertEquals(1, res.getMembers().size());
        assertEquals(1, res.getManagers().size());
    }

    @Test
    void createWorkspaceRejectsABlankName() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.createWorkspace(req("   ")));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verifyNoInteractions(workspaceRepo, workspaceMemberRepo);
    }

    @Test
    void getMyWorkspacesFailsWith401WhenTheCallerIsUnknown() {
        when(access.currentUser()).thenThrow(new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Please sign in again"));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.getMyWorkspaces());

        assertEquals(HttpStatus.UNAUTHORIZED, ex.getStatusCode());
        verifyNoInteractions(workspaceMemberRepo);
    }

    @Test
    void deleteWorkspaceReturns404WhenItIsMissing() {
        when(workspaceRepo.findById(5L)).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.deleteWorkspace(5L));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
        assertEquals("Workspace not found", ex.getReason());
        verifyNoInteractions(access, boardService, teamRepo);
    }

    @Test
    void deleteWorkspaceReturns404ForANullId() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.deleteWorkspace(null));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
        verifyNoInteractions(workspaceRepo, access, boardService, teamRepo);
    }

    @Test
    void deleteWorkspaceRejectsAnyoneWhoCannotDeleteIt() {
        Workspace workspace = workspaceWithChildren();
        when(workspaceRepo.findById(5L)).thenReturn(Optional.of(workspace));
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the workspace owner can delete it"))
                .when(access).requireCanDeleteWorkspace(workspace);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.deleteWorkspace(5L));

        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        verify(boardService, never()).deleteBoardUnchecked(any());
        verify(teamRepo, never()).delete(any());
        verify(workspaceRepo, never()).delete(any());
    }

    @Test
    void deleteWorkspaceRemovesBoardsBeforeTeamsThenMemberships() {
        Workspace workspace = workspaceWithChildren();
        Board board = workspace.getBoards().get(0);
        Team team = workspace.getTeamsBworkspace().get(0);
        WorkspaceMembers membership = workspace.getMembers().get(0);
        when(workspaceRepo.findById(5L)).thenReturn(Optional.of(workspace));
        when(access.currentUser()).thenReturn(caller);
        workspace.setOwner(caller);
        when(workspaceMemberRepo.findManagers(workspace)).thenReturn(List.of(caller));
        when(boardService.toResponse(board, true, null)).thenReturn(new BoardResponse());

        WorkSpaceResponse response = service.deleteWorkspace(5L);

        assertEquals(5L, response.getWorkSpaceId());
        assertEquals("Product", response.getName());
        assertTrue(response.getIsOwner());

        InOrder order = inOrder(boardService, teamRepo, workspaceMemberRepo, workspaceRepo);
        order.verify(boardService).deleteBoardUnchecked(board);
        order.verify(teamRepo).delete(team);
        order.verify(teamRepo).flush();
        order.verify(workspaceMemberRepo).delete(membership);
        order.verify(workspaceMemberRepo).flush();
        order.verify(workspaceRepo).delete(workspace);
        verify(access).requireCanDeleteWorkspace(workspace);
        verify(events).publishEvent(com.collabKanban.Kanban.Access.AccessChangedEvent.everyone());
        assertTrue(workspace.getBoards().isEmpty());
        assertTrue(workspace.getTeamsBworkspace().isEmpty());
        assertTrue(workspace.getMembers().isEmpty());
        assertTrue(team.getBoards().isEmpty());
    }

    // ── Listing: what each kind of caller sees ───────────────────
    private Users person(long id, String name) {
        Users u = new Users();
        u.setUserId(id);
        u.setName(name);
        u.setEmail(name.toLowerCase() + "@example.com");
        return u;
    }

    private static TeamMembers row(Team team, Users user, TeamRole role) {
        TeamMembers m = new TeamMembers();
        m.setTeamMemberId(user.getUserId());
        m.setMembers(user);
        m.setTeams(team);
        m.setRole(role);
        team.getTeamMembers().add(m);
        return m;
    }

    /** Workspace 5 with two teams, each with one board. */
    private Workspace twoTeams(Users leaderA, Users memberB) {
        Workspace workspace = new Workspace();
        workspace.setWorkspaceId(5L);
        workspace.setName("Product");
        for (long i = 1; i <= 2; i++) {
            Team team = new Team();
            team.setTeamId(i);
            team.setName("Team " + i);
            team.setWorkspaces(workspace);
            Board board = new Board();
            board.setBoardId(i * 10);
            board.setName("Board " + i);
            board.setWorkspace(workspace);
            board.setTeam(team);
            team.getBoards().add(board);
            workspace.getTeamsBworkspace().add(team);
            workspace.getBoards().add(board);
        }
        row(workspace.getTeamsBworkspace().get(0), leaderA, TeamRole.TEAM_LEADER);
        row(workspace.getTeamsBworkspace().get(1), memberB, TeamRole.MEMBER);
        return workspace;
    }

    @Test
    void aManagerSeesEveryTeamAndBoardWithFullCapabilities() {
        Users leaderA = person(1L, "Ada");
        Users memberB = person(2L, "Bea");
        Workspace workspace = twoTeams(leaderA, memberB);
        when(access.currentUser()).thenReturn(caller);
        when(workspaceMemberRepo.findWorkspacesOf(caller)).thenReturn(List.of(workspace));
        workspace.setOwner(leaderA);   // someone else owns it: the caller is a manager but may not delete
        when(workspaceMemberRepo.findManagers(workspace)).thenReturn(List.of(caller));
        when(workspaceMemberRepo.findEveryoneIn(workspace)).thenReturn(List.of(caller, leaderA, memberB));
        when(boardService.toResponse(any(Board.class), eq(true), any())).thenReturn(new BoardResponse());

        WorkSpaceResponse res = service.getMyWorkspaces().get(0);

        assertTrue(res.getIsManager());
        assertFalse(res.getIsOwner());
        assertEquals(7L, res.getMe().getUserId());
        assertTrue(res.getCapabilities().getCanManageWorkspace());
        assertFalse(res.getCapabilities().getCanDeleteWorkspace());
        assertTrue(res.getCapabilities().getCanCreateTeam());
        assertTrue(res.getCapabilities().getCanCreateBoardWithNewTeam());
        assertEquals(2, res.getTeams().size());
        assertNull(res.getTeams().get(0).getMyRole());
        assertTrue(res.getTeams().get(0).getCapabilities().getCanDelete());
        assertEquals(2, res.getBoards().size());
        assertEquals(3, res.getMembers().size());
        assertEquals(1, res.getManagers().size());
    }

    @Test
    void aTeamMemberSeesOnlyTheirTeamAndItsBoards_withoutManagerCapabilities() {
        Users leaderA = person(1L, "Ada");
        Workspace workspace = twoTeams(leaderA, caller);
        when(access.currentUser()).thenReturn(caller);
        when(workspaceMemberRepo.findWorkspacesOf(caller)).thenReturn(List.of(workspace));
        when(workspaceMemberRepo.findManagers(workspace)).thenReturn(List.of(leaderA));
        when(boardService.toResponse(any(Board.class), eq(false), eq(TeamRole.MEMBER))).thenReturn(new BoardResponse());

        WorkSpaceResponse res = service.getMyWorkspaces().get(0);

        assertFalse(res.getIsManager());
        assertFalse(res.getCapabilities().getCanCreateTeam());
        assertFalse(res.getCapabilities().getCanCreateBoardWithNewTeam());
        assertEquals(1, res.getTeams().size());
        assertEquals(2L, res.getTeams().get(0).getTeamId());
        assertEquals(TeamRole.MEMBER, res.getTeams().get(0).getMyRole());
        assertFalse(res.getTeams().get(0).getCapabilities().getCanManageTeam());
        assertFalse(res.getTeams().get(0).getCapabilities().getCanCreateBoard());
        assertFalse(res.getTeams().get(0).getCapabilities().getCanDelete());
        assertEquals(1, res.getBoards().size());
        verify(boardService, never()).toResponse(any(Board.class), eq(false), eq(TeamRole.TEAM_LEADER));

        // S1: a plain member sees only the people of their own teams, and managers without email addresses.
        assertEquals(List.of(7L), res.getMembers().stream().map(u -> u.getUserId()).toList());
        assertEquals(1, res.getManagers().size());
        assertEquals(1L, res.getManagers().get(0).getUserId());
        assertEquals("Ada", res.getManagers().get(0).getUserName());
        assertNull(res.getManagers().get(0).getUserEmail());
        verify(workspaceMemberRepo, never()).findEveryoneIn(any());
    }

    @Test
    void aTeamLeaderCanManageAndCreateBoardsButNotDeleteTheirTeam() {
        Users memberB = person(2L, "Bea");
        Workspace workspace = twoTeams(caller, memberB);
        when(access.currentUser()).thenReturn(caller);
        when(workspaceMemberRepo.findWorkspacesOf(caller)).thenReturn(List.of(workspace));
        when(workspaceMemberRepo.findManagers(workspace)).thenReturn(List.of(memberB));
        when(workspaceMemberRepo.findEveryoneIn(workspace)).thenReturn(List.of(caller, memberB));
        when(boardService.toResponse(any(Board.class), eq(false), eq(TeamRole.TEAM_LEADER))).thenReturn(new BoardResponse());

        WorkSpaceResponse res = service.getMyWorkspaces().get(0);

        // S1: a Team Leader runs the "add from workspace" picker, so they keep the full lists with emails.
        assertEquals(2, res.getMembers().size());
        assertEquals("bea@example.com", res.getManagers().get(0).getUserEmail());

        assertEquals(1, res.getTeams().size());
        assertTrue(res.getTeams().get(0).getCapabilities().getCanManageTeam());
        assertTrue(res.getTeams().get(0).getCapabilities().getCanCreateBoard());
        assertFalse(res.getTeams().get(0).getCapabilities().getCanDelete());
        assertEquals("TEAM_LEADER", res.getTeams().get(0).getMembers().get(0).getRole().name());
    }

    private Workspace workspaceWithChildren() {
        Workspace workspace = new Workspace();
        workspace.setWorkspaceId(5L);
        workspace.setName("Product");

        Board board = new Board();
        board.setBoardId(10L);
        board.setName("Roadmap");
        board.setWorkspace(workspace);

        Team team = new Team();
        team.setTeamId(3L);
        team.setName("Design");
        team.setWorkspaces(workspace);
        team.getBoards().add(board);
        board.setTeam(team);

        Users member = new Users();
        member.setUserId(8L);
        member.setName("Bea");
        member.setEmail("bea@example.com");
        WorkspaceMembers membership = new WorkspaceMembers();
        membership.setUser(member);
        membership.setWorkspace(workspace);
        membership.setRole(WorkspaceRole.MANAGER);

        workspace.getBoards().add(board);
        workspace.getTeamsBworkspace().add(team);
        workspace.getMembers().add(membership);
        return workspace;
    }
}
