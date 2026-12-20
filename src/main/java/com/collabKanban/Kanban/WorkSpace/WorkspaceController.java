package com.collabKanban.Kanban.WorkSpace;

import com.collabKanban.Kanban.DTO.CreateWorkspaceReq;
import com.collabKanban.Kanban.DTO.ManagerReq;
import com.collabKanban.Kanban.Response.UserResponse;
import com.collabKanban.Kanban.Response.WorkSpaceResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.bind.annotation.*;

import java.util.List;

// The caller comes from the SecurityContext (see WorkspaceAccess), so
// neither endpoint reads the Authorization header itself. Failures are
// ResponseStatusExceptions thrown by the service.
@RestController
@RequestMapping("workspace")
public class WorkspaceController {

    private final WorkspaceService workspaceService;
    private final WorkspaceMemberService memberService;

    public WorkspaceController(WorkspaceService workspaceService, WorkspaceMemberService memberService) {
        this.workspaceService = workspaceService;
        this.memberService = memberService;
    }

    @PostMapping("/create")
    public ResponseEntity<WorkSpaceResponse> createsWorkspace(@RequestBody CreateWorkspaceReq req) {
        return ResponseEntity.ok(workspaceService.createWorkspace(req));
    }

    @GetMapping("/mine")
    public ResponseEntity<List<WorkSpaceResponse>> getWorkspace() {
        return ResponseEntity.ok(workspaceService.getMyWorkspaces());
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<WorkSpaceResponse> deleteWorkspace(@PathVariable Long id) {
        return ResponseEntity.ok(workspaceService.deleteWorkspace(id));
    }

    /** Manager only; the target must already be in the workspace. Returns the managers. */
    @PostMapping("/{id}/managers")
    public ResponseEntity<List<UserResponse>> addManager(@PathVariable Long id, @RequestBody ManagerReq req) {
        if (req == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "userId is required");
        }
        return ResponseEntity.ok(memberService.addManager(id, req.getUserId()));
    }

    /** Manager only; never the owner or the last manager. Returns the remaining managers. */
    @DeleteMapping("/{id}/managers/{userId}")
    public ResponseEntity<List<UserResponse>> removeManager(@PathVariable Long id, @PathVariable Long userId) {
        return ResponseEntity.ok(memberService.removeManager(id, userId));
    }
}
