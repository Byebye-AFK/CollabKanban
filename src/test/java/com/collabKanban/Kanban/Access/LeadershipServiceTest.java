package com.collabKanban.Kanban.Access;

import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.Team.TeamRepo;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.Workspace;
import com.collabKanban.Kanban.WorkSpace.WorkspaceMemberRepo;
import com.collabKanban.Kanban.WorkSpace.WorkspaceRepo;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class LeadershipServiceTest {

    @Mock TeamRepo teamRepo;
    @Mock TeamMemberRepo teamMemberRepo;
    @Mock WorkspaceRepo workspaceRepo;
    @Mock WorkspaceMemberRepo workspaceMemberRepo;

    LeadershipService service;
    Users user;
    Team team;
    Workspace workspace;

    @BeforeEach
    void setUp() {
        service = new LeadershipService(teamRepo, teamMemberRepo, workspaceRepo, workspaceMemberRepo);
        user = new Users();
        user.setUserId(1L);
        team = new Team();
        team.setTeamId(5L);
        team.setName("Core");
        workspace = new Workspace();
        workspace.setWorkspaceId(10L);
        workspace.setName("Acme");
    }

    private void teamLockable(Team t) {
        when(teamRepo.lockTeam(t.getTeamId())).thenReturn(Optional.of(t));
    }

    // ── team leaders ─────────────────────────────────────────────
    @Test
    void lastLeader_cannotBeDemotedRemovedOrLeave() {
        teamLockable(team);
        when(teamMemberRepo.findRole(user, team)).thenReturn(TeamRole.TEAM_LEADER);
        when(teamMemberRepo.countByTeamsAndRole(team, TeamRole.TEAM_LEADER)).thenReturn(1L);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.guardLeaderLoss(team, user));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        assertEquals("A team needs at least one Team Leader. Make someone else Team Leader first.", ex.getReason());
    }

    @Test
    void leaderWithAnotherLeaderRemaining_isAllowed() {
        teamLockable(team);
        when(teamMemberRepo.findRole(user, team)).thenReturn(TeamRole.TEAM_LEADER);
        when(teamMemberRepo.countByTeamsAndRole(team, TeamRole.TEAM_LEADER)).thenReturn(2L);

        assertDoesNotThrow(() -> service.guardLeaderLoss(team, user));
    }

    @Test
    void lockIsTakenBeforeTheRecount() {
        teamLockable(team);
        when(teamMemberRepo.findRole(user, team)).thenReturn(TeamRole.TEAM_LEADER);
        when(teamMemberRepo.countByTeamsAndRole(team, TeamRole.TEAM_LEADER)).thenReturn(2L);

        service.guardLeaderLoss(team, user);

        InOrder order = inOrder(teamRepo, teamMemberRepo);
        order.verify(teamRepo).lockTeam(5L);
        order.verify(teamMemberRepo).countByTeamsAndRole(team, TeamRole.TEAM_LEADER);
    }

    @Test
    void nonLeaderChange_neverCountsLeaders() {
        teamLockable(team);
        when(teamMemberRepo.findRole(user, team)).thenReturn(TeamRole.MEMBER);

        assertDoesNotThrow(() -> service.guardLeaderLoss(team, user));

        verify(teamMemberRepo, never()).countByTeamsAndRole(team, TeamRole.TEAM_LEADER);
    }

    @Test
    void missingTeamRow_is404() {
        when(teamRepo.lockTeam(5L)).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.guardLeaderLoss(team, user));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }

    // ── managers ─────────────────────────────────────────────────
    @Test
    void lastManager_cannotBeRemoved() {
        when(workspaceRepo.lockWorkspace(10L)).thenReturn(Optional.of(workspace));
        when(workspaceRepo.findOwnerId(10L)).thenReturn(Optional.empty());
        when(workspaceMemberRepo.countByWorkspace(workspace)).thenReturn(1L);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.guardManagerRemoval(workspace, user));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        assertEquals("A workspace needs at least one manager.", ex.getReason());
    }

    @Test
    void ownerCannotBeRemovedEvenWithOtherManagers() {
        // The entity says nobody owns it (stale); the row says this user does. The row wins.
        when(workspaceRepo.lockWorkspace(10L)).thenReturn(Optional.of(workspace));
        when(workspaceRepo.findOwnerId(10L)).thenReturn(Optional.of(1L));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.guardManagerRemoval(workspace, user));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        assertEquals("The workspace owner cannot be removed.", ex.getReason());
    }

    @Test
    void nonOwnerManagerWithAnotherManager_canBeRemoved() {
        when(workspaceRepo.lockWorkspace(10L)).thenReturn(Optional.of(workspace));
        when(workspaceRepo.findOwnerId(10L)).thenReturn(Optional.of(2L));
        when(workspaceMemberRepo.countByWorkspace(workspace)).thenReturn(2L);

        assertDoesNotThrow(() -> service.guardManagerRemoval(workspace, user));
    }

    // ── account deletion ─────────────────────────────────────────
    @Test
    void accountDeletion_refusedWhenSoleLeaderOrSoleManager() {
        Team second = new Team();
        second.setTeamId(6L);
        second.setName("Ops");
        when(teamMemberRepo.findTeamsLedBy(user)).thenReturn(List.of(team, second));
        teamLockable(team);
        teamLockable(second);
        when(teamMemberRepo.countByTeamsAndRole(team, TeamRole.TEAM_LEADER)).thenReturn(1L);
        when(teamMemberRepo.countByTeamsAndRole(second, TeamRole.TEAM_LEADER)).thenReturn(1L);
        when(teamMemberRepo.countByTeams(team)).thenReturn(3L);
        when(teamMemberRepo.countByTeams(second)).thenReturn(2L);
        when(workspaceMemberRepo.findWorkspacesManagedBy(user)).thenReturn(List.of(workspace));
        when(workspaceRepo.lockWorkspace(10L)).thenReturn(Optional.of(workspace));
        when(workspaceMemberRepo.countByWorkspace(workspace)).thenReturn(1L);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.guardAccountDeletion(user));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        assertEquals("You are the only Team Leader of: Core, Ops. You are the only manager of: Acme. "
                + "Hand over before deleting your account.", ex.getReason());
    }

    @Test
    void accountDeletion_messageForTeamsOnlyMatchesSpec() {
        when(teamMemberRepo.findTeamsLedBy(user)).thenReturn(List.of(team));
        teamLockable(team);
        when(teamMemberRepo.countByTeamsAndRole(team, TeamRole.TEAM_LEADER)).thenReturn(1L);
        when(teamMemberRepo.countByTeams(team)).thenReturn(2L);
        when(workspaceMemberRepo.findWorkspacesManagedBy(user)).thenReturn(List.of());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.guardAccountDeletion(user));

        assertEquals("You are the only Team Leader of: Core. Hand over before deleting your account.", ex.getReason());
    }

    @Test
    void accountDeletion_allowedWhenOthersRemain_andLocksInIdOrder() {
        Team second = new Team();
        second.setTeamId(6L);
        second.setName("Ops");
        when(teamMemberRepo.findTeamsLedBy(user)).thenReturn(List.of(team, second));
        teamLockable(team);
        teamLockable(second);
        when(teamMemberRepo.countByTeamsAndRole(team, TeamRole.TEAM_LEADER)).thenReturn(2L);
        when(teamMemberRepo.countByTeamsAndRole(second, TeamRole.TEAM_LEADER)).thenReturn(3L);
        when(workspaceMemberRepo.findWorkspacesManagedBy(user)).thenReturn(List.of(workspace));
        when(workspaceRepo.lockWorkspace(10L)).thenReturn(Optional.of(workspace));
        when(workspaceMemberRepo.countByWorkspace(workspace)).thenReturn(2L);

        assertDoesNotThrow(() -> service.guardAccountDeletion(user));

        InOrder order = inOrder(teamRepo, workspaceRepo);
        order.verify(teamRepo).lockTeam(5L);
        order.verify(teamRepo).lockTeam(6L);
        order.verify(workspaceRepo).lockWorkspace(10L);
    }

    @Test
    void accountDeletion_allowedForSomeoneWhoLeadsNothing() {
        when(teamMemberRepo.findTeamsLedBy(user)).thenReturn(List.of());
        when(workspaceMemberRepo.findWorkspacesManagedBy(user)).thenReturn(List.of());

        assertDoesNotThrow(() -> service.guardAccountDeletion(user));
    }

    @Test
    void soleLeaderWhoIsTheOnlyMemberOfABoardlessTeam_theTeamIsDeletedInsteadOfRefusing() {
        when(teamMemberRepo.findTeamsLedBy(user)).thenReturn(List.of(team));
        teamLockable(team);
        when(teamMemberRepo.countByTeamsAndRole(team, TeamRole.TEAM_LEADER)).thenReturn(1L);
        when(teamMemberRepo.countByTeams(team)).thenReturn(1L);
        when(workspaceMemberRepo.findWorkspacesManagedBy(user)).thenReturn(List.of());

        assertEquals(List.of(5L), service.guardAccountDeletion(user));
    }

    @Test
    void soleLeaderOfATeamWithBoardsOrOtherMembersIsStillRefused() {
        Team withBoard = new Team();
        withBoard.setTeamId(8L);
        withBoard.setName("Busy");
        withBoard.getBoards().add(new com.collabKanban.Kanban.Boards.Board());
        when(teamMemberRepo.findTeamsLedBy(user)).thenReturn(List.of(withBoard));
        teamLockable(withBoard);
        when(teamMemberRepo.countByTeamsAndRole(withBoard, TeamRole.TEAM_LEADER)).thenReturn(1L);
        when(teamMemberRepo.countByTeams(withBoard)).thenReturn(1L);
        when(workspaceMemberRepo.findWorkspacesManagedBy(user)).thenReturn(List.of());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.guardAccountDeletion(user));

        assertEquals("You are the only Team Leader of: Busy. Hand over before deleting your account.", ex.getReason());
    }
}
