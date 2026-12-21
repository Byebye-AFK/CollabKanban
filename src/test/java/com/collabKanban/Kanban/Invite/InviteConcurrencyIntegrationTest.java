package com.collabKanban.Kanban.Invite;

import com.collabKanban.Kanban.Invite.InviteDtos.*;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.UserSpace.Users;
import org.junit.jupiter.api.RepeatedTest;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

/** Real threads against Postgres: the last use of a link, and two decisions on one request. */
class InviteConcurrencyIntegrationTest extends InviteFixture {

    /** Runs the actions at the same moment, each as its own user; returns each result or its exception. */
    private List<Object> together(List<Users> users, List<Callable<Object>> actions) throws Exception {
        CyclicBarrier go = new CyclicBarrier(actions.size());
        ExecutorService pool = Executors.newFixedThreadPool(actions.size());
        try {
            List<Future<Object>> futures = new ArrayList<>();
            for (int i = 0; i < actions.size(); i++) {
                Users who = users.get(i);
                Callable<Object> action = actions.get(i);
                futures.add(pool.submit(() -> {
                    signIn(who);
                    try {
                        go.await(10, TimeUnit.SECONDS);
                        return action.call();
                    } catch (ResponseStatusException e) {
                        return e;
                    } finally {
                        SecurityContextHolder.clearContext();
                    }
                }));
            }
            List<Object> out = new ArrayList<>();
            for (Future<Object> f : futures) {
                out.add(f.get(30, TimeUnit.SECONDS));
            }
            return out;
        } finally {
            pool.shutdownNow();
        }
    }

    @RepeatedTest(3)
    void twoPeopleUsingTheLastUseOfALeaderLinkGetOneJoinAndOneRequest() throws Exception {
        CreatedInvite created = link(leader, TeamRole.MEMBER, null, 1);
        Users a = newUser("a");
        Users b = newUser("b");
        List<Object> results = together(List.of(a, b), List.of(
                () -> invites.accept(created.token()),
                () -> invites.accept(created.token())));
        List<String> outcomes = results.stream().map(r -> ((Accepted) r).outcome()).sorted().toList();
        assertEquals(List.of("JOINED", "PENDING"), outcomes);
        assertEquals(1, inviteRepo.findById(created.inviteId()).orElseThrow().getUseCount());
        assertEquals(1, requestRepo.countPending(teamId, java.time.Instant.now()));
    }

    @RepeatedTest(3)
    void anApproveAndARejectAtOnceHaveExactlyOneWinner() throws Exception {
        Long id = accept(outsider, link(member, TeamRole.MEMBER).token()).requestId();
        Long version = requestRepo.findById(id).orElseThrow().getVersion();
        List<Object> results = together(List.of(leader, manager), List.of(
                () -> requests.approve(id, new ApproveReq(null, version)),
                () -> requests.reject(id, new RejectReq(version))));
        assertOneWinner(results);
    }

    @RepeatedTest(3)
    void twoApprovalsAtOnceHaveExactlyOneWinner() throws Exception {
        Long id = accept(outsider, link(member, TeamRole.MEMBER).token()).requestId();
        Long version = requestRepo.findById(id).orElseThrow().getVersion();
        List<Object> results = together(List.of(leader, manager), List.of(
                () -> requests.approve(id, new ApproveReq(null, version)),
                () -> requests.approve(id, new ApproveReq(TeamRole.VIEWER, version))));
        assertOneWinner(results);
        assertEquals(1, teamMemberRepo.findByteams(teamRepo.findByteamId(teamId)).stream()
                .filter(m -> m.getMembers().getUserId().equals(outsider.getUserId())).count());
    }

    @RepeatedTest(5)
    void aRevokeAndAnAcceptAtOnceNeverLoseTheUseCount() throws Exception {
        CreatedInvite created = link(leader, TeamRole.MEMBER);
        List<Object> results = together(List.of(outsider, leader), List.of(
                () -> invites.accept(created.token()),
                () -> invites.revoke(created.inviteId())));
        BoardInvite row = inviteRepo.findById(created.inviteId()).orElseThrow();
        assertTrue(row.isRevoked());
        boolean joined = results.get(0) instanceof Accepted a && a.outcome().equals("JOINED");
        assertEquals(joined ? 1 : 0, row.getUseCount());
        assertEquals(joined, roleOf(outsider) != null);
    }

    private static void assertOneWinner(List<Object> results) {
        long failures = results.stream().filter(r -> r instanceof ResponseStatusException).count();
        assertEquals(1, failures, results.toString());
        ResponseStatusException loser = (ResponseStatusException) results.stream()
                .filter(r -> r instanceof ResponseStatusException).findFirst().orElseThrow();
        // 409 when the winner commits while the loser waits for the lock; 404 if it had already finished.
        int code = loser.getStatusCode().value();
        assertTrue(code == HttpStatus.CONFLICT.value() || code == HttpStatus.NOT_FOUND.value(), "was " + code);
        assertEquals(code == 409 ? "Someone else already decided this request" : "Request not found",
                loser.getReason());
    }
}
