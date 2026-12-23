package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Boards.ColumnType;
import com.collabKanban.Kanban.Response.CardResponse;
import com.collabKanban.Kanban.UserSpace.Users;

import java.time.Instant;
import java.util.List;

/** Request and response shapes of the whiteboard endpoints (the JSON names are the contract). */
public final class WhiteboardDtos {

    private WhiteboardDtos() {
    }

    // ── Requests ─────────────────────────────────────────────
    public record NewTask(String name, String description) {
    }

    public record AddTasksReq(List<NewTask> tasks) {
    }

    /** A field that is absent or null is left as it is; a description of "" clears it. */
    public record UpdateTaskReq(String name, String description, Long position, Long version) {
    }

    // ── Responses ────────────────────────────────────────────
    public record Author(Long userId, String userName, String avatarPath) {
    }

    /** {@code status} is the type of the card's column, looked up each time; null for a column without one. */
    public record CardRef(Long cardId, String title, Long columnId, String columnName, ColumnType status) {
    }

    /** {@code card} null means the task is still waiting. */
    public record Item(Long id, Long boardId, String name, String description, Long position, Long version,
                       Instant createdAt, Author createdBy, CardRef card) {

        static Item of(WhiteboardRow row) {
            Author author = row.userId() == null ? null
                    : new Author(row.userId(), row.userName(), Users.avatarPath(row.avatarToken()));
            CardRef card = row.cardId() == null ? null
                    : new CardRef(row.cardId(), row.cardTitle(), row.columnId(), row.columnName(), row.columnType());
            return new Item(row.id(), row.boardId(), row.name(), row.description(), row.position(), row.version(),
                    row.createdAt(), author, card);
        }
    }

    public record Whiteboard(List<Item> items, int limit) {
    }

    public record AddedTasks(List<Item> items) {
    }

    public record Pushed(Item item, CardResponse card) {
    }

    public record Removed(int removed) {
    }
}
