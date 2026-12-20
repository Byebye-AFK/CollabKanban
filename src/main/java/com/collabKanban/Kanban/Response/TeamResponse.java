package com.collabKanban.Kanban.Response;

import com.collabKanban.Kanban.Team.TeamRole;
import lombok.Getter;
import lombok.Setter;

import java.util.List;

@Getter
@Setter
public class TeamResponse {

    private Long teamId;
    private String teamName;
    private int count;
    // The caller's role on this team; null for a manager who is not on it.
    private TeamRole myRole;
    private List<TeamMemberResponse> members;
    private TeamCapabilities capabilities;
    // Unexpired join requests waiting for a decision; 0 unless the caller can manage this team.
    private int pendingRequests;
}
