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
    /** {@code x} and {@code y} come together or not at all; without them the server picks a free grid slot. */
    public record NewTask(String name, String description, Integer x, Integer y) {
        public NewTask(String name, String description) {
            this(name, description, null, null);
        }
    }

    public record AddTasksReq(List<NewTask> tasks) {
    }

    /** A field that is absent or null is left as it is; a description of "" clears it. */
    public record UpdateTaskReq(String name, String description, Long position, Long version) {
    }

    public record PlacedCard(Long cardId, Integer x, Integer y) {
    }

    public record PlaceCardsReq(List<PlacedCard> cards) {
    }

    /** Kind and colour are text here so that an unknown one is told apart from a broken request. */
    public record NewShape(String kind, Integer x, Integer y, Integer width, Integer height, String text,
                           String color) {
    }

    public record CreateShapesReq(List<NewShape> shapes) {
    }

    /** A field that is absent or null is left as it is; a text of "" clears it. */
    public record UpdateShapeReq(String text, String color, Long version) {
    }

    public record ItemPlace(Long id, Integer x, Integer y) {
    }

    public record ShapePlace(Long id, Integer x, Integer y, Integer width, Integer height) {
    }

    /** Either list may be left out. */
    public record LayoutReq(List<ItemPlace> items, List<ShapePlace> shapes) {
    }

    /** The type is text for the same reason as a shape's kind. */
    public record EndRef(String type, Long id) {
    }

    public record NewArrow(EndRef from, EndRef to) {
    }

    public record CreateArrowsReq(List<NewArrow> arrows) {
    }

    /** A list that is left out is empty. */
    public record RemoveReq(List<Long> items, List<Long> shapes, List<Long> arrows) {
    }

    // ── Responses ────────────────────────────────────────────
    public record Author(Long userId, String userName, String avatarPath) {
    }

    /** {@code status} is the type of the card's column, looked up each time; null for a column without one. */
    public record CardRef(Long cardId, String title, Long columnId, String columnName, ColumnType status) {
    }

    /** {@code card} null means the task is still waiting. */
    public record Item(Long id, Long boardId, String name, String description, Long position, int x, int y,
                       Long version, Instant createdAt, Author createdBy, CardRef card) {

        static Item of(WhiteboardRow row) {
            Author author = row.userId() == null ? null
                    : new Author(row.userId(), row.userName(), Users.avatarPath(row.avatarToken()));
            CardRef card = row.cardId() == null ? null
                    : new CardRef(row.cardId(), row.cardTitle(), row.columnId(), row.columnName(), row.columnType());
            return new Item(row.id(), row.boardId(), row.name(), row.description(), row.position(), row.x(), row.y(),
                    row.version(), row.createdAt(), author, card);
        }
    }

    public record Shape(Long id, Long boardId, ShapeKind kind, int x, int y, int width, int height, String text,
                        ShapeColor color, Long version) {

        static Shape of(WhiteboardShape s) {
            return new Shape(s.getId(), s.getBoardId(), s.getKind(), s.getX(), s.getY(), s.getWidth(), s.getHeight(),
                    s.getText(), s.getColor(), s.getVersion());
        }
    }

    public record End(EndType type, Long id) {

        static End of(Long itemId, Long shapeId) {
            return itemId != null ? new End(EndType.ITEM, itemId) : new End(EndType.SHAPE, shapeId);
        }
    }

    public record Arrow(Long id, Long boardId, End from, End to) {

        static Arrow of(WhiteboardArrow a) {
            return new Arrow(a.getId(), a.getBoardId(), End.of(a.getFromItemId(), a.getFromShapeId()),
                    End.of(a.getToItemId(), a.getToShapeId()));
        }
    }

    public record Whiteboard(List<Item> items, int limit, List<Shape> shapes, List<Arrow> arrows, int shapeLimit,
                             int arrowLimit) {
    }

    public record AddedTasks(List<Item> items) {
    }

    public record CreatedShapes(List<Shape> shapes) {
    }

    public record CreatedArrows(List<Arrow> arrows) {
    }

    public record Pushed(Item item, CardResponse card) {
    }

    public record Removed(int removed) {
    }
}
