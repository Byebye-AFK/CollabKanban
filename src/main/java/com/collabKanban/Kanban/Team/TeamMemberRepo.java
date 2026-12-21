package com.collabKanban.Kanban.Team;

import com.collabKanban.Kanban.UserSpace.Users;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface TeamMemberRepo extends JpaRepository<TeamMembers,Long> {

    TeamMembers findBymembers(Users member);

    List<TeamMembers> findByteams(Team team);

    boolean existsByMembersAndTeams(Users member, Team team);

    Optional<TeamMembers> findByMembersAndTeams(Users member, Team team);

    long countByTeams(Team team);

    long countByTeamsAndRole(Team team, TeamRole role);

    /** The user's role on the team, or null when they are not on it. */
    @Query("SELECT t.role FROM TeamMembers t WHERE t.members = :user AND t.teams = :team")
    TeamRole findRole(@Param("user") Users user, @Param("team") Team team);

    /** Teams where the user is a Team Leader, lowest id first. */
    @Query("SELECT t.teams FROM TeamMembers t WHERE t.members = :user AND t.role = com.collabKanban.Kanban.Team.TeamRole.TEAM_LEADER ORDER BY t.teams.teamId")
    List<Team> findTeamsLedBy(@Param("user") Users user);

    /** User ids of the team's Team Leaders (ids only, no entities). */
    @Query("SELECT t.members.userId FROM TeamMembers t WHERE t.teams = :team AND t.role = com.collabKanban.Kanban.Team.TeamRole.TEAM_LEADER")
    List<Long> findLeaderIds(@Param("team") Team team);

    /** Every team the user is on, lowest id first. */
    @Query("SELECT t.teams FROM TeamMembers t WHERE t.members = :user ORDER BY t.teams.teamId")
    List<Team> findTeamsOf(@Param("user") Users user);

    /** Account deletion: forget the user as the person who added others (see WorkspaceRepo.clearOwner). */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE TeamMembers t SET t.addedBy = null WHERE t.addedBy = :user")
    void clearAddedBy(@Param("user") Users user);
}
