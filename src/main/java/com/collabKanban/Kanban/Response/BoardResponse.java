package com.collabKanban.Kanban.Response;

import lombok.Getter;
import lombok.Setter;

import java.util.List;

@Getter
@Setter
public class BoardResponse {
    private Long teamId;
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
