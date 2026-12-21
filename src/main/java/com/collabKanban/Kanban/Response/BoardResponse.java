package com.collabKanban.Kanban.Response;

import com.collabKanban.Kanban.Team.TeamRole;
import lombok.Getter;
import lombok.Setter;

import java.util.List;

@Getter
@Setter
public class BoardResponse {
    private Long teamId;
    private String teamName;
    // The caller's role on the board's team (null for a manager who is not on it).
    private TeamRole myRole;
    // Boxed so the JSON names are exactly isManager / canEdit / canManage.
    private Boolean isManager;
    private Boolean canEdit;
    private Boolean canManage;
    // Share links: may the caller make one, would it join people at once, and which roles may it carry.
    private Boolean canShare;
    private Boolean canInviteDirectly;
    private List<TeamRole> grantableRoles;
    private Long boardId;
    private Long position;
    private String name;
    private List<ColumResponse> columns;
    // Kanban mode: when on, the client warns about columns over the limits below.
    private boolean kanbanMode;
    // People on the board's team (0 when the board has no team).
    private int teamSize;
    // Total cards allowed across all TODO columns, and across all IN_PROGRESS columns.
    private int todoLimit;
    private int inProgressLimit;



}
