package com.collabKanban.Kanban.Response;

import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/** What the caller may do with one team; the client shows or hides controls from these. */
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class TeamCapabilities {
    private Boolean canManageTeam;
    private Boolean canCreateBoard;
    private Boolean canDelete;
}
