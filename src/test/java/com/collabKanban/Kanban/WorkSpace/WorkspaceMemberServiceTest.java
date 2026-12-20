package com.collabKanban.Kanban.WorkSpace;

import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Access.LeadershipService;
import com.collabKanban.Kanban.Response.UserResponse;
import com.collabKanban.Kanban.UserSpace.UserRepo;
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
class WorkspaceMemberServiceTest {

    @Mock WorkspaceMemberRepo workspaceMemberRepo;
    @Mock WorkspaceRepo workspaceRepo;
    @Mock UserRepo userRepo;
    @Mock WorkspaceAccess access;
    @Mock AccessPolicy policy;
    @Mock LeadershipService leadership;
    @Mock org.springframework.context.ApplicationEventPublisher events;

    WorkspaceMemberService service;
    Workspace workspace;
    Users target;

    @BeforeEach
    void setUp() {
        service = new WorkspaceMemberService(workspaceMemberRepo, userRepo, workspaceRepo, access, policy, leadership, events);
        workspace = new Workspace();
        workspace.setWorkspaceId(1L);
        target = new Users();
        target.setUserId(9L);
        target.setName("Grace");
    }

    private void found() {
        when(workspaceRepo.findById(1L)).thenReturn(Optional.of(workspace));
        when(userRepo.findById(9L)).thenReturn(Optional.of(target));
    }

    private void caller() {
        Users caller = new Users();
        caller.setUserId(7L);
        when(access.currentUser()).thenReturn(caller);
    }

    @Test
    void managerPromotesSomeoneAlreadyInTheWorkspace() {
        found();
        caller();
        when(policy.isWorkspaceMember(target, workspace)).thenReturn(true);
        when(workspaceMemberRepo.findManagers(workspace)).thenReturn(List.of(target));

        List<UserResponse> managers = service.addManager(1L, 9L);

        verify(access).requireManager(workspace);
        verify(events).publishEvent(new com.collabKanban.Kanban.Access.AccessChangedEvent(9L));
        ArgumentCaptor<WorkspaceMembers> saved = ArgumentCaptor.forClass(WorkspaceMembers.class);
        verify(workspaceMemberRepo).save(saved.capture());
        assertEquals(WorkspaceRole.MANAGER, saved.getValue().getRole());
        assertSame(target, saved.getValue().getUser());
        assertEquals(1, managers.size());
        assertEquals(9L, managers.get(0).getUserId());
    }

    @Test
    void addRefusesSomeoneOutsideTheWorkspace() {
        found();
        when(policy.isWorkspaceMember(target, workspace)).thenReturn(false);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.addManager(1L, 9L));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        assertEquals("That person is not in this workspace", ex.getReason());
        verify(workspaceMemberRepo, never()).save(any());
    }

    @Test
    void addRefusesAnExistingManager() {
        found();
        when(policy.isWorkspaceMember(target, workspace)).thenReturn(true);
        when(workspaceMemberRepo.existsByUserAndWorkspace(target, workspace)).thenReturn(true);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.addManager(1L, 9L));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(workspaceMemberRepo, never()).save(any());
    }

    @Test
    void nonManagerCannotAdd() {
        when(workspaceRepo.findById(1L)).thenReturn(Optional.of(workspace));
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Only workspace managers can do that"))
                .when(access).requireManager(workspace);

        assertEquals(HttpStatus.FORBIDDEN,
                assertThrows(ResponseStatusException.class, () -> service.addManager(1L, 9L)).getStatusCode());
        verifyNoInteractions(userRepo);
        verify(workspaceMemberRepo, never()).save(any());
    }

    @Test
    void addNeedsBothIdsAndKnownRecords() {
        assertEquals(HttpStatus.BAD_REQUEST,
                assertThrows(ResponseStatusException.class, () -> service.addManager(1L, null)).getStatusCode());
        when(workspaceRepo.findById(1L)).thenReturn(Optional.empty());
        assertEquals(HttpStatus.NOT_FOUND,
                assertThrows(ResponseStatusException.class, () -> service.addManager(1L, 9L)).getStatusCode());
        when(workspaceRepo.findById(1L)).thenReturn(Optional.of(workspace));
        when(userRepo.findById(9L)).thenReturn(Optional.empty());
        // An unknown id looks exactly like "not in this workspace" (no existence disclosure).
        ResponseStatusException unknown = assertThrows(ResponseStatusException.class, () -> service.addManager(1L, 9L));
        assertEquals(HttpStatus.BAD_REQUEST, unknown.getStatusCode());
        assertEquals("That person is not in this workspace", unknown.getReason());
    }

    @Test
    void removeRunsTheGuardBeforeDeletingTheRow() {
        found();
        caller();
        WorkspaceMembers row = new WorkspaceMembers();
        row.setWorkspacMemberId(3L);
        row.setUser(target);
        workspace.getMembers().add(row);
        when(workspaceMemberRepo.findByUserAndWorkspace(target, workspace)).thenReturn(Optional.of(row));
        when(workspaceMemberRepo.findManagers(workspace)).thenReturn(List.of());

        service.removeManager(1L, 9L);

        verify(access).requireManager(workspace);
        InOrder order = inOrder(leadership, workspaceMemberRepo);
        order.verify(leadership).guardManagerRemoval(workspace, target);
        order.verify(workspaceMemberRepo).delete(row);
        assertTrue(workspace.getMembers().isEmpty());
    }

    @Test
    void removeStopsWhenTheGuardRefuses_ownerOrLastManager() {
        found();
        WorkspaceMembers row = new WorkspaceMembers();
        when(workspaceMemberRepo.findByUserAndWorkspace(target, workspace)).thenReturn(Optional.of(row));
        doThrow(new ResponseStatusException(HttpStatus.CONFLICT, "The workspace owner cannot be removed."))
                .when(leadership).guardManagerRemoval(workspace, target);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.removeManager(1L, 9L));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(workspaceMemberRepo, never()).delete(any());
    }

    @Test
    void removeSomeoneWhoIsNotAManagerIs404() {
        found();
        when(workspaceMemberRepo.findByUserAndWorkspace(target, workspace)).thenReturn(Optional.empty());

        assertEquals(HttpStatus.NOT_FOUND,
                assertThrows(ResponseStatusException.class, () -> service.removeManager(1L, 9L)).getStatusCode());
        verifyNoInteractions(leadership);
    }

    @Test
    void nonManagerCannotRemove() {
        when(workspaceRepo.findById(1L)).thenReturn(Optional.of(workspace));
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "no")).when(access).requireManager(workspace);

        assertEquals(HttpStatus.FORBIDDEN,
                assertThrows(ResponseStatusException.class, () -> service.removeManager(1L, 9L)).getStatusCode());
        verifyNoInteractions(leadership);
    }
}
