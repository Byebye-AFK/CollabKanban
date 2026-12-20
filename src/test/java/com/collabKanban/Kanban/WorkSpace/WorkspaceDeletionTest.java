package com.collabKanban.Kanban.WorkSpace;

import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Boards.BoardRepo;
import com.collabKanban.Kanban.Boards.BoardService;
import com.collabKanban.Kanban.Boards.Colum;
import com.collabKanban.Kanban.Boards.ColumRepo;
import com.collabKanban.Kanban.Boards.ColumService;
import com.collabKanban.Kanban.Card.Card;
import com.collabKanban.Kanban.Card.CardRepo;
import com.collabKanban.Kanban.DTO.CreateColumReq;
import com.collabKanban.Kanban.Response.ColumResponse;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.Team.TeamMembers;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.Team.TeamRepo;
import com.collabKanban.Kanban.UserSpace.UserRepo;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.authentication.DetailsOfUser;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Runs against Postgres. The service unit tests mock the repositories, so
 * they cannot show that the delete order actually satisfies the foreign keys
 * or that the board lock keeps concurrent column positions unique.
 */
@SpringBootTest
class WorkspaceDeletionTest {

    @Autowired WorkspaceService workspaceService;
    @Autowired BoardService boardService;
    @Autowired ColumService columService;
    @Autowired UserRepo userRepo;
    @Autowired WorkspaceRepo workspaceRepo;
    @Autowired WorkspaceMemberRepo workspaceMemberRepo;
    @Autowired TeamRepo teamRepo;
    @Autowired TeamMemberRepo teamMemberRepo;
    @Autowired BoardRepo boardRepo;
    @Autowired ColumRepo columRepo;
    @Autowired CardRepo cardRepo;
    @Autowired PlatformTransactionManager transactions;

    @AfterEach
    void clearSecurity() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void ownerDeleteRemovesBoardsTeamsCardsAndMemberships() {
        Fixture fixture = seed();
        signIn(fixture.owner());

        workspaceService.deleteWorkspace(fixture.workspaceId());

        assertFalse(workspaceRepo.existsById(fixture.workspaceId()));
        assertFalse(boardRepo.existsById(fixture.boardId()));
        assertFalse(columRepo.existsById(fixture.columnId()));
        assertFalse(cardRepo.existsById(fixture.cardId()));
        assertFalse(teamRepo.existsById(fixture.teamId()));
        assertTrue(teamMemberRepo.findByteams(team(fixture.teamId())).isEmpty());
        assertTrue(userRepo.existsById(fixture.owner().getUserId()));
        assertTrue(userRepo.existsById(fixture.other().getUserId()));
    }

