package com.collabKanban.Kanban.WorkSpace;

import com.collabKanban.Kanban.DTO.CreateTeamReq;
import com.collabKanban.Kanban.DTO.CreateWorkspaceReq;
import com.collabKanban.Kanban.DTO.TeamMemberCreateReq;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.Team.TeamMembers;
import com.collabKanban.Kanban.Team.TeamMembersService;
import com.collabKanban.Kanban.Team.TeamRepo;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.Team.TeamService;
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
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Two real threads against Postgres. Each opens its own transaction and waits at a barrier until BOTH are
 * inside their transaction, then both try to remove the last-but-one leader (or manager) at once. Without the
 * row lock both would pass the "at least one remains" check and the team would end with none; with it exactly
 * one succeeds and the other gets the 409.
 */
@SpringBootTest
class ConcurrentLeadershipIntegrationTest {

    @Autowired WorkspaceService workspaceService;
    @Autowired WorkspaceMemberService workspaceMemberService;
    @Autowired TeamService teamService;
    @Autowired TeamMembersService membersService;
    @Autowired UserRepo userRepo;
    @Autowired TeamRepo teamRepo;
    @Autowired TeamMemberRepo teamMemberRepo;
    @Autowired WorkspaceRepo workspaceRepo;
    @Autowired WorkspaceMemberRepo workspaceMemberRepo;
    @Autowired PlatformTransactionManager transactions;

    private Long workspaceId;
    private Users cleaner;

    @AfterEach
    void cleanup() {
        if (workspaceId != null && cleaner != null && workspaceRepo.existsById(workspaceId)) {
            signIn(cleaner);
            workspaceService.deleteWorkspace(workspaceId);
        }
        SecurityContextHolder.clearContext();
    }

    private Users newUser(String label) {
        Users u = new Users();
        u.setName(label);
        u.setEmail(label + "-" + UUID.randomUUID() + "@example.com");
        u.setPassword("x");
        return userRepo.save(u);
    }

