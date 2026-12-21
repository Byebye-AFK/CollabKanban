package com.collabKanban.Kanban.Access;

import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.Workspace;
import com.collabKanban.Kanban.WorkSpace.WorkspaceMemberRepo;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** One test group per row of the permission table in Access/README.md. */
class AccessPolicyTest {

    private WorkspaceMemberRepo workspaceMemberRepo;
    private TeamMemberRepo teamMemberRepo;
    private AccessPolicy policy;

    private Users user;
    private Workspace workspace;
    private Workspace otherWorkspace;
    private Board board;
    private Team team;

    @BeforeEach
    void setUp() {
        workspaceMemberRepo = mock(WorkspaceMemberRepo.class);
        teamMemberRepo = mock(TeamMemberRepo.class);
        policy = new AccessPolicy(workspaceMemberRepo, teamMemberRepo);

        user = new Users();
        user.setUserId(1L);
        workspace = new Workspace();
        workspace.setWorkspaceId(10L);
        otherWorkspace = new Workspace();
        otherWorkspace.setWorkspaceId(11L);
        team = new Team();
        team.setTeamId(5L);
        team.setName("Core");
        team.setWorkspaces(workspace);
        board = new Board();
        board.setBoardId(100L);
        board.setWorkspace(workspace);
        board.setTeam(team);
    }

    private void manager() {
        when(workspaceMemberRepo.existsByUserAndWorkspace(user, workspace)).thenReturn(true);
    }

    private void onTeam(TeamRole role) {
        when(teamMemberRepo.findRole(user, team)).thenReturn(role);
    }

    // ── helpers: isManager / teamRole / isWorkspaceMember ────────
    @Test
    void isManager_trueOnlyWithAManagerRow() {
        assertThat(policy.isManager(user, workspace)).isFalse();
        manager();
        assertThat(policy.isManager(user, workspace)).isTrue();
    }

    @Test
    void managerOfAnotherWorkspaceIsNotAManagerHere() {
        when(workspaceMemberRepo.existsByUserAndWorkspace(user, otherWorkspace)).thenReturn(true);
        assertThat(policy.isManager(user, workspace)).isFalse();
        assertThat(policy.canReadBoard(user, board)).isFalse();
        assertThat(policy.canEditBoard(user, board)).isFalse();
        assertThat(policy.canManageTeam(user, team)).isFalse();
        assertThat(policy.canCreateBoardIn(user, team)).isFalse();
        assertThat(policy.canCreateTeam(user, workspace)).isFalse();
        assertThat(policy.canDeleteTeam(user, team)).isFalse();
        assertThat(policy.canManageWorkspace(user, workspace)).isFalse();
    }

    @Test
    void teamRole_returnsStoredRoleOrNull() {
        assertThat(policy.teamRole(user, team)).isNull();
        onTeam(TeamRole.VIEWER);
        assertThat(policy.teamRole(user, team)).isEqualTo(TeamRole.VIEWER);
    }

    @Test
    void isWorkspaceMember_usesTheDerivedQuery() {
        assertThat(policy.isWorkspaceMember(user, workspace)).isFalse();
        when(workspaceMemberRepo.isWorkspaceMember(user, workspace)).thenReturn(true);
        assertThat(policy.isWorkspaceMember(user, workspace)).isTrue();
    }

    // ── read a board ─────────────────────────────────────────────
    @Test
    void canReadBoard_managerOfItsWorkspace() {
        manager();
        assertThat(policy.canReadBoard(user, board)).isTrue();
    }

    @ParameterizedTest
    @EnumSource(TeamRole.class)
    void canReadBoard_anyRoleOnTheBoardsTeam(TeamRole role) {
        onTeam(role);
        assertThat(policy.canReadBoard(user, board)).isTrue();
    }

    @Test
    void canReadBoard_falseForSomeoneInTheWorkspaceButNotOnTheTeam() {
        when(workspaceMemberRepo.isWorkspaceMember(user, workspace)).thenReturn(true);
        assertThat(policy.canReadBoard(user, board)).isFalse();
    }

    @Test
    void canReadBoard_falseForNullInputs() {
        assertThat(policy.canReadBoard(null, board)).isFalse();
        assertThat(policy.canReadBoard(user, null)).isFalse();
        assertThat(policy.canReadBoard(user, new Board())).isFalse();
    }

    // ── edit a board ─────────────────────────────────────────────
    @Test
    void canEditBoard_manager() {
        manager();
        assertThat(policy.canEditBoard(user, board)).isTrue();
    }

    @ParameterizedTest
    @EnumSource(value = TeamRole.class, names = {"TEAM_LEADER", "MEMBER"})
    void canEditBoard_leaderAndMemberOfTheTeam(TeamRole role) {
        onTeam(role);
        assertThat(policy.canEditBoard(user, board)).isTrue();
    }

    @Test
    void canEditBoard_viewerCannot() {
        onTeam(TeamRole.VIEWER);
        assertThat(policy.canEditBoard(user, board)).isFalse();
    }

    @Test
    void canEditBoard_nonMemberAndNullsCannot() {
        assertThat(policy.canEditBoard(user, board)).isFalse();
        assertThat(policy.canEditBoard(null, board)).isFalse();
        assertThat(policy.canEditBoard(user, null)).isFalse();
    }