    @Test
    void teamMemberCannotDeleteTheWorkspace() {
        Fixture fixture = seed();
        signIn(fixture.other());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> workspaceService.deleteWorkspace(fixture.workspaceId()));

        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        assertTrue(workspaceRepo.existsById(fixture.workspaceId()));
        assertTrue(boardRepo.existsById(fixture.boardId()));
        cleanup(fixture);
    }

    @Test
    void deleteBoardLeavesTheWorkspaceAndTeam() {
        Fixture fixture = seed();
        signIn(fixture.owner());

        boardService.deleteBoard(fixture.boardId());

        assertFalse(boardRepo.existsById(fixture.boardId()));
        assertFalse(columRepo.existsById(fixture.columnId()));
        assertFalse(cardRepo.existsById(fixture.cardId()));
        assertTrue(workspaceRepo.existsById(fixture.workspaceId()));
        assertTrue(teamRepo.existsById(fixture.teamId()));
        cleanup(fixture);
    }

    @Test
    void concurrentColumnCreatesDoNotShareAPosition() throws Exception {
        Fixture fixture = seed();
        signIn(fixture.owner());
        int writers = 8;
        ExecutorService pool = Executors.newFixedThreadPool(writers);
        CountDownLatch ready = new CountDownLatch(writers);
        CountDownLatch go = new CountDownLatch(1);
        try {
            List<Future<ColumResponse>> futures = new ArrayList<>();
            for (int i = 0; i < writers; i++) {
                int n = i;
                futures.add(pool.submit(() -> {
                    signIn(fixture.owner());
                    ready.countDown();
                    assertTrue(go.await(10, TimeUnit.SECONDS));
                    CreateColumReq req = new CreateColumReq();
                    req.setName("Column " + n);
                    req.setType(com.collabKanban.Kanban.Boards.ColumnType.TODO);
                    req.setBoardId(fixture.boardId());
                    return columService.createColum(req);
                }));
            }
            assertTrue(ready.await(10, TimeUnit.SECONDS));
            go.countDown();

            Set<Long> positions = new HashSet<>();
            for (Future<ColumResponse> future : futures) {
                positions.add(future.get(20, TimeUnit.SECONDS).getPosition());
            }
            assertEquals(writers, positions.size());
        } finally {
            pool.shutdownNow();
            signIn(fixture.owner());
            cleanup(fixture);
        }
    }

    private void cleanup(Fixture fixture) {
        if (workspaceRepo.existsById(fixture.workspaceId())) {
            signIn(fixture.owner());
            workspaceService.deleteWorkspace(fixture.workspaceId());
        }
    }

    private Fixture seed() {
        String suffix = UUID.randomUUID().toString();
        return new TransactionTemplate(transactions).execute(status -> {
            Users owner = user("Owner " + suffix, "owner-" + suffix + "@example.com");
            Users other = user("Other " + suffix, "other-" + suffix + "@example.com");

            Workspace workspace = new Workspace();
            workspace.setName("Workspace " + suffix);
            workspace.setOwner(owner);
            workspace = workspaceRepo.save(workspace);

            // The owner is the workspace's manager; "other" is only a plain Member of the team.
            membership(owner, workspace);

            Team team = new Team();
            team.setName("Team " + suffix);
            team.setWorkspaces(workspace);
            team = teamRepo.save(team);
            TeamMembers link = new TeamMembers();
            link.setMembers(other);
            link.setTeams(team);
            link.setRole(TeamRole.MEMBER);
            teamMemberRepo.save(link);

            Board board = new Board();
            board.setName("Board " + suffix);
            board.setWorkspace(workspace);
            board.setPosition(1L);
            board.setTeam(team);
            board = boardRepo.save(board);

            Colum column = new Colum();
            column.setName("To do");
            column.setPosition(1000L);
            column.setBoard(board);
            column = columRepo.save(column);

            Card card = new Card();
            card.setTitle("Task");
            card.setPosition(1000L);
            card.setColum(column);
            card.setAssignedTo(other);
            card = cardRepo.save(card);

            return new Fixture(owner, other, workspace.getWorkspaceId(),
                    team.getTeamId(), board.getBoardId(),
                    column.getColumnId(), card.getCardId());
        });
    }

    private Users user(String name, String email) {
        Users user = new Users();
        user.setName(name);
        user.setEmail(email);
        user.setPassword("secret");
        return userRepo.save(user);
    }

    private void membership(Users user, Workspace workspace) {
        WorkspaceMembers membership = new WorkspaceMembers();
        membership.setUser(user);
        membership.setWorkspace(workspace);
        membership.setRole(WorkspaceRole.MANAGER);
        workspaceMemberRepo.save(membership);
    }

    private void signIn(Users user) {
        UsernamePasswordAuthenticationToken auth =
                new UsernamePasswordAuthenticationToken(new DetailsOfUser(user), null, List.of());
        SecurityContextHolder.getContext().setAuthentication(auth);
    }

    /** A detached stand-in so a deleted team's id can still be passed to a query. */
    private Team team(Long teamId) {
        Team team = new Team();
        team.setTeamId(teamId);
        team.setVersion(0L); // a versioned entity with a null version is rejected as "detached"
        return team;
    }

    private record Fixture(Users owner, Users other, Long workspaceId, Long teamId,
                           Long boardId, Long columnId, Long cardId) {
    }
}
