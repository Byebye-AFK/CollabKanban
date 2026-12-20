package com.collabKanban.Kanban.DTO;

import com.collabKanban.Kanban.Team.TeamRole;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
public class TeamMemberCreateReq {

    private Long userId;
    private Long teamId;
    // Optional on add (defaults to MEMBER); ignored on remove.
    private TeamRole role;

}