    // ── manage a team / create a board in it ─────────────────────
    @Test
    void canManageTeam_managerAndTeamLeaderOnly() {
        assertThat(policy.canManageTeam(user, team)).isFalse();
        onTeam(TeamRole.MEMBER);
        assertThat(policy.canManageTeam(user, team)).isFalse();
        onTeam(TeamRole.VIEWER);
        assertThat(policy.canManageTeam(user, team)).isFalse();
        onTeam(TeamRole.TEAM_LEADER);
        assertThat(policy.canManageTeam(user, team)).isTrue();
    }

    @Test
    void canManageTeam_manager() {
        manager();
        assertThat(policy.canManageTeam(user, team)).isTrue();
    }

    @Test
    void canCreateBoardIn_managerAndTeamLeaderOnly() {
        assertThat(policy.canCreateBoardIn(user, team)).isFalse();
        onTeam(TeamRole.MEMBER);
        assertThat(policy.canCreateBoardIn(user, team)).isFalse();
        onTeam(TeamRole.VIEWER);
        assertThat(policy.canCreateBoardIn(user, team)).isFalse();
        onTeam(TeamRole.TEAM_LEADER);
        assertThat(policy.canCreateBoardIn(user, team)).isTrue();
    }

    @Test
    void canCreateBoardIn_manager() {
        manager();
        assertThat(policy.canCreateBoardIn(user, team)).isTrue();
    }

    @Test
    void canDeleteBoard_followsManageTeam() {
        assertThat(policy.canDeleteBoard(user, board)).isFalse();
        onTeam(TeamRole.MEMBER);
        assertThat(policy.canDeleteBoard(user, board)).isFalse();
        onTeam(TeamRole.TEAM_LEADER);
        assertThat(policy.canDeleteBoard(user, board)).isTrue();
        assertThat(policy.canDeleteBoard(user, null)).isFalse();
    }

    // ── workspace level ──────────────────────────────────────────
    @Test
    void canCreateTeam_andNewTeamBoards_managerOnly() {
        assertThat(policy.canCreateTeam(user, workspace)).isFalse();
        onTeam(TeamRole.TEAM_LEADER);
        assertThat(policy.canCreateTeam(user, workspace)).isFalse();
        manager();
        assertThat(policy.canCreateTeam(user, workspace)).isTrue();
    }

    @Test
    void canDeleteTeam_managerOnly_teamLeaderCannot() {
        onTeam(TeamRole.TEAM_LEADER);
        assertThat(policy.canDeleteTeam(user, team)).isFalse();
        manager();
        assertThat(policy.canDeleteTeam(user, team)).isTrue();
    }

    @Test
    void canManageWorkspace_managerOnly() {
        assertThat(policy.canManageWorkspace(user, workspace)).isFalse();
        manager();
        assertThat(policy.canManageWorkspace(user, workspace)).isTrue();
        assertThat(policy.canManageWorkspace(null, workspace)).isFalse();
        assertThat(policy.canManageWorkspace(user, null)).isFalse();
    }

    @Test
    void canDeleteWorkspace_theOwner() {
        workspace.setOwner(user);
        assertThat(policy.canDeleteWorkspace(user, workspace)).isTrue();
    }

    @Test
    void canDeleteWorkspace_anotherManagerCannotWhileAnOwnerExists() {
        Users owner = new Users();
        owner.setUserId(2L);
        workspace.setOwner(owner);
        manager();
        assertThat(policy.canDeleteWorkspace(user, workspace)).isFalse();
    }

    @Test
    void canDeleteWorkspace_anyManagerWhenOwnerIsGone() {
        assertThat(policy.canDeleteWorkspace(user, workspace)).isFalse();
        manager();
        assertThat(policy.canDeleteWorkspace(user, workspace)).isTrue();
        assertThat(policy.canDeleteWorkspace(null, workspace)).isFalse();
    }

    @Test
    void isOwner_comparesIds() {
        assertThat(policy.isOwner(user, workspace)).isFalse();
        workspace.setOwner(user);
        assertThat(policy.isOwner(user, workspace)).isTrue();
        assertThat(policy.isOwner(null, workspace)).isFalse();
    }

    // ── pure helpers used for listings ───────────────────────────
    @Test
    void pureHelpers_matchTheTable() {
        assertThat(AccessPolicy.canRead(false, null)).isFalse();
        assertThat(AccessPolicy.canRead(true, null)).isTrue();
        assertThat(AccessPolicy.canRead(false, TeamRole.VIEWER)).isTrue();
        assertThat(AccessPolicy.canEdit(false, TeamRole.VIEWER)).isFalse();
        assertThat(AccessPolicy.canEdit(false, TeamRole.MEMBER)).isTrue();
        assertThat(AccessPolicy.canEdit(true, null)).isTrue();
        assertThat(AccessPolicy.canManage(false, TeamRole.MEMBER)).isFalse();
        assertThat(AccessPolicy.canManage(false, TeamRole.TEAM_LEADER)).isTrue();
        assertThat(AccessPolicy.canManage(true, null)).isTrue();
    }
}
