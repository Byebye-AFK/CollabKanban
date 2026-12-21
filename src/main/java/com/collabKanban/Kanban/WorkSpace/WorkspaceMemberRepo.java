package com.collabKanban.Kanban.WorkSpace;

import com.collabKanban.Kanban.UserSpace.Users;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

/**
 * Workspace membership rows only hold managers. "Being in a workspace" is
 * derived: a manager row, or a team_members row on any team of the workspace.
 * The two derived queries below are the one place that rule is written.
 */
public interface WorkspaceMemberRepo extends JpaRepository<WorkspaceMembers, Long> {

    boolean existsByUserAndWorkspace(Users user, Workspace workspace);

    Optional<WorkspaceMembers> findByUserAndWorkspace(Users user, Workspace workspace);

    long countByWorkspace(Workspace workspace);

    /** Managers of the workspace, lowest membership id first. */
    @Query("SELECT m.user FROM WorkspaceMembers m WHERE m.workspace = :workspace ORDER BY m.workspacMemberId")
    List<Users> findManagers(@Param("workspace") Workspace workspace);

    /** True when the user is a manager of the workspace or on any of its teams. */
    @Query("""
            SELECT COUNT(w) > 0 FROM Workspace w
            WHERE w = :workspace AND (
                EXISTS (SELECT 1 FROM WorkspaceMembers m WHERE m.workspace = w AND m.user = :user)
                OR EXISTS (SELECT 1 FROM TeamMembers t WHERE t.members = :user AND t.teams.workspaces = w))
            """)
    boolean isWorkspaceMember(@Param("user") Users user, @Param("workspace") Workspace workspace);

    /** Every workspace the user is in (manager, or on one of its teams). */
    @Query("""
            SELECT w FROM Workspace w
            WHERE EXISTS (SELECT 1 FROM WorkspaceMembers m WHERE m.workspace = w AND m.user = :user)
               OR EXISTS (SELECT 1 FROM TeamMembers t WHERE t.members = :user AND t.teams.workspaces = w)
            ORDER BY w.workspaceId
            """)
    List<Workspace> findWorkspacesOf(@Param("user") Users user);

    /** Workspaces where the user is a manager, lowest id first. */
    @Query("SELECT m.workspace FROM WorkspaceMembers m WHERE m.user = :user ORDER BY m.workspace.workspaceId")
    List<Workspace> findWorkspacesManagedBy(@Param("user") Users user);

    /** Everyone in the workspace: managers and all team members, each once. */
    @Query("""
            SELECT u FROM Users u
            WHERE EXISTS (SELECT 1 FROM WorkspaceMembers m WHERE m.workspace = :workspace AND m.user = u)
               OR EXISTS (SELECT 1 FROM TeamMembers t WHERE t.members = u AND t.teams.workspaces = :workspace)
            ORDER BY u.userId
            """)
    List<Users> findEveryoneIn(@Param("workspace") Workspace workspace);
}
