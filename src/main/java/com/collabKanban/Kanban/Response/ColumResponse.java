package com.collabKanban.Kanban.Response;

import com.collabKanban.Kanban.Boards.ColumnType;
import lombok.Getter;
import lombok.Setter;

import java.util.List;

@Getter
@Setter
public class ColumResponse {
    private Long position;
    private Long columnId;
    private String name;
    // Null only for columns made before types existed; the client asks for one.
    private ColumnType type;
    private List<CardResponse> cards;

}
