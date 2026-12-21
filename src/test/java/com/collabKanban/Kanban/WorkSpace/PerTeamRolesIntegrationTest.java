package com.collabKanban.Kanban.WorkSpace;

import com.collabKanban.Kanban.Boards.BoardService;
import com.collabKanban.Kanban.DTO.CreateBoardReq;
import com.collabKanban.Kanban.DTO.CreateTeamReq;
import com.collabKanban.Kanban.DTO.TeamMemberCreateReq;
import com.collabKanban.Kanban.Response.BoardResponse;
import com.collabKanban.Kanban.Response.TeamResponse;
import com.collabKanban.Kanban.Response.WorkSpaceResponse;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.Team.TeamMembersService;
import com.collabKanban.Kanban.Team.TeamRepo;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.Team.TeamService;
import com.collabKanban.Kanban.UserSpace.UserRepo;
import com.collabKanban.Kanban.UserSpace.UserService;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.authentication.DetailsOfUser;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

/**
 * End-to-end through the real services and Postgres: roles, the create-board rules, the leader guard,
 * team deletion with confirmation and account deletion (FK ON DELETE SET NULL).
 */
@SpringBootTest
class PerTeamRolesIntegrationTest {

    @Autowired WorkspaceService workspaceService;
    @Autowired WorkspaceMemberService workspaceMemberService;
    @Autowired TeamService teamService;
    @Autowired TeamMembersService membersService;
    @Autowired BoardService boardService;
    @Autowired UserService userService;
    @Autowired UserRepo userRepo;
    @Autowired TeamRepo teamRepo;
    @Autowired TeamMemberRepo teamMemberRepo;
    @Autowired WorkspaceRepo workspaceRepo;

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    private Users newUser(String label) {
        Users u = new Users();
        String id = UUID.randomUUID().toString();
        u.setName(label);
        u.setEmail(label + "-" + id + "@example.com");
        u.setPassword("x");
        return userRepo.save(u);
    }

