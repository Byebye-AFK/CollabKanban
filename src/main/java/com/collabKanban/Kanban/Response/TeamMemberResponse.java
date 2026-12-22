package com.collabKanban.Kanban.Response;

import com.collabKanban.Kanban.Team.TeamRole;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;

/** One person on a team, with their role there. */
@Getter
@Setter
public class TeamMemberResponse {
    private Long userId;
    private String userName;
    private String userEmail;
    private String avatarPath;
    private TeamRole role;
    private Instant addedAt;
}
