package com.collabKanban.Kanban.Response;

import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/** What the caller may do in one workspace. */
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class WorkspaceCapabilities {
    private Boolean canManageWorkspace;
    private Boolean canDeleteWorkspace;
    private Boolean canCreateTeam;
    private Boolean canCreateBoardWithNewTeam;
}
