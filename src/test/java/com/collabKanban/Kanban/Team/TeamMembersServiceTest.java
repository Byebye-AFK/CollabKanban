package com.collabKanban.Kanban.Team;

import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Access.LeadershipService;
import com.collabKanban.Kanban.DTO.TeamMemberCreateReq;
import com.collabKanban.Kanban.Response.TeamMemberRes;
import com.collabKanban.Kanban.Response.TeamResponse;
import com.collabKanban.Kanban.UserSpace.UserRepo;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.Workspace;
import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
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
class TeamMembersServiceTest {

    @Mock TeamMemberRepo repo;
    @Mock TeamRepo teamRepo;
    @Mock UserRepo userRepo;
    @Mock AccessPolicy policy;
    @Mock WorkspaceAccess access;
    @Mock LeadershipService leadership;
    @Mock com.collabKanban.Kanban.Invite.BoardInviteRepo inviteRepo;
    @Mock com.collabKanban.Kanban.Invite.JoinRequestRepo joinRequestRepo;
    @Mock org.springframework.context.ApplicationEventPublisher events;

    TeamMembersService service;
    Workspace workspace;
    Team team;
    Users user;
    Users caller;

    @BeforeEach
    void setUp() {
        service = new TeamMembersService(repo, teamRepo, userRepo, policy, access, leadership, events, inviteRepo, joinRequestRepo);
        workspace = new Workspace();
        workspace.setWorkspaceId(1L);
        team = new Team();
        team.setTeamId(5L);
        team.setName("Platform");
        team.setCount(3);
        team.setWorkspaces(workspace);
        user = new Users();
        user.setUserId(9L);
        user.setName("Grace");
        caller = new Users();
        caller.setUserId(7L);
        caller.setName("Ada");
    }

    private static TeamMemberCreateReq req(Long userId, Long teamId, TeamRole role) {
        TeamMemberCreateReq req = new TeamMemberCreateReq();
        req.setUserId(userId);
        req.setTeamId(teamId);
        req.setRole(role);
        return req;
    }

    private void found() {
        when(teamRepo.findByteamId(5L)).thenReturn(team);
        when(userRepo.findByuserId(9L)).thenReturn(user);
    }

    // ── add ──────────────────────────────────────────────────────
    @Test
    void addDefaultsToMemberRecordsWhoAddedAndRecountsTheTeam() {
        found();
        when(access.currentUser()).thenReturn(caller);
        when(policy.isWorkspaceMember(user, workspace)).thenReturn(true);
        when(teamRepo.lockTeam(5L)).thenReturn(Optional.of(team));
        when(repo.existsByMembersAndTeams(user, team)).thenReturn(false);

        TeamMemberRes res = service.addMembers(req(9L, 5L, null));

        InOrder lockOrder = inOrder(access, teamRepo, repo);
        lockOrder.verify(access).requireCanManageTeam(team);
        lockOrder.verify(teamRepo).lockTeam(5L);
        lockOrder.verify(repo).save(any(TeamMembers.class));
        lockOrder.verify(teamRepo).recount(5L);
        ArgumentCaptor<TeamMembers> saved = ArgumentCaptor.forClass(TeamMembers.class);
        verify(repo).save(saved.capture());
        assertEquals(TeamRole.MEMBER, saved.getValue().getRole());
        assertSame(caller, saved.getValue().getAddedBy());
        assertNotNull(saved.getValue().getAddedAt());
        assertSame(user, saved.getValue().getMembers());
        verify(teamRepo, never()).save(any());
        verify(events).publishEvent(new com.collabKanban.Kanban.Access.AccessChangedEvent(9L));
        assertEquals(9L, res.getUserId());
        assertEquals(5L, res.getTeamId());
    }

    @Test
    void addKeepsTheRequestedRole() {
        found();
        when(access.currentUser()).thenReturn(caller);
        when(teamRepo.lockTeam(5L)).thenReturn(Optional.of(team));
        when(policy.isWorkspaceMember(user, workspace)).thenReturn(true);

        service.addMembers(req(9L, 5L, TeamRole.VIEWER));

        ArgumentCaptor<TeamMembers> saved = ArgumentCaptor.forClass(TeamMembers.class);
        verify(repo).save(saved.capture());
        assertEquals(TeamRole.VIEWER, saved.getValue().getRole());
    }

