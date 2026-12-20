package com.collabKanban.Kanban.Access;

import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.Role;
import com.collabKanban.Kanban.WorkSpace.Workspace;
import com.collabKanban.Kanban.WorkSpace.WorkspaceMemberRepo;
import org.springframework.stereotype.Service;

import java.util.EnumSet;
import java.util.Set;

/**
 * Pure access decisions. The user is always passed in, never read from the
 * SecurityContext, so the same rules serve HTTP requests (WorkspaceAccess)
 * and STOMP frames (StompAuthInterceptor), which have no SecurityContext.
 *
 * Rules:
 *  - read a board / workspace: any workspace role.
 *  - edit a board: OWNER, ADMIN or MEMBER; on a team board a MEMBER must also
 *    be on that team (OWNER and ADMIN may edit every board).
 *  - manage a workspace (people): OWNER or ADMIN.
 *
 * Methods answer yes/no and never throw; callers choose the HTTP error.
 */
@Service
public class AccessPolicy {

    public static final Set<Role> EDITORS = EnumSet.of(Role.OWNER, Role.ADMIN, Role.MEMBER);
    public static final Set<Role> MANAGERS = EnumSet.of(Role.OWNER, Role.ADMIN);

    private final WorkspaceMemberRepo workspaceMemberRepo;
    private final TeamMemberRepo teamMemberRepo;

    public AccessPolicy(WorkspaceMemberRepo workspaceMemberRepo, TeamMemberRepo teamMemberRepo) {
        this.workspaceMemberRepo = workspaceMemberRepo;
        this.teamMemberRepo = teamMemberRepo;
    }

    /** The user's role in the workspace, or null if not a member. */
    public Role roleIn(Users user, Workspace workspace) {
        if (user == null || workspace == null) {
            return null;
        }
        return workspaceMemberRepo.getRoleOfMember(user, workspace);
    }

    public boolean canReadBoard(Users user, Board board) {
        return board != null && roleIn(user, board.getWorkspace()) != null;
    }

    public boolean canEditBoard(Users user, Board board) {
        if (board == null) {
            return false;
        }
        Role role = roleIn(user, board.getWorkspace());
        if (role == null || !EDITORS.contains(role)) {
            return false;
        }
        Team team = board.getTeam();
        if (team == null || MANAGERS.contains(role)) {
            return true;
        }
        return teamMemberRepo.existsByMembersAndTeams(user, team);
    }

    public boolean canManageWorkspace(Users user, Workspace workspace) {
        Role role = roleIn(user, workspace);
        return role != null && MANAGERS.contains(role);
    }
}
