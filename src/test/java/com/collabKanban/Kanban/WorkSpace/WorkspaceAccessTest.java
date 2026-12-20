package com.collabKanban.Kanban.WorkSpace;

import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.authentication.DetailsOfUser;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Status codes and messages only; the rules themselves are tested in AccessPolicyTest. */
class WorkspaceAccessTest {

    AccessPolicy policy;
    WorkspaceAccess access;
    Users user;
    Workspace workspace;
    Team team;
    Board board;

    @BeforeEach
    void setUp() {
        policy = mock(AccessPolicy.class);
        access = new WorkspaceAccess(policy);
        user = new Users();
        user.setUserId(1L);
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(new DetailsOfUser(user), null, List.of()));
        workspace = new Workspace();
        team = new Team();
        team.setName("Core");
        board = new Board();
        board.setTeam(team);
        board.setWorkspace(workspace);
    }

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    private static ResponseStatusException thrown(Runnable r) {
        return assertThrows(ResponseStatusException.class, r::run);
    }

    @Test
    void noSignedInUserIs401() {
        SecurityContextHolder.clearContext();
        assertThat(thrown(() -> access.currentUser()).getStatusCode().value()).isEqualTo(401);
    }

    @Test
    void missingObjectsAre404() {
        assertThat(thrown(() -> access.requireBoardReader(null)).getStatusCode().value()).isEqualTo(404);
        assertThat(thrown(() -> access.requireManager(null)).getStatusCode().value()).isEqualTo(404);
        assertThat(thrown(() -> access.requireCanManageTeam(null)).getStatusCode().value()).isEqualTo(404);
    }

    @Test
    void deniedActionsAre403WithPlainEnglishMessages() {
        ResponseStatusException create = thrown(() -> access.requireCanCreateBoardIn(team));
        assertThat(create.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(create.getReason()).isEqualTo("Only this team's Team Leaders can create boards in it");

        assertThat(thrown(() -> access.requireCanCreateBoardWithNewTeam(workspace)).getReason())
                .isEqualTo("Only workspace managers can create a board with a new team");
        assertThat(thrown(() -> access.requireCanDeleteWorkspace(workspace)).getReason())
                .isEqualTo("Only the workspace owner can delete it");
    }

    @Test
    void aBoardTheCallerCannotReadIsA404InEveryPath_neverRevealingItExists() {
        for (Runnable path : List.<Runnable>of(
                () -> access.requireBoardReader(board),
                () -> access.requireBoardEditor(board),
                () -> access.requireCanDeleteBoard(board))) {
            ResponseStatusException ex = thrown(path);
            assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
            assertThat(ex.getReason()).isEqualTo("Board not found");
        }
    }

    @Test
    void aReaderWhoCannotEditGets403WithoutTheTeamName() {
        when(policy.canReadBoard(user, board)).thenReturn(true);

        ResponseStatusException ex = thrown(() -> access.requireBoardEditor(board));

        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(ex.getReason()).isEqualTo("You can view this board but not change it.");
        assertThat(ex.getReason()).doesNotContain("Core");
        assertThat(thrown(() -> access.requireCanDeleteBoard(board)).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void allowedActionsPassThrough() {
        when(policy.canCreateBoardIn(user, team)).thenReturn(true);
        when(policy.canReadBoard(user, board)).thenReturn(true);
        when(policy.canEditBoard(user, board)).thenReturn(true);
        when(policy.canDeleteWorkspace(user, workspace)).thenReturn(true);
        access.requireCanCreateBoardIn(team);
        access.requireBoardEditor(board);
        access.requireCanDeleteWorkspace(workspace);
    }
}
