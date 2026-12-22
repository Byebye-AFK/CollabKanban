package com.collabKanban.Kanban.Team;

import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Response.TeamCapabilities;
import com.collabKanban.Kanban.Response.TeamMemberResponse;
import com.collabKanban.Kanban.Response.TeamResponse;
import com.collabKanban.Kanban.Response.UserResponse;
import com.collabKanban.Kanban.UserSpace.Users;

import java.util.Comparator;
import java.util.List;
import java.util.Objects;

/**
 * Turns a loaded team into its response for one viewer. Pure mapping, no
 * queries: the viewer's role is read from the already loaded members, and the
 * capability flags come from the static rules in {@link AccessPolicy}.
 */
public final class TeamMapper {

    private static final Comparator<TeamMembers> ORDER =
            Comparator.comparing(TeamMembers::getTeamMemberId, Comparator.nullsLast(Comparator.naturalOrder()));

    private TeamMapper() {
    }

    public static TeamResponse toResponse(Team team, Users viewer, boolean viewerIsManager) {
        List<TeamMembers> rows = team.getTeamMembers() == null ? List.of() : team.getTeamMembers();
        TeamRole myRole = roleOf(rows, viewer);

        TeamResponse response = new TeamResponse();
        response.setTeamId(team.getTeamId());
        response.setTeamName(team.getName());
        response.setCount(rows.size());
        response.setMyRole(myRole);
        response.setMembers(rows.stream().sorted(ORDER).map(TeamMapper::toMemberResponse).toList());
        response.setCapabilities(new TeamCapabilities(
                AccessPolicy.canManage(viewerIsManager, myRole),
                AccessPolicy.canManage(viewerIsManager, myRole),
                viewerIsManager));
        return response;
    }

    public static TeamRole roleOf(List<TeamMembers> rows, Users viewer) {
        if (viewer == null || rows == null) {
            return null;
        }
        return rows.stream()
                .filter(row -> row.getMembers() != null
                        && Objects.equals(row.getMembers().getUserId(), viewer.getUserId()))
                .map(TeamMembers::getRole)
                .findFirst()
                .orElse(null);
    }

    public static TeamMemberResponse toMemberResponse(TeamMembers row) {
        Users user = row.getMembers();
        TeamMemberResponse response = new TeamMemberResponse();
        response.setUserId(user.getUserId());
        response.setUserName(user.getName());
        response.setUserEmail(user.getEmail());
        response.setAvatarPath(user.avatarPath());
        response.setRole(row.getRole());
        response.setAddedAt(row.getAddedAt());
        return response;
    }

    public static UserResponse toUserResponse(Users user) {
        UserResponse response = new UserResponse();
        response.setUserId(user.getUserId());
        response.setUserName(user.getName());
        response.setUserEmail(user.getEmail());
        response.setAvatarPath(user.avatarPath());
        return response;
    }
}