    private void signIn(Users user) {
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(new DetailsOfUser(user), null, List.of()));
    }

    private static TeamMemberCreateReq member(Long userId, Long teamId, TeamRole role) {
        TeamMemberCreateReq r = new TeamMemberCreateReq();
        r.setUserId(userId);
        r.setTeamId(teamId);
        r.setRole(role);
        return r;
    }

    private static CreateBoardReq board(String name, Long workspaceId, Long teamId) {
        CreateBoardReq r = new CreateBoardReq();
        r.setName(name);
        r.setWorkspaceId(workspaceId);
        r.setTeamId(teamId);
        return r;
    }

    private static HttpStatus status(ResponseStatusException e) {
        return HttpStatus.valueOf(e.getStatusCode().value());
    }

    @Test
    void fullRoleLifecycle() {
        Users manager = newUser("manager");
        Users ann = newUser("ann");
        Users bob = newUser("bob");
        Users cy = newUser("cy");

        // Workspace + team, created by the manager (owner, manager, first Team Leader).
        signIn(manager);
        WorkSpaceResponse ws = workspaceService.createWorkspace(createWs("Roles " + UUID.randomUUID()));
        Long wsId = ws.getWorkSpaceId();
        CreateTeamReq teamReq = new CreateTeamReq();
        teamReq.setTeamName("Core");
        teamReq.setWorkSpaceId(wsId);
        TeamResponse team = teamService.createTeam(teamReq);
        Long teamId = team.getTeamId();
        assertEquals(TeamRole.TEAM_LEADER, team.getMyRole());

        try {
            // Someone outside the workspace cannot be added to the team.
            assertEquals(HttpStatus.BAD_REQUEST, status(assertThrows(ResponseStatusException.class,
                    () -> membersService.addMembers(member(ann.getUserId(), teamId, null)))));

            // A second team (made by the manager) puts ann in the workspace; then ann can be added elsewhere.
            teamReq.setTeamName("Other");
            Long otherTeam = teamService.createTeam(teamReq).getTeamId();
            // Bring ann in as a Member of "Other"? Not in the workspace yet, so make her a manager first is impossible.
            // Instead promote via the workspace-membership rule: only people on a team count, so seed her directly.
            seedOnTeam(otherTeam, ann, TeamRole.MEMBER, manager);

            // Default role is MEMBER; ann is now in the workspace so the manager can add her to Core.
            membersService.addMembers(member(ann.getUserId(), teamId, null));
            assertEquals(TeamRole.MEMBER, teamMemberRepo.findRole(ann, teamRepo.findByteamId(teamId)));
            assertEquals(HttpStatus.CONFLICT, status(assertThrows(ResponseStatusException.class,
                    () -> membersService.addMembers(member(ann.getUserId(), teamId, null)))));

            // A plain Member cannot add anyone, create boards in the team, or create a board with a new team.
            signIn(ann);
            assertEquals(HttpStatus.FORBIDDEN, status(assertThrows(ResponseStatusException.class,
                    () -> membersService.addMembers(member(bob.getUserId(), teamId, null)))));
            assertEquals(HttpStatus.FORBIDDEN, status(assertThrows(ResponseStatusException.class,
                    () -> boardService.createBoard(board("B", wsId, teamId)))));
            assertEquals(HttpStatus.FORBIDDEN, status(assertThrows(ResponseStatusException.class,
                    () -> boardService.createBoard(board("B", wsId, null)))));

            // The manager creates a board with no team: a team named after it appears, the manager leads it.
            signIn(manager);
            BoardResponse fresh = boardService.createBoard(board("Fresh", wsId, null));
            assertEquals("Fresh", fresh.getTeamName());
            assertEquals(TeamRole.TEAM_LEADER, fresh.getMyRole());
            assertTrue(fresh.getCanManage());

            // Leader guard: the only leader cannot leave or be demoted.
            assertEquals(HttpStatus.CONFLICT, status(assertThrows(ResponseStatusException.class,
                    () -> membersService.removeMembers(member(manager.getUserId(), teamId, null)))));
            assertEquals(HttpStatus.CONFLICT, status(assertThrows(ResponseStatusException.class,
                    () -> membersService.changeRole(teamId, manager.getUserId(), TeamRole.MEMBER))));
            // Promote ann, then the manager may step down from the team.
            membersService.changeRole(teamId, ann.getUserId(), TeamRole.TEAM_LEADER);
            membersService.removeMembers(member(manager.getUserId(), teamId, null));
            assertEquals(1, teamRepo.findByteamId(teamId).getCount());

            // Account deletion: the owner is also the only manager, so it is refused with the names.
            ResponseStatusException refused = assertThrows(ResponseStatusException.class,
                    () -> userService.deleteUser(manager.getUserId()));
            assertEquals(HttpStatus.CONFLICT, status(refused));
            assertTrue(refused.getReason().contains("only Team Leader of: Other, Fresh"), refused.getReason());
            assertTrue(refused.getReason().contains("only manager of: Roles"), refused.getReason());

            // Hand over: ann becomes a manager, the manager leads nothing alone any more, then deletes the account.
            workspaceMemberService().addManager(wsId, ann.getUserId());
            Long freshTeam = fresh.getTeamId();
            seedOnTeam(freshTeam, ann, TeamRole.TEAM_LEADER, manager);
            membersService.changeRole(otherTeam, ann.getUserId(), TeamRole.TEAM_LEADER);
            userService.deleteUser(manager.getUserId());

            // owner_id was nulled by the FK; any manager (ann) may now delete the workspace.
            assertNull(workspaceRepo.findById(wsId).orElseThrow().getOwner());
            signIn(ann);
            assertEquals(HttpStatus.BAD_REQUEST, status(assertThrows(ResponseStatusException.class,
                    () -> teamService.deleteTeam(teamId, "wrong"))));
            teamService.deleteTeam(teamId, "Core");
            assertNull(teamRepo.findByteamId(teamId));
        } finally {
            // Best-effort cleanup: the owner (if still there) or any manager (once the owner is gone) may delete.
            try {
                signIn(workspaceRepo.findById(wsId).map(Workspace::getOwner).orElse(ann) != null
                        ? workspaceRepo.findById(wsId).get().getOwner() : ann);
                if (workspaceRepo.existsById(wsId)) {
                    workspaceService.deleteWorkspace(wsId);
                }
            } catch (RuntimeException ignored) {
                // keep the original failure of the test body visible
            }
        }
    }

    private WorkspaceMemberService workspaceMemberService() {
        return workspaceMemberService;
    }

    private void seedOnTeam(Long teamId, Users user, TeamRole role, Users addedBy) {
        Team team = teamRepo.findByteamId(teamId);
        com.collabKanban.Kanban.Team.TeamMembers row = new com.collabKanban.Kanban.Team.TeamMembers();
        row.setTeams(team);
        row.setMembers(user);
        row.setRole(role);
        row.setAddedBy(addedBy);
        teamMemberRepo.save(row);
        team.setCount((int) teamMemberRepo.countByTeams(team));
        teamRepo.save(team);
    }

    private static com.collabKanban.Kanban.DTO.CreateWorkspaceReq createWs(String name) {
        com.collabKanban.Kanban.DTO.CreateWorkspaceReq r = new com.collabKanban.Kanban.DTO.CreateWorkspaceReq();
        r.setName(name);
        return r;
    }

    @Autowired com.collabKanban.Kanban.Card.CardRepo cardRepo;
    @Autowired com.collabKanban.Kanban.Boards.ColumRepo columRepo;
    @Autowired com.collabKanban.Kanban.Boards.BoardRepo boardRepo;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;

    @Test
    void deletingAnAccountKeepsTheirCardsButEmptiesAssigneeAndAssigner() {
        Users owner = newUser("cardOwner");
        Users leaver = newUser("leaver");
        signIn(owner);
        WorkSpaceResponse ws = workspaceService.createWorkspace(createWs("Cards " + UUID.randomUUID()));
        Long wsId = ws.getWorkSpaceId();
        try {
            CreateTeamReq teamReq = new CreateTeamReq();
            teamReq.setTeamName("Core");
            teamReq.setWorkSpaceId(wsId);
            Long teamId = teamService.createTeam(teamReq).getTeamId();
            // leaver is a plain Member of Core, and has a card assigned to and by them.
            seedOnTeam(teamId, leaver, TeamRole.MEMBER, owner);
            BoardResponse board = boardService.createBoard(board("B", wsId, teamId));
            Long cardId = new org.springframework.transaction.support.TransactionTemplate(transactions).execute(status -> {
                com.collabKanban.Kanban.Boards.Colum column = new com.collabKanban.Kanban.Boards.Colum();
                column.setName("To do");
                column.setPosition(1000L);
                column.setBoard(boardRepo.findById(board.getBoardId()).orElseThrow());
                column = columRepo.save(column);
                com.collabKanban.Kanban.Card.Card card = new com.collabKanban.Kanban.Card.Card();
                card.setTitle("History");
                card.setPosition(1000L);
                card.setColum(column);
                card.setAssignedTo(userRepo.findById(leaver.getUserId()).orElseThrow());
                card.setAssignedBy(userRepo.findById(leaver.getUserId()).orElseThrow());
                return cardRepo.save(card).getCardId();
            });

            signIn(leaver);
            userService.deleteUser(leaver.getUserId());

            com.collabKanban.Kanban.Card.Card kept = cardRepo.findByCardId(cardId);
            assertNotNull(kept);
            assertNull(kept.getAssignedTo());
            assertNull(kept.getAssignedBy());
            assertFalse(userRepo.existsById(leaver.getUserId()));
            assertEquals(1, teamRepo.findByteamId(teamId).getCount());
        } finally {
            signIn(owner);
            workspaceService.deleteWorkspace(wsId);
        }
    }

    @Test
    void aSoleLeaderOfABoardlessTeamTheyAloneBelongToCanDeleteTheirAccount() {
        Users owner = newUser("wsOwner");
        Users solo = newUser("solo");
        signIn(owner);
        WorkSpaceResponse ws = workspaceService.createWorkspace(createWs("Solo " + UUID.randomUUID()));
        Long wsId = ws.getWorkSpaceId();
        try {
            CreateTeamReq teamReq = new CreateTeamReq();
            teamReq.setTeamName("Lonely");
            teamReq.setWorkSpaceId(wsId);
            Long teamId = teamService.createTeam(teamReq).getTeamId();
            // owner created the team (and leads it); put solo in as the other leader, then owner leaves it.
            seedOnTeam(teamId, solo, TeamRole.TEAM_LEADER, owner);
            TeamMemberCreateReq leave = new TeamMemberCreateReq();
            leave.setUserId(owner.getUserId());
            leave.setTeamId(teamId);
            membersService.removeMembers(leave);

            signIn(solo);
            userService.deleteUser(solo.getUserId());

            assertNull(teamRepo.findByteamId(teamId));
            assertFalse(userRepo.existsById(solo.getUserId()));
        } finally {
            signIn(owner);
            workspaceService.deleteWorkspace(wsId);
        }
    }
}
