package com.collabKanban.Kanban.Team;

import com.collabKanban.Kanban.UserSpace.Users;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;

public interface TeamRepo extends JpaRepository<Team,Long> {

    Team findByteamId(Long id);

    /**
     * Locks the team row for the rest of the transaction. Every change that can
     * remove a Team Leader takes this lock before it recounts the leaders, so two
     * leaders stepping down at the same moment cannot both pass the check.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT t FROM Team t WHERE t.teamId = :teamId")
    Optional<Team> lockTeam(@Param("teamId") Long teamId);


    @Transactional
    @Modifying(clearAutomatically = true)  // if any deleted entities is loaded into persitence context , any subsequent  operations may  acces the inconsistent data, clear autmoatically clears the persitence context after execution
    @Query("DELETE FROM TeamMembers t where t.teams=:team and t.members=:user")
    void deleteByUserandTeam(Users user, Team team);

    /**
     * Recomputes the cached head count from the real rows. Callers hold the team's row lock
     * ({@link #lockTeam}), so the count cannot race, and no versioned entity is saved back with a stale
     * version (which would be a spurious 409).
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE Team t SET t.count = (SELECT CAST(COUNT(m) AS integer) FROM TeamMembers m WHERE m.teams = t) WHERE t.teamId = :teamId")
    void recount(@Param("teamId") Long teamId);

    /** Teams of the given workspaces with their members and the members' users, in one query. */
    @Query("SELECT DISTINCT t FROM Team t LEFT JOIN FETCH t.teamMembers tm LEFT JOIN FETCH tm.members WHERE t.workspaces IN :workspaces")
    List<Team> findAllWithMembers(@Param("workspaces") java.util.Collection<com.collabKanban.Kanban.WorkSpace.Workspace> workspaces);
}
