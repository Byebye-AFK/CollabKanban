package com.collabKanban.Kanban.WorkSpace;

import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Boards.BoardRepo;
import com.collabKanban.Kanban.Boards.Colum;
import com.collabKanban.Kanban.Boards.ColumRepo;
import com.collabKanban.Kanban.Boards.ColumnType;
import com.collabKanban.Kanban.Card.Card;
import com.collabKanban.Kanban.Card.CardRepo;
import com.collabKanban.Kanban.Response.WorkSpaceResponse;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.Team.TeamMembers;
import com.collabKanban.Kanban.Team.TeamRepo;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.UserSpace.UserRepo;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.authentication.DetailsOfUser;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * GET /workspace/mine must not issue a query per team, board, column or card.
 *
 * Two guards: a fixed bound for one workspace with 3 teams and 3 boards (measured 9 statements when written, and the same 9 for 12 teams;
 * the bound leaves headroom for small additions), and a scaling check: 12 teams and 12 boards must cost at most
 * 3 statements more than 3 teams and 3 boards (batch fetching keeps it flat).
 */
@SpringBootTest(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
class WorkspaceListingStatementCountTest {

    /** Documented bound for the 3 teams / 3 boards case. */
    static final int SMALL_BOUND = 15;

    @Autowired WorkspaceService workspaceService;
    @Autowired UserRepo userRepo;
    @Autowired WorkspaceRepo workspaceRepo;
    @Autowired WorkspaceMemberRepo workspaceMemberRepo;
    @Autowired TeamRepo teamRepo;
    @Autowired TeamMemberRepo teamMemberRepo;
    @Autowired BoardRepo boardRepo;
    @Autowired ColumRepo columRepo;
    @Autowired CardRepo cardRepo;
    @Autowired PlatformTransactionManager transactions;
    @Autowired EntityManagerFactory emf;

    private final List<Long> workspaces = new ArrayList<>();

    @AfterEach
    void cleanup() {
        for (Long id : workspaces) {
            workspaceRepo.findById(id).ifPresent(w -> {
                SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                        new DetailsOfUser(w.getOwner()), null, List.of()));
                workspaceService.deleteWorkspace(id);
            });
        }
        SecurityContextHolder.clearContext();
    }

    private Users user(String label) {
        Users u = new Users();
        u.setName(label);
        u.setEmail(label + "-" + UUID.randomUUID() + "@example.com");
        u.setPassword("x");
        return userRepo.save(u);
    }

    /** A workspace with {@code teams} teams (3 people each), one board per team with a column and two cards. */
    private Users seed(int teams) {
        return new TransactionTemplate(transactions).execute(status -> {
            Users manager = user("mgr");
            Workspace workspace = new Workspace();
            workspace.setName("Stats " + UUID.randomUUID());
            workspace.setOwner(manager);
            workspace = workspaceRepo.save(workspace);
            WorkspaceMembers row = new WorkspaceMembers();
            row.setUser(manager);
            row.setWorkspace(workspace);
            row.setRole(WorkspaceRole.MANAGER);
            workspaceMemberRepo.save(row);
            workspaces.add(workspace.getWorkspaceId());

            for (int t = 0; t < teams; t++) {
                Team team = new Team();
                team.setName("Team " + t);
                team.setWorkspaces(workspace);
                team = teamRepo.save(team);
                Users assignee = null;
                for (int m = 0; m < 3; m++) {
                    Users member = user("m" + t + "-" + m);
                    assignee = member;
                    TeamMembers tm = new TeamMembers();
                    tm.setMembers(member);
                    tm.setTeams(team);
                    tm.setRole(m == 0 ? TeamRole.TEAM_LEADER : TeamRole.MEMBER);
                    teamMemberRepo.save(tm);
                }
                Board board = new Board();
                board.setName("Board " + t);
                board.setWorkspace(workspace);
                board.setTeam(team);
                board = boardRepo.save(board);
                Colum column = new Colum();
                column.setName("To do");
                column.setType(ColumnType.TODO);
                column.setPosition(1000L);
                column.setBoard(board);
                column = columRepo.save(column);
                for (int c = 0; c < 2; c++) {
                    Card card = new Card();
                    card.setTitle("Card " + c);
                    card.setPosition(1000L * (c + 1));
                    card.setColum(column);
                    card.setAssignedTo(assignee);
                    cardRepo.save(card);
                }
            }
            return manager;
        });
    }

    private long statementsForListing(Users manager) {
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(new DetailsOfUser(manager), null, List.of()));
        Statistics stats = emf.unwrap(SessionFactory.class).getStatistics();
        stats.setStatisticsEnabled(true);
        stats.clear();
        List<WorkSpaceResponse> result = workspaceService.getMyWorkspaces();
        assertEquals(1, result.size());
        return stats.getPrepareStatementCount();
    }

    @Test
    void listingDoesNotQueryPerTeamBoardColumnOrCard() {
        long small = statementsForListing(seed(3));
        long big = statementsForListing(seed(12));

        System.out.println("workspace listing statements: 3 teams=" + small + ", 12 teams=" + big);
        assertTrue(small <= SMALL_BOUND, "3 teams / 3 boards used " + small + " statements, bound " + SMALL_BOUND);
        assertTrue(big - small <= 3, "12 teams used " + big + " statements vs " + small + " for 3 teams: N+1 is back");
    }
}
