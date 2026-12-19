package com.collabKanban.Kanban.DTO;

import com.collabKanban.Kanban.Boards.ColumnType;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
public class CreateColumReq {

    private String name;
    private  Long boardId;
    private Long position;
    // Required: To do, In progress or Done. The name is free text and decides nothing.
    private ColumnType type;
}
