package com.collabKanban.Kanban.Invite;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.collabKanban.Kanban.DTO.TeamMemberCreateReq;
import com.collabKanban.Kanban.Invite.InviteDtos.*;
import com.collabKanban.Kanban.Response.BoardResponse;
import com.collabKanban.Kanban.Response.TeamResponse;
import com.collabKanban.Kanban.Response.WorkSpaceResponse;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.UserSpace.Users;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class InviteFlowIntegrationTest extends InviteFixture {

    // ── Token ────────────────────────────────────────────────
    @Test
    void tokenIsOnlyStoredAsItsHashAndIs43Base64UrlChars() {
        CreatedInvite created = link(leader, TeamRole.MEMBER);
        assertTrue(created.token().matches("^[A-Za-z0-9_-]{43}$"), created.token());
        BoardInvite row = inviteRepo.findById(created.inviteId()).orElseThrow();
        assertEquals(InviteTokens.hash(created.token()), row.getTokenHash().trim());
        assertEquals(64, row.getTokenHash().trim().length());
        assertNotEquals(created.token(), row.getTokenHash());
        assertFalse(row.getTokenHash().contains(created.token()));
    }

    @Test
    void tokenNeverAppearsInTheLogs() {
        Logger root = (Logger) LoggerFactory.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        root.addAppender(appender);
        try {
            CreatedInvite created = link(leader, TeamRole.MEMBER);
            preview(outsider, created.token());
            accept(outsider, created.token());
            accept(outsider, "not-a-real-token-but-long-enough-1234567");
            signIn(leader);
            invites.revoke(created.inviteId());
            assertFalse(appender.list.isEmpty());
            for (ILoggingEvent e : appender.list) {
                assertFalse(e.getFormattedMessage().contains(created.token()), e.getFormattedMessage());
                assertFalse(e.getFormattedMessage().contains(InviteTokens.hash(created.token())));
            }
        } finally {
            root.detachAppender(appender);
        }
    }

    // ── Create ───────────────────────────────────────────────
    @Test
    void grantableRolesFollowTheCreatorsOwnRole() {
        assertEquals(TeamRole.VIEWER, link(viewer, TeamRole.VIEWER).role());
        assertStatus(HttpStatus.FORBIDDEN, () -> link(viewer, TeamRole.MEMBER));
        assertStatus(HttpStatus.FORBIDDEN, () -> link(member, TeamRole.TEAM_LEADER));
        assertStatus(HttpStatus.FORBIDDEN, () -> link(leader, TeamRole.TEAM_LEADER));
        assertStatus(HttpStatus.FORBIDDEN, () -> link(manager, TeamRole.TEAM_LEADER));
        assertEquals(TeamRole.MEMBER, link(member, TeamRole.MEMBER).role());
        assertEquals(TeamRole.MEMBER, link(leader, TeamRole.MEMBER).role());
        assertEquals(TeamRole.VIEWER, link(manager, TeamRole.VIEWER).role());
        assertFalse(link(member, TeamRole.VIEWER).joinsDirectly());
        assertTrue(link(leader, TeamRole.VIEWER).joinsDirectly());
        assertTrue(link(manager, TeamRole.VIEWER).joinsDirectly());
    }

    @Test
    void anOutsiderCannotShareABoard() {
        assertStatus(HttpStatus.NOT_FOUND, () -> link(outsider, TeamRole.VIEWER));
    }

    @Test
    void aWorkspaceManagerWhoIsNotOnTheTeamMayShare() {
        Users otherManager = newUser("otherManager");
        signIn(manager);
        // Make a second manager through the real service so the workspace rule is the production one.
        new org.springframework.transaction.support.TransactionTemplate(transactions).executeWithoutResult(s -> {
            var m = new com.collabKanban.Kanban.WorkSpace.WorkspaceMembers();
            m.setWorkspace(workspaceRepo.findById(wsId).orElseThrow());
            m.setUser(otherManager);
            m.setRole(com.collabKanban.Kanban.WorkSpace.WorkspaceRole.MANAGER);
            workspaceMemberRepoSave(m);
        });
        CreatedInvite created = link(otherManager, TeamRole.MEMBER);
        assertTrue(created.joinsDirectly());
        assertEquals("JOINED", accept(outsider, created.token()).outcome());
    }

    @Autowired com.collabKanban.Kanban.WorkSpace.WorkspaceMemberRepo workspaceMemberRepo;

    private void workspaceMemberRepoSave(com.collabKanban.Kanban.WorkSpace.WorkspaceMembers m) {
        workspaceMemberRepo.save(m);
    }

    @Test
    void defaultsAndLimits() {
        CreatedInvite d = link(leader, TeamRole.MEMBER);
        assertEquals(10, d.maxUses());
        long days = Duration.between(Instant.now(), d.expiresAt()).toHours();
        assertTrue(days >= 6 * 24 + 23 && days <= 7 * 24, "about 7 days, was " + days + "h");
        long oneDay = Duration.between(Instant.now(), link(leader, TeamRole.MEMBER, 1, 1).expiresAt()).toHours();
        assertTrue(oneDay >= 23 && oneDay <= 24, "one day, was " + oneDay + "h");
        assertTrue(Duration.between(Instant.now(), link(leader, TeamRole.MEMBER, 30, 100).expiresAt()).toDays() >= 29);
        for (int bad : new int[]{0, 2, 8, 31, -1}) {
            assertStatus(HttpStatus.BAD_REQUEST, () -> link(leader, TeamRole.MEMBER, bad, null));
        }
        for (int bad : new int[]{0, 101, -5}) {
            assertStatus(HttpStatus.BAD_REQUEST, () -> link(leader, TeamRole.MEMBER, null, bad));
        }
        signIn(leader);
        assertStatus(HttpStatus.BAD_REQUEST, () -> invites.create(new CreateInviteReq(null, TeamRole.MEMBER, null, null)));
        assertStatus(HttpStatus.BAD_REQUEST, () -> invites.create(new CreateInviteReq(boardId, null, null, null)));
        assertStatus(HttpStatus.NOT_FOUND, () -> invites.create(new CreateInviteReq(-42L, TeamRole.MEMBER, null, null)));
    }

    // ── Accept ───────────────────────────────────────────────
    @Test
    void aLeaderLinkJoinsDirectlyAndRecordsWhoAdded() {
        CreatedInvite created = link(leader, TeamRole.MEMBER);
        Accepted a = accept(outsider, created.token());
        assertEquals("JOINED", a.outcome());
        assertEquals(boardId, a.boardId());
        assertEquals(teamId, a.teamId());
        assertEquals(wsId, a.workspaceId());
        assertEquals(TeamRole.MEMBER, roleOf(outsider));
        var row = teamMemberRepo.findByMembersAndTeams(outsider, teamRepo.findByteamId(teamId)).orElseThrow();
        assertEquals(leader.getUserId(), row.getAddedBy().getUserId());
        assertEquals(1, inviteRepo.findById(created.inviteId()).orElseThrow().getUseCount());
        assertEquals(5, teamRepo.findByteamId(teamId).getCount());
    }

    @Test
    void aManagerLinkJoinsDirectlyWithAViewerRole() {
        CreatedInvite created = link(manager, TeamRole.VIEWER);
        assertEquals("JOINED", accept(outsider, created.token()).outcome());
        assertEquals(TeamRole.VIEWER, roleOf(outsider));
    }

    @Test
    void aMemberLinkCreatesARequestInsteadOfJoining() {
        CreatedInvite created = link(member, TeamRole.MEMBER);
        Accepted a = accept(outsider, created.token());
        assertEquals("PENDING", a.outcome());
        assertNotNull(a.requestId());
        assertNull(roleOf(outsider));
        JoinRequest r = requestOf(outsider);
        assertEquals(JoinRequestStatus.PENDING, r.getStatus());
        assertEquals(TeamRole.MEMBER, r.getRequestedRole());
        assertEquals(0, inviteRepo.findById(created.inviteId()).orElseThrow().getUseCount());
        // A second accept returns the same request.
        Accepted again = accept(outsider, created.token());
        assertEquals("PENDING", again.outcome());
        assertEquals(a.requestId(), again.requestId());
        assertEquals(1, requestRepo.countPending(teamId, Instant.now()));
    }

    @Test
    void ifTheCreatorIsDemotedTheLinkAsksForApprovalAndTheRoleIsCapped() {
        CreatedInvite created = link(leader, TeamRole.MEMBER);
        signIn(manager);
        membersService.changeRole(teamId, leader.getUserId(), TeamRole.VIEWER);
        Preview p = preview(outsider, created.token());
        assertEquals("READY", p.outcome());
        assertFalse(p.joinsDirectly());
        assertEquals(TeamRole.VIEWER, p.role());
        assertEquals(teamId, p.teamId());
        Accepted a = accept(outsider, created.token());
        assertEquals("PENDING", a.outcome());
        assertEquals(TeamRole.VIEWER, requestOf(outsider).getRequestedRole());
    }

    @Test
    void ifTheCreatorLeftTheTeamTheLinkIsDead() {
        // Through the service: their links are deleted, so the token no longer exists.
        CreatedInvite gone = link(member, TeamRole.MEMBER);
        signIn(manager);
        TeamMemberCreateReq req = new TeamMemberCreateReq();
        req.setUserId(member.getUserId());
        req.setTeamId(teamId);
        membersService.removeMembers(req);
        assertTrue(inviteRepo.findById(gone.inviteId()).isEmpty());
        assertEquals("INVALID", accept(outsider, gone.token()).outcome());

        // Even if the row survived (here: the membership row is removed behind the service's back), accept re-checks.
        CreatedInvite orphan = link(leader, TeamRole.MEMBER);
        var row = teamMemberRepo.findByMembersAndTeams(leader, teamRepo.findByteamId(teamId)).orElseThrow();
        teamMemberRepo.delete(row);
        assertEquals("INVALID", preview(outsider, orphan.token()).outcome());
        assertEquals("INVALID", accept(outsider, orphan.token()).outcome());
        assertNull(roleOf(outsider));
    }

    @Test
    void expiredRevokedAndUnknownLinks() {
        CreatedInvite expired = link(leader, TeamRole.MEMBER);
        var row = inviteRepo.findById(expired.inviteId()).orElseThrow();
        row.setExpiresAt(Instant.now().minusSeconds(5));
        inviteRepo.save(row);
        Preview p = preview(outsider, expired.token());
        assertEquals("EXPIRED", p.outcome());
        assertNull(p.boardId());
        assertNull(p.teamName());
        assertNull(p.teamId());
        assertEquals("EXPIRED", accept(outsider, expired.token()).outcome());

        CreatedInvite revoked = link(leader, TeamRole.MEMBER);
        signIn(leader);
        invites.revoke(revoked.inviteId());
        assertEquals("INVALID", preview(outsider, revoked.token()).outcome());
        assertEquals("INVALID", accept(outsider, revoked.token()).outcome());

        assertEquals("INVALID", accept(outsider, "x".repeat(43)).outcome());
        assertEquals("INVALID", accept(outsider, "short").outcome());
        assertEquals("INVALID", accept(outsider, null).outcome());
        assertNull(roleOf(outsider));
    }

    @Test
    void pastTheUseLimitALeaderLinkTurnsIntoARequest() {
        CreatedInvite created = link(leader, TeamRole.MEMBER, null, 1);
        assertEquals("JOINED", accept(outsider, created.token()).outcome());
        Users second = newUser("second");
        Preview p = preview(second, created.token());
        assertEquals("READY", p.outcome());
        assertFalse(p.joinsDirectly());
        assertEquals("PENDING", accept(second, created.token()).outcome());
        assertEquals(1, inviteRepo.findById(created.inviteId()).orElseThrow().getUseCount());
    }

    @Test
    void existingMembersAndManagersAreToldTheyAreAlreadyIn() {
        CreatedInvite created = link(leader, TeamRole.MEMBER);
        assertEquals("ALREADY_MEMBER", accept(member, created.token()).outcome());
        assertEquals("ALREADY_MEMBER", preview(member, created.token()).outcome());
        assertEquals("ALREADY_MEMBER", accept(manager, created.token()).outcome());
        assertEquals(TeamRole.MEMBER, roleOf(member));
        assertEquals(0, inviteRepo.findById(created.inviteId()).orElseThrow().getUseCount());
    }

    @Test
    void afterARejectionThePersonSeesDeclinedForSevenDays() {
        CreatedInvite created = link(member, TeamRole.MEMBER);
        Accepted a = accept(outsider, created.token());
        JoinRequest r = requestRepo.findById(a.requestId()).orElseThrow();
        signIn(leader);
        Rejected rejected = requests.reject(r.getId(), new RejectReq(r.getVersion()));
        assertEquals("REJECTED", rejected.status());
        long hours = Duration.between(Instant.now(), rejected.expiresAt()).toHours();
        assertTrue(hours >= 6 * 24 + 23 && hours <= 7 * 24);
        JoinRequest stored = requestRepo.findById(r.getId()).orElseThrow();
        assertEquals(leader.getUserId(), stored.getDecidedBy().getUserId());
        assertNotNull(stored.getDecidedAt());

        assertEquals("DECLINED", accept(outsider, created.token()).outcome());
        assertEquals("DECLINED", preview(outsider, created.token()).outcome());
        signIn(outsider);
        assertEquals("DECLINED", requests.status(teamId).status());
        assertEquals("REJECTED", requests.mine().get(0).status());
        assertNull(roleOf(outsider));

        // After the 7 days the person may ask again.
        stored.setExpiresAt(Instant.now().minusSeconds(1));
        requestRepo.save(stored);
        assertEquals("PENDING", accept(outsider, created.token()).outcome());
    }

    @Test
    void pendingCapOf50ReturnsLimited() {
        CreatedInvite created = link(member, TeamRole.MEMBER);
        var team = teamRepo.findByteamId(teamId);
        for (int i = 0; i < InviteService.MAX_PENDING_PER_TEAM; i++) {
            JoinRequest r = new JoinRequest();
            r.setInvited(newUser("p" + i));
            r.setTeam(team);
            r.setRequestedRole(TeamRole.VIEWER);
            r.setStatus(JoinRequestStatus.PENDING);
            r.setExpiresAt(Instant.now().plus(Duration.ofDays(1)));
            requestRepo.save(r);
        }
        Accepted a = accept(outsider, created.token());
        assertEquals("LIMITED", a.outcome());
        assertNull(a.requestId());
        assertNull(requestOf(outsider));
    }

    // ── Approve / reject ─────────────────────────────────────
    @Test
    void approveAddsTheMemberAsApproverAndDeletesTheRequest() {
        CreatedInvite created = link(member, TeamRole.MEMBER);
        Long id = accept(outsider, created.token()).requestId();
        JoinRequest r = requestRepo.findById(id).orElseThrow();

        signIn(member);
        assertStatus(HttpStatus.NOT_FOUND, () -> requests.approve(id, new ApproveReq(null, r.getVersion())));
        assertStatus(HttpStatus.FORBIDDEN, () -> requests.listForTeam(teamId));
        signIn(leader);
        assertStatus(HttpStatus.CONFLICT, () -> requests.approve(id, new ApproveReq(null, r.getVersion() + 1)));
        assertStatus(HttpStatus.BAD_REQUEST, () -> requests.approve(id, new ApproveReq(TeamRole.TEAM_LEADER, r.getVersion())));
        List<RequestItem> listed = requests.listForTeam(teamId);
        assertEquals(1, listed.size());
        assertEquals(member.getUserId(), listed.get(0).invitedBy().userId());
        assertEquals(outsider.getEmail(), listed.get(0).user().getUserEmail());
        assertEquals(boardId, listed.get(0).boardId());

        Approved ok = requests.approve(id, new ApproveReq(TeamRole.VIEWER, r.getVersion()));
        assertEquals(TeamRole.VIEWER, ok.role());
        assertEquals(TeamRole.VIEWER, roleOf(outsider));
        var row = teamMemberRepo.findByMembersAndTeams(outsider, teamRepo.findByteamId(teamId)).orElseThrow();
        assertEquals(leader.getUserId(), row.getAddedBy().getUserId());
        assertTrue(requestRepo.findById(id).isEmpty());
        // Deciding again: the request is gone, which looks exactly like an id that never existed.
        assertStatus(HttpStatus.NOT_FOUND, () -> requests.approve(id, new ApproveReq(null, r.getVersion())));
        assertStatus(HttpStatus.NOT_FOUND, () -> requests.reject(id, new RejectReq(r.getVersion())));
        signIn(outsider);
        assertEquals("JOINED", requests.status(teamId).status());
    }

    @Test
    void anOutsiderCannotDecideOrListRequests() {
        Long id = accept(outsider, link(member, TeamRole.MEMBER).token()).requestId();
        JoinRequest r = requestRepo.findById(id).orElseThrow();
        Users stranger = newUser("stranger");
        signIn(stranger);
        // Same 404 and message whether the id exists in someone else's team or not at all.
        for (Long probe : new Long[]{id, -7L}) {
            ResponseStatusException a = assertThrows(ResponseStatusException.class,
                    () -> requests.approve(probe, new ApproveReq(null, r.getVersion())));
            ResponseStatusException b = assertThrows(ResponseStatusException.class,
                    () -> requests.reject(probe, new RejectReq(r.getVersion())));
            assertEquals(404, a.getStatusCode().value());
            assertEquals(404, b.getStatusCode().value());
            assertEquals("Request not found", a.getReason());
            assertEquals("Request not found", b.getReason());
        }
        assertStatus(HttpStatus.NOT_FOUND, () -> requests.listForTeam(teamId));
        assertEquals("NONE", requests.status(teamId).status());
        assertEquals("NONE", requests.status(-1L).status());
        assertTrue(requests.mine().isEmpty());
        signIn(manager);
        assertEquals(1, requests.listForTeam(teamId).size());
    }

    // ── Listing, revoking, flags ─────────────────────────────
    @Test
    void teamLinkListShowsAllToLeadersAndOnlyOwnToOthersAndNeverTheToken() {
        CreatedInvite byMember = link(member, TeamRole.MEMBER);
        CreatedInvite byLeader = link(leader, TeamRole.VIEWER);
        CreatedInvite dead = link(leader, TeamRole.VIEWER);
        signIn(leader);
        invites.revoke(dead.inviteId());
        CreatedInvite old = link(leader, TeamRole.VIEWER);
        var oldRow = inviteRepo.findById(old.inviteId()).orElseThrow();
        oldRow.setExpiresAt(Instant.now().minusSeconds(1));
        inviteRepo.save(oldRow);

        signIn(leader);
        List<InviteItem> all = invites.listForTeam(teamId);
        assertEquals(List.of(byLeader.inviteId(), byMember.inviteId()), all.stream().map(InviteItem::inviteId).toList());
        assertTrue(all.get(0).joinsDirectly());
        assertFalse(all.get(1).joinsDirectly());
        signIn(member);
        assertEquals(List.of(byMember.inviteId()), invites.listForTeam(teamId).stream().map(InviteItem::inviteId).toList());
        signIn(outsider);
        assertStatus(HttpStatus.NOT_FOUND, () -> invites.listForTeam(teamId));
        for (var f : InviteItem.class.getRecordComponents()) {
            assertFalse(f.getName().toLowerCase().contains("token") || f.getName().toLowerCase().contains("hash"));
        }
    }

    @Test
    void revokeIsForTheCreatorLeadersAndManagersOnly() {
        CreatedInvite mine = link(member, TeamRole.MEMBER);
        signIn(viewer);
        assertStatus(HttpStatus.NOT_FOUND, () -> invites.revoke(mine.inviteId()));
        signIn(outsider);
        assertStatus(HttpStatus.NOT_FOUND, () -> invites.revoke(mine.inviteId()));
        signIn(member);
        assertTrue(invites.revoke(mine.inviteId()).revoked());
        CreatedInvite second = link(member, TeamRole.MEMBER);
        signIn(leader);
        assertTrue(invites.revoke(second.inviteId()).revoked());
        CreatedInvite third = link(member, TeamRole.MEMBER);
        signIn(manager);
        assertTrue(invites.revoke(third.inviteId()).revoked());
        assertStatus(HttpStatus.NOT_FOUND, () -> invites.revoke(-1L));
        assertTrue(invites.listForTeam(teamId).isEmpty());
    }

    @Test
    void workspaceListingCountsPendingRequestsOnlyForPeopleWhoCanManage() {
        accept(outsider, link(member, TeamRole.MEMBER).token());
        accept(newUser("o2"), link(member, TeamRole.MEMBER).token());
        assertEquals(2, pendingFor(manager));
        assertEquals(2, pendingFor(leader));
        assertEquals(0, pendingFor(member));
        assertEquals(0, pendingFor(viewer));
    }

    private int pendingFor(Users who) {
        signIn(who);
        List<WorkSpaceResponse> list = workspaceService.getMyWorkspaces();
        TeamResponse t = list.stream().flatMap(w -> w.getTeams().stream())
                .filter(x -> x.getTeamId().equals(teamId)).findFirst().orElseThrow();
        return t.getPendingRequests();
    }

    @Test
    void boardCarriesTheShareFlags() {
        signIn(leader);
        BoardResponse l = boardService.findBoards(boardId);
        assertTrue(l.getCanShare());
        assertTrue(l.getCanInviteDirectly());
        assertEquals(List.of(TeamRole.MEMBER, TeamRole.VIEWER), l.getGrantableRoles());
        signIn(member);
        BoardResponse m = boardService.findBoards(boardId);
        assertTrue(m.getCanShare());
        assertFalse(m.getCanInviteDirectly());
        assertEquals(List.of(TeamRole.MEMBER, TeamRole.VIEWER), m.getGrantableRoles());
        signIn(viewer);
        BoardResponse v = boardService.findBoards(boardId);
        assertTrue(v.getCanShare());
        assertFalse(v.getCanInviteDirectly());
        assertEquals(List.of(TeamRole.VIEWER), v.getGrantableRoles());
        signIn(manager);
        assertTrue(boardService.findBoards(boardId).getCanInviteDirectly());
    }

    // ── Cascades ─────────────────────────────────────────────
    @Test
    void removingAMemberDeletesTheirLinksForThatTeamOnly() {
        CreatedInvite theirs = link(member, TeamRole.MEMBER);
        CreatedInvite others = link(leader, TeamRole.MEMBER);
        signIn(manager);
        TeamMemberCreateReq req = new TeamMemberCreateReq();
        req.setUserId(member.getUserId());
        req.setTeamId(teamId);
        membersService.removeMembers(req);
        assertTrue(inviteRepo.findById(theirs.inviteId()).isEmpty());
        assertTrue(inviteRepo.findById(others.inviteId()).isPresent());
    }

    @Test
    void deletingABoardKeepsRequestsWithoutALandingPlace() {
        // A second board so the team keeps one; the requester used a link of the board that will be deleted.
        CreatedInvite created = link(member, TeamRole.MEMBER);
        Long requestId = accept(outsider, created.token()).requestId();
        signIn(manager);
        boardService.deleteBoard(boardId);
        assertTrue(inviteRepo.findById(created.inviteId()).isEmpty());
        JoinRequest r = requestRepo.findById(requestId).orElseThrow();
        assertEquals(JoinRequestStatus.PENDING, r.getStatus());
        boardId = null;
        signIn(outsider);
        assertNull(requests.mine().get(0).boardId());
        signIn(leader);
        assertNull(requests.listForTeam(teamId).get(0).boardId());
    }

    @Test
    void deletingATeamWithLinksAndRequestsWorks() {
        var other = new com.collabKanban.Kanban.DTO.CreateTeamReq();
        other.setTeamName("Doomed");
        other.setWorkSpaceId(wsId);
        signIn(manager);
        Long doomed = teamService.createTeam(other).getTeamId();
        var b = new com.collabKanban.Kanban.DTO.CreateBoardReq();
        b.setName("DoomedBoard");
        b.setWorkspaceId(wsId);
        b.setTeamId(doomed);
        Long doomedBoard = boardService.createBoard(b).getBoardId();
        seed(doomed, member, TeamRole.MEMBER);
        signIn(member);
        CreatedInvite c = invites.create(new CreateInviteReq(doomedBoard, TeamRole.MEMBER, null, null));
        accept(outsider, c.token());
        signIn(manager);
        teamService.deleteTeam(doomed, "Doomed");
        assertTrue(inviteRepo.findById(c.inviteId()).isEmpty());
        assertTrue(requestRepo.findAll().stream().noneMatch(r -> r.getTeam().getTeamId().equals(doomed)));
    }

    @Test
    void deletingTheWorkspaceWithLinksAndRequestsWorks() {
        CreatedInvite c = link(member, TeamRole.MEMBER);
        accept(outsider, c.token());
        link(leader, TeamRole.MEMBER);
        signIn(manager);
        workspaceService.deleteWorkspace(wsId);
        assertTrue(inviteRepo.findById(c.inviteId()).isEmpty());
        assertNull(requestRepo.findAll().stream().filter(r -> r.getInvited().getUserId().equals(outsider.getUserId())).findAny().orElse(null));
        wsId = null;
    }

    @Test
    void deletingAnAccountWithLinksAndRequestsWorks() {
        CreatedInvite c = link(member, TeamRole.MEMBER);
        Long requestId = accept(outsider, c.token()).requestId();
        // The requester deletes their account: their request goes.
        signIn(outsider);
        userService.deleteUser(outsider.getUserId());
        assertTrue(requestRepo.findById(requestId).isEmpty());
        // The link creator deletes theirs: their links go, and so do requests they decided (decided_by -> null).
        Users second = newUser("second");
        Long rid = accept(second, link(member, TeamRole.MEMBER).token()).requestId();
        JoinRequest r = requestRepo.findById(rid).orElseThrow();
        signIn(leader);
        requests.reject(rid, new RejectReq(r.getVersion()));
        userService.deleteUser(leader.getUserId());
        assertNull(requestRepo.findById(rid).orElseThrow().getDecidedBy());
        CreatedInvite memberLink = link(member, TeamRole.MEMBER);
        signIn(member);
        userService.deleteUser(member.getUserId());
        assertEquals("INVALID", accept(newUser("late"), memberLink.token()).outcome());
        assertTrue(inviteRepo.findAll().stream().noneMatch(i -> i.getCreatedBy().getUserId().equals(member.getUserId())));
    }

    // ── Cleanup ──────────────────────────────────────────────
    @Autowired InviteCleanupJob cleanup;

    @Test
    void cleanupDeletesOnlyWhatItShould() {
        Instant now = Instant.now();
        CreatedInvite live = link(leader, TeamRole.MEMBER);
        CreatedInvite justExpired = link(leader, TeamRole.MEMBER);
        CreatedInvite longExpired = link(leader, TeamRole.MEMBER);
        CreatedInvite revokedFresh = link(leader, TeamRole.MEMBER);
        CreatedInvite revokedOld = link(leader, TeamRole.MEMBER);
        setExpiry(justExpired.inviteId(), now.minus(Duration.ofDays(1)));
        setExpiry(longExpired.inviteId(), now.minus(Duration.ofDays(8)));
        signIn(leader);
        invites.revoke(revokedFresh.inviteId());
        invites.revoke(revokedOld.inviteId());
        var old = inviteRepo.findById(revokedOld.inviteId()).orElseThrow();
        old.setCreatedAt(now.minus(Duration.ofDays(9)));
        inviteRepo.save(old);

        var team = teamRepo.findByteamId(teamId);
        JoinRequest expiredReq = request(team, "e1", JoinRequestStatus.PENDING, now.minusSeconds(60));
        JoinRequest expiredRejected = request(team, "e2", JoinRequestStatus.REJECTED, now.minusSeconds(60));
        JoinRequest livePending = request(team, "e3", JoinRequestStatus.PENDING, now.plus(Duration.ofDays(1)));
        JoinRequest liveRejected = request(team, "e4", JoinRequestStatus.REJECTED, now.plus(Duration.ofDays(1)));

        cleanup.scheduled(); // the entry point the cron really calls, not run() on the side

        assertTrue(inviteRepo.findById(live.inviteId()).isPresent());
        assertTrue(inviteRepo.findById(justExpired.inviteId()).isPresent(), "expired less than 7 days ago stays");
        assertTrue(inviteRepo.findById(revokedFresh.inviteId()).isPresent());
        assertTrue(inviteRepo.findById(longExpired.inviteId()).isEmpty());
        assertTrue(inviteRepo.findById(revokedOld.inviteId()).isEmpty());
        assertTrue(requestRepo.findById(expiredReq.getId()).isEmpty());
        assertTrue(requestRepo.findById(expiredRejected.getId()).isEmpty());
        assertTrue(requestRepo.findById(livePending.getId()).isPresent());
        assertTrue(requestRepo.findById(liveRejected.getId()).isPresent());
    }

    private void setExpiry(Long inviteId, Instant when) {
        var row = inviteRepo.findById(inviteId).orElseThrow();
        row.setExpiresAt(when);
        inviteRepo.save(row);
    }

    private JoinRequest request(com.collabKanban.Kanban.Team.Team team, String label, JoinRequestStatus status, Instant expires) {
        JoinRequest r = new JoinRequest();
        r.setInvited(newUser(label));
        r.setTeam(team);
        r.setRequestedRole(TeamRole.VIEWER);
        r.setStatus(status);
        r.setExpiresAt(expires);
        return requestRepo.save(r);
    }

    // ── Review fixes ─────────────────────────────────────────
    @Test
    void aLinkQueuesAtMost10PendingRequests() {
        CreatedInvite created = link(member, TeamRole.MEMBER);
        for (int i = 0; i < InviteService.MAX_PENDING_PER_LINK; i++) {
            assertEquals("PENDING", accept(newUser("q" + i), created.token()).outcome());
        }
        Users late = newUser("late");
        Accepted a = accept(late, created.token());
        assertEquals("LIMITED", a.outcome());
        assertNull(a.requestId());
        // Another link of the same team still works.
        assertEquals("PENDING", accept(late, link(member, TeamRole.MEMBER).token()).outcome());
    }

    @Test
    void aCreatorMayHaveAtMost50LiveLinksPerTeam() {
        for (int i = 0; i < InviteService.MAX_LIVE_LINKS_PER_CREATOR; i++) {
            link(viewer, TeamRole.VIEWER);
        }
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> link(viewer, TeamRole.VIEWER));
        assertEquals(403, e.getStatusCode().value());
        assertEquals("You have too many active links for this team. Revoke some first.", e.getReason());
        // Someone else is unaffected, and revoking frees a slot.
        link(member, TeamRole.VIEWER);
        signIn(viewer);
        invites.revoke(invites.listForTeam(teamId).stream()
                .filter(i -> i.createdBy().userId().equals(viewer.getUserId())).findFirst().orElseThrow().inviteId());
        link(viewer, TeamRole.VIEWER);
    }

    @Test
    void revokingALinkDeletesItsPendingRequestsOnly() {
        CreatedInvite doomed = link(member, TeamRole.MEMBER);
        CreatedInvite other = link(member, TeamRole.MEMBER);
        Long viaDoomed = accept(newUser("p1"), doomed.token()).requestId();
        Long viaOther = accept(newUser("p2"), other.token()).requestId();
        signIn(member);
        invites.revoke(doomed.inviteId());
        assertTrue(requestRepo.findById(viaDoomed).isEmpty());
        assertTrue(requestRepo.findById(viaOther).isPresent());
    }

    @Test
    void revokeDoesNotOverwriteTheUseCount() {
        CreatedInvite created = link(leader, TeamRole.MEMBER);
        accept(outsider, created.token());
        signIn(leader);
        invites.revoke(created.inviteId());
        BoardInvite row = inviteRepo.findById(created.inviteId()).orElseThrow();
        assertTrue(row.isRevoked());
        assertEquals(1, row.getUseCount());
    }

    @Test
    void addingSomeoneByHandClearsTheirRequestAndTheyAreNotCounted() {
        var other = new com.collabKanban.Kanban.DTO.CreateTeamReq();
        other.setTeamName("Elsewhere");
        other.setWorkSpaceId(wsId);
        signIn(manager);
        Long elsewhere = teamService.createTeam(other).getTeamId();
        seed(elsewhere, outsider, TeamRole.MEMBER); // now in the workspace, so a manager may add them to Core
        Long id = accept(outsider, link(member, TeamRole.MEMBER).token()).requestId();
        assertEquals(1, pendingFor(manager));

        signIn(manager);
        TeamMemberCreateReq add = new TeamMemberCreateReq();
        add.setUserId(outsider.getUserId());
        add.setTeamId(teamId);
        membersService.addMembers(add);
        assertTrue(requestRepo.findById(id).isEmpty());
        assertEquals(0, pendingFor(manager));
    }

    @Test
    void aPendingRequestOfSomeoneAlreadyOnTheTeamIsNotCounted() {
        accept(outsider, link(member, TeamRole.MEMBER).token());
        assertEquals(1, pendingFor(manager));
        seed(teamId, outsider, TeamRole.VIEWER); // added behind the service's back: the row is left over
        assertEquals(0, pendingFor(manager));
        signIn(manager);
        assertTrue(requests.listForTeam(teamId).isEmpty());
    }

    @Autowired com.collabKanban.Kanban.WorkSpace.WorkspaceMemberService workspaceMemberService;

    @Test
    void whenACreatorIsRemovedAsManagerTheirLinksStopWorking() {
        Users soloManager = newUser("soloManager");
        signIn(manager);
        var other = new com.collabKanban.Kanban.DTO.CreateTeamReq();
        other.setTeamName("Elsewhere");
        other.setWorkSpaceId(wsId);
        seed(teamService.createTeam(other).getTeamId(), soloManager, TeamRole.MEMBER); // in the workspace, not on Core
        workspaceMemberService.addManager(wsId, soloManager.getUserId());
        CreatedInvite created = link(soloManager, TeamRole.MEMBER);
        assertEquals("READY", preview(outsider, created.token()).outcome());
        signIn(manager);
        workspaceMemberService.removeManager(wsId, soloManager.getUserId());
        // They are neither a manager nor on the team: the link is dead, whatever the row still says.
        assertEquals("INVALID", preview(outsider, created.token()).outcome());
        assertEquals("INVALID", accept(outsider, created.token()).outcome());
        assertNull(roleOf(outsider));
    }
}
