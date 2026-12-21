package com.collabKanban.Kanban.Invite;

import com.collabKanban.Kanban.Invite.InviteDtos.*;
import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * Share links and join requests. Tokens travel only in request bodies (never a URL), and nothing here logs
 * a body. The rate limiter runs before any work, so a refused call costs no query.
 */
@RestController
public class InviteController {

    private final InviteService invites;
    private final JoinRequestService requests;
    private final InviteRateLimiter limiter;
    private final WorkspaceAccess access;

    public InviteController(InviteService invites, JoinRequestService requests, InviteRateLimiter limiter,
                            WorkspaceAccess access) {
        this.invites = invites;
        this.requests = requests;
        this.limiter = limiter;
        this.access = access;
    }

    @PostMapping("/invites")
    public ResponseEntity<CreatedInvite> create(@RequestBody CreateInviteReq req) {
        limiter.checkCreate(access.currentUser().getUserId());
        return ResponseEntity.ok(invites.create(req));
    }

    @PostMapping("/invites/preview")
    public ResponseEntity<Preview> preview(@RequestBody TokenReq req, HttpServletRequest http) {
        limiter.checkAttempt(access.currentUser().getUserId(), ClientIpFilter.of(http));
        return ResponseEntity.ok(invites.preview(req == null ? null : req.token()));
    }

    @PostMapping("/invites/accept")
    public ResponseEntity<Accepted> accept(@RequestBody TokenReq req, HttpServletRequest http) {
        limiter.checkAttempt(access.currentUser().getUserId(), ClientIpFilter.of(http));
        return ResponseEntity.ok(invites.accept(req == null ? null : req.token()));
    }

    @GetMapping("/teams/{teamId}/invites")
    public ResponseEntity<List<InviteItem>> listInvites(@PathVariable Long teamId) {
        return ResponseEntity.ok(invites.listForTeam(teamId));
    }

    @DeleteMapping("/invites/{id}")
    public ResponseEntity<Revoked> revoke(@PathVariable Long id) {
        return ResponseEntity.ok(invites.revoke(id));
    }

    @GetMapping("/teams/{teamId}/join-requests")
    public ResponseEntity<List<RequestItem>> listRequests(@PathVariable Long teamId) {
        return ResponseEntity.ok(requests.listForTeam(teamId));
    }

    @PostMapping("/join-requests/{id}/approve")
    public ResponseEntity<Approved> approve(@PathVariable Long id, @RequestBody ApproveReq req) {
        return ResponseEntity.ok(requests.approve(id, req));
    }

    @PostMapping("/join-requests/{id}/reject")
    public ResponseEntity<Rejected> reject(@PathVariable Long id, @RequestBody RejectReq req) {
        return ResponseEntity.ok(requests.reject(id, req));
    }

    @GetMapping("/join-requests/status")
    public ResponseEntity<Status> status(@RequestParam Long teamId) {
        return ResponseEntity.ok(requests.status(teamId));
    }

    @GetMapping("/join-requests/mine")
    public ResponseEntity<List<MyRequest>> mine() {
        return ResponseEntity.ok(requests.mine());
    }
}