    @Test
    void addRequiresManagerOrLeader_noWritesWhenRefused() {
        when(teamRepo.findByteamId(5L)).thenReturn(team);
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "no"))
                .when(access).requireCanManageTeam(team);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.addMembers(req(9L, 5L, null)));

        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        verify(repo, never()).save(any());
    }

    @Test
    void addRequiresThePersonToBeInTheWorkspace() {
        found();
        when(teamRepo.lockTeam(5L)).thenReturn(Optional.of(team));
        when(policy.isWorkspaceMember(user, workspace)).thenReturn(false);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.addMembers(req(9L, 5L, null)));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        assertEquals("That person is not in this workspace", ex.getReason());
        verify(repo, never()).save(any());
    }

    @Test
    void addDoesNotRevealWhetherAnIdExists_unknownUserGetsTheSame400() {
        when(teamRepo.findByteamId(5L)).thenReturn(team);
        when(teamRepo.lockTeam(5L)).thenReturn(Optional.of(team));
        when(userRepo.findByuserId(9L)).thenReturn(null);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.addMembers(req(9L, 5L, null)));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        assertEquals("That person is not in this workspace", ex.getReason());
    }

    @Test
    void permissionIsCheckedBeforeTheTargetIsLookedUp() {
        when(teamRepo.findByteamId(5L)).thenReturn(team);
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "no")).when(access).requireCanManageTeam(team);

        assertThrows(ResponseStatusException.class, () -> service.addMembers(req(9L, 5L, null)));

        verifyNoInteractions(userRepo);
        verify(teamRepo, never()).lockTeam(any());
    }

    @Test
    void addRefusesSomeoneAlreadyOnTheTeam() {
        found();
        when(teamRepo.lockTeam(5L)).thenReturn(Optional.of(team));
        when(policy.isWorkspaceMember(user, workspace)).thenReturn(true);
        when(repo.existsByMembersAndTeams(user, team)).thenReturn(true);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.addMembers(req(9L, 5L, null)));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(repo, never()).save(any());
    }

    @Test
    void addNeedsBothIds() {
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> service.addMembers(req(null, 5L, null))).getStatusCode());
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> service.addMembers(null)).getStatusCode());
    }

    @Test
    void addUnknownTeamIs404() {
        when(teamRepo.findByteamId(5L)).thenReturn(null);
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.addMembers(req(9L, 5L, null))).getStatusCode());
    }

    // ── remove / leave ───────────────────────────────────────────
    @Test
    void managerOrLeaderRemovesSomeone_afterTheLeaderGuard() {
        found();
        when(access.currentUser()).thenReturn(caller);
        when(teamRepo.lockTeam(5L)).thenReturn(Optional.of(team));
        when(repo.existsByMembersAndTeams(user, team)).thenReturn(true);

        TeamMemberRes res = service.removeMembers(req(9L, 5L, null));

        verify(access).requireCanManageTeam(team);
        InOrder order = inOrder(teamRepo, leadership);
        order.verify(teamRepo).lockTeam(5L);
        order.verify(leadership).guardLeaderLoss(team, user);
        order.verify(teamRepo).deleteByUserandTeam(user, team);
        order.verify(teamRepo).recount(5L);
        verify(teamRepo, never()).save(any());
        verify(events).publishEvent(new com.collabKanban.Kanban.Access.AccessChangedEvent(9L));
        assertEquals(9L, res.getUserId());
        assertEquals(5L, res.getTeamId());
    }

    @Test
    void leavingYourselfNeedsNoManagerRights_butStillHitsTheLeaderGuard() {
        when(teamRepo.findByteamId(5L)).thenReturn(team);
        when(access.currentUser()).thenReturn(user);
        when(teamRepo.lockTeam(5L)).thenReturn(Optional.of(team));
        when(repo.existsByMembersAndTeams(user, team)).thenReturn(true);

        service.removeMembers(req(9L, 5L, null));

        verify(access, never()).requireCanManageTeam(any());
        verify(leadership).guardLeaderLoss(team, user);
        verify(teamRepo).deleteByUserandTeam(user, team);
    }

    @Test
    void lastLeaderCannotLeave_nothingIsDeleted() {
        when(teamRepo.findByteamId(5L)).thenReturn(team);
        when(access.currentUser()).thenReturn(user);
        when(teamRepo.lockTeam(5L)).thenReturn(Optional.of(team));
        when(repo.existsByMembersAndTeams(user, team)).thenReturn(true);
        doThrow(new ResponseStatusException(HttpStatus.CONFLICT, "A team needs at least one Team Leader. Make someone else Team Leader first."))
                .when(leadership).guardLeaderLoss(team, user);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.removeMembers(req(9L, 5L, null)));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(teamRepo, never()).deleteByUserandTeam(any(), any());
    }

    @Test
    void removingSomeoneNotOnTheTeamIs404() {
        found();
        when(access.currentUser()).thenReturn(caller);
        when(teamRepo.lockTeam(5L)).thenReturn(Optional.of(team));
        when(repo.existsByMembersAndTeams(user, team)).thenReturn(false);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.removeMembers(req(9L, 5L, null)));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }

    @Test
    void anotherMemberCannotRemoveSomeone() {
        when(teamRepo.findByteamId(5L)).thenReturn(team);
        when(access.currentUser()).thenReturn(caller);
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "no"))
                .when(access).requireCanManageTeam(team);

        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                () -> service.removeMembers(req(9L, 5L, null))).getStatusCode());
        verifyNoInteractions(userRepo);
        verify(teamRepo, never()).deleteByUserandTeam(any(), any());
    }

    // ── change role ──────────────────────────────────────────────
    @Test
    void changeRoleDemotesAfterTheGuardAndReturnsTheTeam() {
        found();
        TeamMembers row = new TeamMembers();
        row.setMembers(user);
        row.setTeams(team);
        row.setRole(TeamRole.TEAM_LEADER);
        team.getTeamMembers().add(row);
        when(access.currentUser()).thenReturn(caller);
        when(teamRepo.lockTeam(5L)).thenReturn(Optional.of(team));
        when(repo.findByMembersAndTeams(user, team)).thenReturn(Optional.of(row));
        when(policy.isManager(caller, workspace)).thenReturn(true);

        TeamResponse res = service.changeRole(5L, 9L, TeamRole.MEMBER);

        verify(access).requireCanManageTeam(team);
        InOrder order = inOrder(teamRepo, leadership, repo);
        order.verify(teamRepo).lockTeam(5L);
        order.verify(leadership).guardLeaderLoss(team, user);
        order.verify(repo).save(row);
        verify(events).publishEvent(new com.collabKanban.Kanban.Access.AccessChangedEvent(9L));
        assertEquals(TeamRole.MEMBER, row.getRole());
        assertEquals(5L, res.getTeamId());
        assertEquals(TeamRole.MEMBER, res.getMembers().get(0).getRole());
        assertTrue(res.getCapabilities().getCanDelete());
    }

    @Test
    void promotingToLeaderSkipsTheGuard() {
        found();
        TeamMembers row = new TeamMembers();
        row.setMembers(user);
        row.setTeams(team);
        row.setRole(TeamRole.MEMBER);
        when(access.currentUser()).thenReturn(caller);
        when(teamRepo.lockTeam(5L)).thenReturn(Optional.of(team));
        when(repo.findByMembersAndTeams(user, team)).thenReturn(Optional.of(row));

        service.changeRole(5L, 9L, TeamRole.TEAM_LEADER);

        verifyNoInteractions(leadership);
        assertEquals(TeamRole.TEAM_LEADER, row.getRole());
    }

    @Test
    void lastLeaderCannotBeDemoted() {
        found();
        TeamMembers row = new TeamMembers();
        row.setRole(TeamRole.TEAM_LEADER);
        when(access.currentUser()).thenReturn(caller);
        when(teamRepo.lockTeam(5L)).thenReturn(Optional.of(team));
        when(repo.findByMembersAndTeams(user, team)).thenReturn(Optional.of(row));
        doThrow(new ResponseStatusException(HttpStatus.CONFLICT, "x")).when(leadership).guardLeaderLoss(team, user);

        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
                () -> service.changeRole(5L, 9L, TeamRole.VIEWER)).getStatusCode());
        assertEquals(TeamRole.TEAM_LEADER, row.getRole());
        verify(repo, never()).save(any());
    }

    @Test
    void changeRoleNeedsARoleAndAnExistingMember() {
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> service.changeRole(5L, 9L, null)).getStatusCode());

        found();
        when(teamRepo.lockTeam(5L)).thenReturn(Optional.of(team));
        when(repo.findByMembersAndTeams(user, team)).thenReturn(Optional.empty());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.changeRole(5L, 9L, TeamRole.MEMBER)).getStatusCode());
    }

    @Test
    void changeRoleRequiresManagerOrLeader() {
        when(teamRepo.findByteamId(5L)).thenReturn(team);
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "no")).when(access).requireCanManageTeam(team);

        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                () -> service.changeRole(5L, 9L, TeamRole.MEMBER)).getStatusCode());
        verifyNoInteractions(leadership);
    }
}
