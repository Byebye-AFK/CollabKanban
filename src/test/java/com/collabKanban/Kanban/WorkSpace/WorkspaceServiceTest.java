package com.collabKanban.Kanban.WorkSpace;

import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Boards.BoardService;
import com.collabKanban.Kanban.DTO.CreateWorkspaceReq;
import com.collabKanban.Kanban.Response.BoardResponse;
import com.collabKanban.Kanban.Response.WorkSpaceResponse;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamRepo;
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

    @Mock WorkspaceRepo workspaceRepo;
    @Mock WorkspaceMemberRepo workspaceMemberRepo;
    @Mock BoardService boardService;
    @Mock TeamRepo teamRepo;
    @Mock WorkspaceAccess access;

    WorkspaceService service;
    Users caller;

    @BeforeEach
    void setUp() {
        service = new WorkspaceService(workspaceRepo, workspaceMemberRepo, boardService, teamRepo, access);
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
    void createWorkspaceMakesTheCreatorItsOwner() {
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
        assertEquals(Role.OWNER, member.getValue().getRole());
        assertEquals(42L, member.getValue().getWorkspace().getWorkspaceId());

        assertEquals(42L, res.getWorkSpaceId());
        assertEquals("Product", res.getName());
        assertEquals(Role.OWNER, res.getRole());
        assertEquals(List.of(), res.getBoards());
        assertEquals(List.of(), res.getTeams());
        assertEquals(List.of(), res.getMembers());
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
    void deleteWorkspaceRejectsAnyoneWhoIsNotTheOwner() {
        Workspace workspace = workspaceWithChildren();
        when(workspaceRepo.findById(5L)).thenReturn(Optional.of(workspace));
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Your role in this workspace cannot do that"))
                .when(access).requireRole(workspace, WorkspaceAccess.OWNERS);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.deleteWorkspace(5L));

        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        verify(boardService, never()).deleteBoard(any());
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
        when(workspaceMemberRepo.getRoleOfMember(caller, workspace)).thenReturn(Role.OWNER);
        when(workspaceMemberRepo.findMembersnWorkspaceExceptUser(workspace, caller)).thenReturn(List.of());
        when(boardService.toResponse(board)).thenReturn(new BoardResponse());

        WorkSpaceResponse response = service.deleteWorkspace(5L);

        assertEquals(5L, response.getWorkSpaceId());
        assertEquals("Product", response.getName());
        assertEquals(Role.OWNER, response.getRole());

        InOrder order = inOrder(boardService, teamRepo, workspaceMemberRepo, workspaceRepo);
        order.verify(boardService).deleteBoard(10L);
        order.verify(teamRepo).delete(team);
        order.verify(teamRepo).flush();
        order.verify(workspaceMemberRepo).delete(membership);
        order.verify(workspaceMemberRepo).flush();
        order.verify(workspaceRepo).delete(workspace);
        verify(access).requireRole(workspace, WorkspaceAccess.OWNERS);
        assertTrue(workspace.getBoards().isEmpty());
        assertTrue(workspace.getTeamsBworkspace().isEmpty());
        assertTrue(workspace.getMembers().isEmpty());
        assertTrue(team.getBoards().isEmpty());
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
        membership.setRole(Role.MEMBER);

        workspace.getBoards().add(board);
        workspace.getTeamsBworkspace().add(team);
        workspace.getMembers().add(membership);
        return workspace;
    }
}
