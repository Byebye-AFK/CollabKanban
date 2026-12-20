package com.collabKanban.Kanban.WorkSpace;

import com.collabKanban.Kanban.Access.AccessChangedEvent;
import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Access.LeadershipService;
import com.collabKanban.Kanban.Response.UserResponse;
import com.collabKanban.Kanban.Team.TeamMapper;
import com.collabKanban.Kanban.UserSpace.UserRepo;
import com.collabKanban.Kanban.UserSpace.Users;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

/**
 * Workspace managers. A workspace has no other membership rows: everyone else
 * is in a workspace only through the teams they are on.
 */
@Service
public class WorkspaceMemberService {

    private static final Logger log = LoggerFactory.getLogger(WorkspaceMemberService.class);

    private final WorkspaceMemberRepo workspaceMemberRepo;
    private final WorkspaceRepo workspaceRepo;
    private final UserRepo userRepo;
    private final WorkspaceAccess access;
    private final AccessPolicy policy;
    private final LeadershipService leadership;
    private final ApplicationEventPublisher events;

    public WorkspaceMemberService(WorkspaceMemberRepo workspaceMemberRepo, UserRepo userRepo,
                                  WorkspaceRepo workspaceRepo, WorkspaceAccess access,
                                  AccessPolicy policy, LeadershipService leadership,
                                  ApplicationEventPublisher events) {
        this.workspaceMemberRepo = workspaceMemberRepo;
        this.workspaceRepo = workspaceRepo;
        this.userRepo = userRepo;
        this.access = access;
        this.policy = policy;
        this.leadership = leadership;
        this.events = events;
    }

    // ── Adding a manager ───────────────────────────────────────
    // A manager may promote someone who is already in the workspace. The
    // duplicate pre-check gives a clear 409; the table's unique constraint
    // stays as the backstop for a concurrent request.
    @Transactional
    public List<UserResponse> addManager(Long workspaceId, Long userId) {
        Workspace workspace = loadWorkspace(workspaceId, userId);
        access.requireManager(workspace);
        // The caller's right is checked first; an unknown id then looks exactly like "not in this workspace".
        Users user = userRepo.findById(userId).orElse(null);
        if (user == null || !policy.isWorkspaceMember(user, workspace)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "That person is not in this workspace");
        }
        if (workspaceMemberRepo.existsByUserAndWorkspace(user, workspace)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "That person is already a manager");
        }

        WorkspaceMembers row = new WorkspaceMembers();
        row.setWorkspace(workspace);
        row.setUser(user);
        row.setRole(WorkspaceRole.MANAGER);
        workspaceMemberRepo.save(row);

        log.info("manager_added workspace={} user={} by={}", workspaceId, userId, access.currentUser().getUserId());
        events.publishEvent(new AccessChangedEvent(userId));
        return managersOf(workspace);
    }

    // ── Removing a manager ─────────────────────────────────────
    // A manager may remove another manager, or step down. The owner can never
    // be removed and the last manager never goes (LeadershipService).
    @Transactional
    public List<UserResponse> removeManager(Long workspaceId, Long userId) {
        Workspace workspace = loadWorkspace(workspaceId, userId);
        access.requireManager(workspace);
        Users user = userRepo.findById(userId).orElse(null);
        WorkspaceMembers row = user == null ? null
                : workspaceMemberRepo.findByUserAndWorkspace(user, workspace).orElse(null);
        if (row == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "That person is not a manager of this workspace");
        }
        leadership.guardManagerRemoval(workspace, user);

        // The workspace cascades to its members; drop the row from the
        // collection too, or the flush would save it again.
        if (workspace.getMembers() != null) {
            workspace.getMembers().removeIf(existing -> existing == row
                    || (existing.getWorkspacMemberId() != null
                        && existing.getWorkspacMemberId().equals(row.getWorkspacMemberId())));
        }
        workspaceMemberRepo.delete(row);
        workspaceMemberRepo.flush();

        log.info("manager_removed workspace={} user={} by={}", workspaceId, userId, access.currentUser().getUserId());
        events.publishEvent(new AccessChangedEvent(userId));
        return managersOf(workspace);
    }

    private Workspace loadWorkspace(Long workspaceId, Long userId) {
        if (workspaceId == null || userId == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "workspace id and userId are required");
        }
        return workspaceRepo.findById(workspaceId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Workspace not found"));
    }

    private List<UserResponse> managersOf(Workspace workspace) {
        return workspaceMemberRepo.findManagers(workspace).stream().map(TeamMapper::toUserResponse).toList();
    }
}
