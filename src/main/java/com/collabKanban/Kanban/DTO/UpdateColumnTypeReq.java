package com.collabKanban.Kanban.DTO;

import com.collabKanban.Kanban.Boards.ColumnType;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
public class UpdateColumnTypeReq {
    private ColumnType type;
}
