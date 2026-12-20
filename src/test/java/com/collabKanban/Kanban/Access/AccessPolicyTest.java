package com.collabKanban.Kanban.Access;

import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.Role;
import com.collabKanban.Kanban.WorkSpace.Workspace;
import com.collabKanban.Kanban.WorkSpace.WorkspaceMemberRepo;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AccessPolicyTest {

    private WorkspaceMemberRepo workspaceMemberRepo;
    private TeamMemberRepo teamMemberRepo;
    private AccessPolicy policy;

    private Users user;
    private Workspace workspace;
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
        board = new Board();
        board.setBoardId(100L);
        board.setWorkspace(workspace);
        team = new Team();
        team.setTeamId(5L);
        team.setName("Core");
    }

    private void roleIs(Role role) {
        when(workspaceMemberRepo.getRoleOfMember(user, workspace)).thenReturn(role);
    }

    @Test
    void roleIn_returnsStoredRole() {
        roleIs(Role.ADMIN);
        assertThat(policy.roleIn(user, workspace)).isEqualTo(Role.ADMIN);
    }

    @Test
    void roleIn_nullForNonMemberOrNullArguments() {
        assertThat(policy.roleIn(user, workspace)).isNull();
        assertThat(policy.roleIn(null, workspace)).isNull();
        assertThat(policy.roleIn(user, null)).isNull();
    }

    @ParameterizedTest
    @EnumSource(Role.class)
    void canReadBoard_anyRole(Role role) {
        roleIs(role);
        assertThat(policy.canReadBoard(user, board)).isTrue();
    }

    @Test
    void canReadBoard_falseForNonMemberNullBoardOrNullWorkspace() {
        assertThat(policy.canReadBoard(user, board)).isFalse();
        assertThat(policy.canReadBoard(user, null)).isFalse();
        assertThat(policy.canReadBoard(null, board)).isFalse();
        board.setWorkspace(null);
        assertThat(policy.canReadBoard(user, board)).isFalse();
    }

    @ParameterizedTest
    @EnumSource(value = Role.class, names = {"OWNER", "ADMIN", "MEMBER"})
    void canEditBoard_editorsOnPlainBoard(Role role) {
        roleIs(role);
        assertThat(policy.canEditBoard(user, board)).isTrue();
    }

    @Test
    void canEditBoard_viewerAndNonMemberCannot() {
        roleIs(Role.VIEWER);
        assertThat(policy.canEditBoard(user, board)).isFalse();
        roleIs(null);
        assertThat(policy.canEditBoard(user, board)).isFalse();
        assertThat(policy.canEditBoard(user, null)).isFalse();
    }

    @ParameterizedTest
    @EnumSource(value = Role.class, names = {"OWNER", "ADMIN"})
    void canEditBoard_managersBypassTeamMembership(Role role) {
        board.setTeam(team);
        roleIs(role);
        assertThat(policy.canEditBoard(user, board)).isTrue();
    }

    @Test
    void canEditBoard_memberMustBeOnTeamOfTeamBoard() {
        board.setTeam(team);
        roleIs(Role.MEMBER);
        assertThat(policy.canEditBoard(user, board)).isFalse();
        when(teamMemberRepo.existsByMembersAndTeams(user, team)).thenReturn(true);
        assertThat(policy.canEditBoard(user, board)).isTrue();
    }

    @Test
    void canEditBoard_viewerOnTeamBoardCannotEvenIfOnTeam() {
        board.setTeam(team);
        roleIs(Role.VIEWER);
        when(teamMemberRepo.existsByMembersAndTeams(user, team)).thenReturn(true);
        assertThat(policy.canEditBoard(user, board)).isFalse();
    }

    @ParameterizedTest
    @EnumSource(Role.class)
    void canManageWorkspace_onlyOwnerAndAdmin(Role role) {
        roleIs(role);
        assertThat(policy.canManageWorkspace(user, workspace))
                .isEqualTo(role == Role.OWNER || role == Role.ADMIN);
    }

    @Test
    void canManageWorkspace_falseForNonMemberOrNulls() {
        assertThat(policy.canManageWorkspace(user, workspace)).isFalse();
        assertThat(policy.canManageWorkspace(user, null)).isFalse();
        assertThat(policy.canManageWorkspace(null, workspace)).isFalse();
    }
}
