package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Boards.ColumnType;

import java.time.Instant;
import java.util.UUID;

/** One task with its author and card, as the listing query selects it. The last six columns may be null. */
public record WhiteboardRow(Long id, Long boardId, String name, String description, Long position, int x, int y,
                            Long version, Instant createdAt, Long userId, String userName, UUID avatarToken, Long cardId,
                            String cardTitle, Long columnId, String columnName, ColumnType columnType) {
}
