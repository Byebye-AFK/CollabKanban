package com.collabKanban.Kanban.Boards;

/** Published when a board's setup changes (column type, Kanban mode), so open clients reload it. */
public record BoardChangedEvent(Long boardId, String change) {
}
