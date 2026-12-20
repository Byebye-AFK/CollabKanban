package com.collabKanban.Kanban.Access;

import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.Team.TeamRepo;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.Workspace;
import com.collabKanban.Kanban.WorkSpace.WorkspaceMemberRepo;
import com.collabKanban.Kanban.WorkSpace.WorkspaceRepo;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * Keeps two invariants: every team has a Team Leader, every workspace has a manager.
 *
 * Each guard first locks the team (or workspace) row with a pessimistic write
 * lock, then recounts inside the same transaction. Two leaders stepping down at
 * the same moment therefore queue up on the lock, and the second one sees the
 * first one's change and is refused. Callers invoke a guard inside their own
 * transaction, before making the change.
 */
@Service
public class LeadershipService {

    static final String LAST_LEADER = "A team needs at least one Team Leader. Make someone else Team Leader first.";
    static final String LAST_MANAGER = "A workspace needs at least one manager.";
    static final String OWNER_STAYS = "The workspace owner cannot be removed.";

    private final TeamRepo teamRepo;
    private final TeamMemberRepo teamMemberRepo;
    private final WorkspaceRepo workspaceRepo;
    private final WorkspaceMemberRepo workspaceMemberRepo;

    public LeadershipService(TeamRepo teamRepo, TeamMemberRepo teamMemberRepo,
                             WorkspaceRepo workspaceRepo, WorkspaceMemberRepo workspaceMemberRepo) {
        this.teamRepo = teamRepo;
        this.teamMemberRepo = teamMemberRepo;
        this.workspaceRepo = workspaceRepo;
        this.workspaceMemberRepo = workspaceMemberRepo;
    }

    /**
     * Call before demoting, removing, or letting {@code target} leave the team.
     * Refuses (409) when target is the team's only Team Leader.
     */
    @Transactional
    public void guardLeaderLoss(Team team, Users target) {
        lockTeam(team.getTeamId());
        if (teamMemberRepo.findRole(target, team) != TeamRole.TEAM_LEADER) {
            return;
        }
        if (teamMemberRepo.countByTeamsAndRole(team, TeamRole.TEAM_LEADER) <= 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, LAST_LEADER);
        }
    }

    /**
     * Call before removing {@code target} from the workspace's managers.
     * Refuses (409) for the owner, and for the last manager.
     */
    @Transactional
    public void guardManagerRemoval(Workspace workspace, Users target) {
        lockWorkspace(workspace.getWorkspaceId());
        // Read under the lock, from the row, not from a possibly stale entity.
        Long ownerId = workspaceRepo.findOwnerId(workspace.getWorkspaceId()).orElse(null);
        if (ownerId != null && Objects.equals(ownerId, target.getUserId())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, OWNER_STAYS);
        }
        if (workspaceMemberRepo.countByWorkspace(workspace) <= 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, LAST_MANAGER);
        }
    }

    /**
     * Call before deleting an account. Locks every team the user leads and every
     * workspace they manage (lowest id first, so two deletions cannot deadlock),
     * then refuses (409, naming them) if they are the only leader or manager anywhere.
     *
     * One exception: a team whose only member is this sole Team Leader and that has no boards would be
     * left empty and unreachable, so it is not a reason to refuse. Its id is returned and the caller
     * deletes the team together with the account.
     *
     * @return ids of the teams to delete with the account
     */
    @Transactional
    public List<Long> guardAccountDeletion(Users user) {
        List<String> soleLeaderOf = new ArrayList<>();
        List<Long> emptyTeams = new ArrayList<>();
        for (Team led : teamMemberRepo.findTeamsLedBy(user)) {
            Team locked = lockTeam(led.getTeamId());
            if (teamMemberRepo.countByTeamsAndRole(locked, TeamRole.TEAM_LEADER) > 1) {
                continue;
            }
            boolean onlyMember = teamMemberRepo.countByTeams(locked) <= 1;
            boolean noBoards = locked.getBoards() == null || locked.getBoards().isEmpty();
            if (onlyMember && noBoards) {
                emptyTeams.add(locked.getTeamId());
            } else {
                soleLeaderOf.add(locked.getName());
            }
        }
        List<String> soleManagerOf = new ArrayList<>();
        for (Workspace managed : workspaceMemberRepo.findWorkspacesManagedBy(user)) {
            Workspace locked = lockWorkspace(managed.getWorkspaceId());
            if (workspaceMemberRepo.countByWorkspace(locked) <= 1) {
                soleManagerOf.add(locked.getName());
            }
        }
        if (soleLeaderOf.isEmpty() && soleManagerOf.isEmpty()) {
            return emptyTeams;
        }
        List<String> parts = new ArrayList<>();
        if (!soleLeaderOf.isEmpty()) {
            parts.add("You are the only Team Leader of: " + String.join(", ", soleLeaderOf) + ".");
        }
        if (!soleManagerOf.isEmpty()) {
            parts.add("You are the only manager of: " + String.join(", ", soleManagerOf) + ".");
        }
        parts.add("Hand over before deleting your account.");
        throw new ResponseStatusException(HttpStatus.CONFLICT, String.join(" ", parts));
    }

    private Team lockTeam(Long teamId) {
        return teamRepo.lockTeam(teamId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Team not found"));
    }

    private Workspace lockWorkspace(Long workspaceId) {
        return workspaceRepo.lockWorkspace(workspaceId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Workspace not found"));
    }
}
