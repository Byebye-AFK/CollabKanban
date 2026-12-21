package com.collabKanban.Kanban.Access;

import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.Workspace;
import com.collabKanban.Kanban.WorkSpace.WorkspaceMemberRepo;
import org.springframework.stereotype.Service;

import java.util.Objects;

/**
 * The only place that decides who may do what. The user is always passed in,
 * never read from the SecurityContext, so the same rules serve HTTP requests
 * (WorkspaceAccess) and STOMP frames (StompAuthInterceptor), which have no
 * SecurityContext. Methods answer yes/no, never throw, and are null-safe.
 *
 * Roles: a workspace has managers; a team has TEAM_LEADER, MEMBER and VIEWER.
 *  - read a board: manager of its workspace, or any role on its team.
 *  - edit a board: manager, or TEAM_LEADER / MEMBER on its team.
 *  - manage a team, create or delete its boards: manager, or its TEAM_LEADER.
 *  - create or delete a team, manage the workspace: manager.
 *  - delete the workspace: its owner (any manager if the owner is gone).
 *
 * The static helpers hold the same rules for callers that already know the
 * facts (a workspace listing), so no rule is written twice.
 */
@Service
public class AccessPolicy {

    private final WorkspaceMemberRepo workspaceMemberRepo;
    private final TeamMemberRepo teamMemberRepo;

    public AccessPolicy(WorkspaceMemberRepo workspaceMemberRepo, TeamMemberRepo teamMemberRepo) {
        this.workspaceMemberRepo = workspaceMemberRepo;
        this.teamMemberRepo = teamMemberRepo;
    }

    // ── The rules, stated once, on known facts ───────────────────
    public static boolean canRead(boolean manager, TeamRole role) {
        return manager || role != null;
    }

    public static boolean canEdit(boolean manager, TeamRole role) {
        return manager || role == TeamRole.TEAM_LEADER || role == TeamRole.MEMBER;
    }

    /** Manage the team's people, create and delete its boards. */
    public static boolean canManage(boolean manager, TeamRole role) {
        return manager || role == TeamRole.TEAM_LEADER;
    }

    /** Roles a person may put on a share link: a VIEWER only VIEWER, never TEAM_LEADER; nothing for outsiders. */
    public static java.util.List<TeamRole> grantableRoles(boolean manager, TeamRole role) {
        if (manager || role == TeamRole.TEAM_LEADER || role == TeamRole.MEMBER) {
            return java.util.List.of(TeamRole.MEMBER, TeamRole.VIEWER);
        }
        if (role == TeamRole.VIEWER) {
            return java.util.List.of(TeamRole.VIEWER);
        }
        return java.util.List.of();
    }

    /** Anyone who may give some role may create a share link. */
    public static boolean canShare(boolean manager, TeamRole role) {
        return !grantableRoles(manager, role).isEmpty();
    }

    /** A link made by this person joins people at once (instead of asking a Team Leader). */
    public static boolean canInviteDirectly(boolean manager, TeamRole role) {
        return canManage(manager, role);
    }

    /** The workspace owner may delete; once there is no owner (account deleted), any manager may. */
    public static boolean canDeleteWorkspace(boolean manager, boolean owner, boolean hasOwner) {
        return hasOwner ? owner : manager;
    }

    // ── Facts from the database ──────────────────────────────────
    public boolean isManager(Users user, Workspace workspace) {
        return user != null && workspace != null && workspaceMemberRepo.existsByUserAndWorkspace(user, workspace);
    }

    /** The user's role on the team, or null if not on it. */
    public TeamRole teamRole(Users user, Team team) {
        if (user == null || team == null) {
            return null;
        }
        return teamMemberRepo.findRole(user, team);
    }

    /** Manager of the workspace, or on any of its teams. */
    public boolean isWorkspaceMember(Users user, Workspace workspace) {
        return user != null && workspace != null && workspaceMemberRepo.isWorkspaceMember(user, workspace);
    }

    public boolean isOwner(Users user, Workspace workspace) {
        return user != null && workspace != null && workspace.getOwner() != null
                && Objects.equals(workspace.getOwner().getUserId(), user.getUserId());
    }

    // ── Decisions ────────────────────────────────────────────────
    public boolean canReadBoard(Users user, Board board) {
        if (user == null || board == null) {
            return false;
        }
        return canRead(isManager(user, board.getWorkspace()), teamRole(user, board.getTeam()));
    }

    public boolean canEditBoard(Users user, Board board) {
        if (user == null || board == null) {
            return false;
        }
        return canEdit(isManager(user, board.getWorkspace()), teamRole(user, board.getTeam()));
    }

    public boolean canDeleteBoard(Users user, Board board) {
        return board != null && canManageTeam(user, board.getTeam());
    }

    public boolean canManageTeam(Users user, Team team) {
        if (user == null || team == null) {
            return false;
        }
        return canManage(isManager(user, team.getWorkspaces()), teamRole(user, team));
    }

    public boolean canCreateBoardIn(Users user, Team team) {
        return canManageTeam(user, team);
    }

    public boolean canCreateTeam(Users user, Workspace workspace) {
        return isManager(user, workspace);
    }

    public boolean canDeleteTeam(Users user, Team team) {
        return team != null && isManager(user, team.getWorkspaces());
    }

    public boolean canManageWorkspace(Users user, Workspace workspace) {
        return isManager(user, workspace);
    }

    public boolean canDeleteWorkspace(Users user, Workspace workspace) {
        if (user == null || workspace == null) {
            return false;
        }
        return canDeleteWorkspace(isManager(user, workspace), isOwner(user, workspace), workspace.getOwner() != null);
    }
}
