package com.collabKanban.Kanban.WorkSpace;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface WorkspaceRepo extends JpaRepository<Workspace,Long> {

    Workspace findByWorkspaceId(Long id);

    /** Locks the workspace row so the manager recount is race-free (see LeadershipService). */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT w FROM Workspace w WHERE w.workspaceId = :workspaceId")
    Optional<Workspace> lockWorkspace(@Param("workspaceId") Long workspaceId);


    /**
     * Account deletion: forget the user as owner. The database would do the same
     * (FK ON DELETE SET NULL), but a workspace already loaded in this session would
     * still point at the deleted user and fail the flush, so it is done explicitly.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE Workspace w SET w.owner = null WHERE w.owner = :user")
    void clearOwner(@Param("user") com.collabKanban.Kanban.UserSpace.Users user);

    /**
     * The owner's user id read straight from the row (a query, never a cached entity), so a guard that holds
     * the workspace lock sees what is really committed. Empty when the workspace has no owner.
     */
    @Query("SELECT w.owner.userId FROM Workspace w WHERE w.workspaceId = :workspaceId AND w.owner IS NOT NULL")
    Optional<Long> findOwnerId(@Param("workspaceId") Long workspaceId);
}
