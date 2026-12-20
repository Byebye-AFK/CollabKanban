package com.collabKanban.Kanban.Invite;

import com.collabKanban.Kanban.Boards.BoardRepo;
import com.collabKanban.Kanban.Boards.BoardService;
import com.collabKanban.Kanban.DTO.CreateBoardReq;
import com.collabKanban.Kanban.DTO.CreateTeamReq;
import com.collabKanban.Kanban.DTO.CreateWorkspaceReq;
import com.collabKanban.Kanban.Invite.InviteDtos.*;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.Team.TeamMembers;
import com.collabKanban.Kanban.Team.TeamMembersService;
import com.collabKanban.Kanban.Team.TeamRepo;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.Team.TeamService;
import com.collabKanban.Kanban.UserSpace.UserRepo;
import com.collabKanban.Kanban.UserSpace.UserService;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.WorkspaceRepo;
import com.collabKanban.Kanban.WorkSpace.WorkspaceService;
import com.collabKanban.Kanban.authentication.DetailsOfUser;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * A real workspace in Postgres: a manager (who is also Team Leader of team "Core"), a second Team Leader, a
 * Member, a Viewer, an outsider, and one board. Each test gets a fresh one and the workspace is deleted after.
 */
@SpringBootTest
abstract class InviteFixture {

    @Autowired WorkspaceService workspaceService;
    @Autowired TeamService teamService;
    @Autowired TeamMembersService membersService;
    @Autowired BoardService boardService;
    @Autowired UserService userService;
    @Autowired UserRepo userRepo;
    @Autowired TeamRepo teamRepo;
    @Autowired TeamMemberRepo teamMemberRepo;
    @Autowired WorkspaceRepo workspaceRepo;
    @Autowired BoardRepo boardRepo;
    @Autowired BoardInviteRepo inviteRepo;
    @Autowired JoinRequestRepo requestRepo;
    @Autowired InviteService invites;
    @Autowired JoinRequestService requests;
    @Autowired PlatformTransactionManager transactions;

    Users manager, leader, member, viewer, outsider;
    Long wsId, teamId, boardId;

    @BeforeEach
    void buildWorkspace() {
        manager = newUser("manager");
        leader = newUser("leader");
        member = newUser("member");
        viewer = newUser("viewer");
        outsider = newUser("outsider");
        signIn(manager);
        CreateWorkspaceReq w = new CreateWorkspaceReq();
        w.setName("Invites " + UUID.randomUUID());
        wsId = workspaceService.createWorkspace(w).getWorkSpaceId();
        CreateTeamReq t = new CreateTeamReq();
        t.setTeamName("Core");
        t.setWorkSpaceId(wsId);
        teamId = teamService.createTeam(t).getTeamId();
        CreateBoardReq b = new CreateBoardReq();
        b.setName("Board");
        b.setWorkspaceId(wsId);
        b.setTeamId(teamId);
        boardId = boardService.createBoard(b).getBoardId();
        seed(teamId, leader, TeamRole.TEAM_LEADER);
        seed(teamId, member, TeamRole.MEMBER);
        seed(teamId, viewer, TeamRole.VIEWER);
    }

    @AfterEach
    void tearDownWorkspace() {
        if (wsId != null && workspaceRepo.existsById(wsId)) {
            signIn(manager);
            workspaceService.deleteWorkspace(wsId);
        }
        SecurityContextHolder.clearContext();
    }

    Users newUser(String label) {
        Users u = new Users();
        u.setName(label);
        u.setEmail(label + "-" + UUID.randomUUID() + "@example.com");
        u.setPassword("x");
        return userRepo.save(u);
    }

    static void signIn(Users user) {
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(new DetailsOfUser(user), null, List.of()));
    }

    void seed(Long team, Users user, TeamRole role) {
        new TransactionTemplate(transactions).executeWithoutResult(s -> {
            TeamMembers row = new TeamMembers();
            row.setTeams(teamRepo.findByteamId(team));
            row.setMembers(user);
            row.setRole(role);
            teamMemberRepo.save(row);
            teamRepo.recount(team);
        });
    }

    TeamRole roleOf(Users user) {
        return teamMemberRepo.findRole(user, teamRepo.findByteamId(teamId));
    }

    /** Creates a link as {@code who} and returns the response (with the token). */
    CreatedInvite link(Users who, TeamRole role) {
        return link(who, role, null, null);
    }

    CreatedInvite link(Users who, TeamRole role, Integer days, Integer maxUses) {
        signIn(who);
        return invites.create(new CreateInviteReq(boardId, role, days, maxUses));
    }

    Accepted accept(Users who, String token) {
        signIn(who);
        return invites.accept(token);
    }

    Preview preview(Users who, String token) {
        signIn(who);
        return invites.preview(token);
    }

    /** Pending request of {@code who} on the Core team, or null. */
    JoinRequest requestOf(Users who) {
        return requestRepo.findByInvitedAndTeam(who, teamRepo.findByteamId(teamId)).orElse(null);
    }

    static HttpStatus statusOf(Supplier<?> action) {
        ResponseStatusException e = assertThrows(ResponseStatusException.class, action::get);
        return HttpStatus.valueOf(e.getStatusCode().value());
    }

    static void assertStatus(HttpStatus expected, Supplier<?> action) {
        assertEquals(expected, statusOf(action));
    }
}