    private static void signIn(Users user) {
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(new DetailsOfUser(user), null, List.of()));
    }

    private static CreateWorkspaceReq ws() {
        CreateWorkspaceReq r = new CreateWorkspaceReq();
        r.setName("Concurrent " + UUID.randomUUID());
        return r;
    }

    private void seedOnTeam(Long teamId, Users user, TeamRole role) {
        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            Team team = teamRepo.findByteamId(teamId);
            TeamMembers row = new TeamMembers();
            row.setTeams(team);
            row.setMembers(user);
            row.setRole(role);
            teamMemberRepo.save(row);
            teamRepo.recount(teamId);
        });
    }

    /** Runs both actions in parallel, each inside its own transaction, started together. */
    private List<Object> runTogether(Users first, Callable<Object> firstAction, Users second, Callable<Object> secondAction)
            throws Exception {
        CyclicBarrier bothInside = new CyclicBarrier(2);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            List<Future<Object>> futures = new ArrayList<>();
            for (Object[] pair : new Object[][]{{first, firstAction}, {second, secondAction}}) {
                Users who = (Users) pair[0];
                @SuppressWarnings("unchecked") Callable<Object> action = (Callable<Object>) pair[1];
                futures.add(pool.submit(() -> {
                    signIn(who);
                    try {
                        return new TransactionTemplate(transactions).execute(status -> {
                            // A first read starts the real database transaction; then wait for the other thread.
                            teamRepo.count();
                            try {
                                bothInside.await(10, TimeUnit.SECONDS);
                                return action.call();
                            } catch (RuntimeException e) {
                                throw e;
                            } catch (Exception e) {
                                throw new IllegalStateException(e);
                            }
                        });
                    } catch (ResponseStatusException e) {
                        return e;
                    } finally {
                        SecurityContextHolder.clearContext();
                    }
                }));
            }
            List<Object> results = new ArrayList<>();
            for (Future<Object> f : futures) {
                results.add(f.get(30, TimeUnit.SECONDS));
            }
            return results;
        } finally {
            pool.shutdownNow();
        }
    }

    private static long conflicts(List<Object> results) {
        return results.stream()
                .filter(r -> r instanceof ResponseStatusException e && e.getStatusCode().value() == HttpStatus.CONFLICT.value())
                .count();
    }

    @Test
    void twoLeadersDemotingThemselvesAtOnce_exactlyOneSucceeds_andTheTeamKeepsOneLeader() throws Exception {
        Users manager = newUser("manager");
        Users ann = newUser("ann");
        Users bob = newUser("bob");
        cleaner = manager;

        signIn(manager);
        workspaceId = workspaceService.createWorkspace(ws()).getWorkSpaceId();
        CreateTeamReq teamReq = new CreateTeamReq();
        teamReq.setTeamName("Core");
        teamReq.setWorkSpaceId(workspaceId);
        Long teamId = teamService.createTeam(teamReq).getTeamId();
        seedOnTeam(teamId, ann, TeamRole.TEAM_LEADER);
        seedOnTeam(teamId, bob, TeamRole.TEAM_LEADER);
        // The manager steps off the team (two other leaders remain), leaving exactly ann and bob as leaders.
        TeamMemberCreateReq leave = new TeamMemberCreateReq();
        leave.setUserId(manager.getUserId());
        leave.setTeamId(teamId);
        membersService.removeMembers(leave);
        SecurityContextHolder.clearContext();
        Team team = teamRepo.findByteamId(teamId);
        assertEquals(2, teamMemberRepo.countByTeamsAndRole(team, TeamRole.TEAM_LEADER));

        List<Object> results = runTogether(
                ann, () -> membersService.changeRole(teamId, ann.getUserId(), TeamRole.MEMBER),
                bob, () -> membersService.changeRole(teamId, bob.getUserId(), TeamRole.MEMBER));

        assertEquals(1, conflicts(results), "exactly one demotion must be refused: " + results);
        assertEquals(1, results.stream().filter(r -> !(r instanceof ResponseStatusException)).count());
        assertEquals(1, teamMemberRepo.countByTeamsAndRole(teamRepo.findByteamId(teamId), TeamRole.TEAM_LEADER));
    }

    @Test
    void twoLeadersLeavingAtOnce_exactlyOneSucceeds() throws Exception {
        Users manager = newUser("manager2");
        Users ann = newUser("ann2");
        Users bob = newUser("bob2");
        cleaner = manager;

        signIn(manager);
        workspaceId = workspaceService.createWorkspace(ws()).getWorkSpaceId();
        CreateTeamReq teamReq = new CreateTeamReq();
        teamReq.setTeamName("Core");
        teamReq.setWorkSpaceId(workspaceId);
        Long teamId = teamService.createTeam(teamReq).getTeamId();
        seedOnTeam(teamId, ann, TeamRole.TEAM_LEADER);
        seedOnTeam(teamId, bob, TeamRole.TEAM_LEADER);
        TeamMemberCreateReq leave = new TeamMemberCreateReq();
        leave.setUserId(manager.getUserId());
        leave.setTeamId(teamId);
        membersService.removeMembers(leave);
        SecurityContextHolder.clearContext();

        List<Object> results = runTogether(
                ann, () -> membersService.removeMembers(req(ann, teamId)),
                bob, () -> membersService.removeMembers(req(bob, teamId)));

        assertEquals(1, conflicts(results), "exactly one leave must be refused: " + results);
        assertEquals(1, teamMemberRepo.countByTeamsAndRole(teamRepo.findByteamId(teamId), TeamRole.TEAM_LEADER));
    }

    private static TeamMemberCreateReq req(Users user, Long teamId) {
        TeamMemberCreateReq r = new TeamMemberCreateReq();
        r.setUserId(user.getUserId());
        r.setTeamId(teamId);
        return r;
    }

    @Test
    void theLastTwoManagersStepDownAtOnce_exactlyOneSucceeds_andAManagerRemains() throws Exception {
        Users first = newUser("mgr1");
        Users second = newUser("mgr2");
        cleaner = first;

        signIn(first);
        workspaceId = workspaceService.createWorkspace(ws()).getWorkSpaceId();
        CreateTeamReq teamReq = new CreateTeamReq();
        teamReq.setTeamName("Core");
        teamReq.setWorkSpaceId(workspaceId);
        Long teamId = teamService.createTeam(teamReq).getTeamId();
        seedOnTeam(teamId, second, TeamRole.MEMBER);          // in the workspace through a team ...
        workspaceMemberService.addManager(workspaceId, second.getUserId());   // ... so they can be promoted
        SecurityContextHolder.clearContext();
        // The owner can never be removed, so for the "last two managers" race the owner is gone (account deleted).
        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            Workspace w = workspaceRepo.findById(workspaceId).orElseThrow();
            w.setOwner(null);
            workspaceRepo.save(w);
        });
        assertEquals(2, workspaceMemberRepo.countByWorkspace(workspaceRepo.findById(workspaceId).orElseThrow()));

        Long wsId = workspaceId;
        List<Object> results = runTogether(
                first, () -> workspaceMemberService.removeManager(wsId, first.getUserId()),
                second, () -> workspaceMemberService.removeManager(wsId, second.getUserId()));

        assertEquals(1, conflicts(results), "exactly one step-down must be refused: " + results);
        long managers = workspaceMemberRepo.countByWorkspace(workspaceRepo.findById(workspaceId).orElseThrow());
        assertTrue(managers == 1, "a workspace must keep one manager, had " + managers);
        // Whoever is left is the one to clean up.
        cleaner = workspaceMemberRepo.findManagers(workspaceRepo.findById(workspaceId).orElseThrow()).get(0);
    }
}
