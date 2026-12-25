package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Boards.ColumnType;
import com.collabKanban.Kanban.UserSpace.Users;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** Taking many things off the canvas at once. */
class CanvasRemovalIntegrationTest extends WhiteboardHttpFixture {

    private Long cardId, task, placed, kept, shape, box, arrow, spare;

    @BeforeEach
    void putThingsUp() {
        signIn(member);
        task = addOne("a").id();
        cardId = newCard(todoId, "card");
        placed = placeCard(boardId, cardId).getFirst().id();
        kept = addOne("kept").id();
        shape = addShape(boardId);
        box = addShape(boardId);
        addArrow(boardId, atTask(task), atTask(kept));
        addArrow(boardId, atShape(shape), atTask(kept));
        arrow = addArrow(boardId, atTask(kept), atShape(box));
        spare = addArrow(boardId, atShape(box), atTask(kept));
        messages();
    }

    private String remove() {
        return board() + "/remove";
    }

    private String ids(List<Long> items, List<Long> shapes, List<Long> arrows) {
        Map<String, Object> body = new HashMap<>();
        body.put("items", items);
        body.put("shapes", shapes);
        body.put("arrows", arrows);
        return json(body);
    }

    private List<Integer> left() {
        return List.of(count("whiteboard_item", "board_id = ?", boardId),
                count("whiteboard_shape", "board_id = ?", boardId),
                count("whiteboard_arrow", "board_id = ?", boardId));
    }

    @Test
    void thingsGoTogetherWithTheirArrowsAndCardsStay() {
        Reply r = send(member, "POST", remove(), ids(List.of(task, placed), List.of(shape), List.of(arrow)));

        assertThat(r.status()).isEqualTo(204);
        assertThat(messages()).containsExactly(WHITEBOARD);
        // Left: the kept task, the box and the arrow from the box to it.
        assertThat(left()).containsExactly(1, 1, 1);
        assertThat(count("whiteboard_arrow", "id = ?", spare)).isEqualTo(1);
        assertThat(count("card", "card_id = ?", cardId)).isEqualTo(1);
    }

    @Test
    void anyListMayBeLeftOut() {
        assertThat(send(member, "POST", remove(), json(Map.of("arrows", List.of(arrow)))).status()).isEqualTo(204);
        assertThat(send(member, "POST", remove(), json(Map.of("shapes", List.of(box)))).status()).isEqualTo(204);
        assertThat(send(member, "POST", remove(), ids(List.of(task), null, null)).status()).isEqualTo(204);

        assertThat(left()).containsExactly(2, 1, 1);
        assertThat(messages()).containsExactly(WHITEBOARD, WHITEBOARD, WHITEBOARD);
    }

    @Test
    void goneAndForeignIdsAreSkippedAndRemovingNothingSaysNothing() {
        signIn(manager);
        Long elsewhere = newBoard();
        newColumn(elsewhere, "To do", ColumnType.TODO);
        Long foreignTask = add(elsewhere, "x").getFirst().id();
        Long foreignShape = addShape(elsewhere);
        Long foreignArrow = addArrow(elsewhere, atTask(foreignTask), atShape(foreignShape));
        messages();
        String foreign = ids(List.of(foreignTask, 999999999L), List.of(foreignShape, 999999999L),
                List.of(foreignArrow, 999999999L));

        assertThat(send(member, "POST", remove(), foreign).status()).isEqualTo(204);

        assertThat(messages()).isEmpty();
        assertThat(count("whiteboard_item", "board_id = ?", elsewhere)).isEqualTo(1);
        assertThat(count("whiteboard_shape", "board_id = ?", elsewhere)).isEqualTo(1);
        assertThat(count("whiteboard_arrow", "board_id = ?", elsewhere)).isEqualTo(1);
        assertThat(left()).containsExactly(3, 2, 4);

        // Alongside something real, they are still skipped.
        send(member, "POST", remove(), ids(List.of(foreignTask, task, task), null, null));
        assertThat(left()).containsExactly(2, 2, 3);
        assertThat(messages()).containsExactly(WHITEBOARD);
    }

    @Test
    void badRequestsAreRefusedAndNothingIsRemoved() {
        String tooMany = ids(Collections.nCopies(999, task), List.of(shape), List.of(arrow));
        for (String body : List.of("{}", ids(null, null, null), ids(List.of(), List.of(), List.of()),
                "{\"items\":[" + task + ",null]}", "{\"items\":[" + task + "],\"shapes\":[null]}",
                "{\"items\":[" + task + "],\"arrows\":[null]}", "{\"items\":[" + task + ",\"x\"]}",
                "{\"items\":[" + task + ",1e400]}", "{\"items\":" + task + "}", tooMany)) {
            assertThat(send(member, "POST", remove(), body).status()).as(body).isEqualTo(400);
        }
        assertThat(left()).containsExactly(3, 2, 4);
        assertThat(messages()).isEmpty();
        assertThat(send(member, "POST", remove(), ids(Collections.nCopies(998, task), List.of(shape),
                List.of(arrow))).status()).isEqualTo(204);
    }

    @Test
    void onlyEditorsRemove() {
        String body = ids(List.of(task), List.of(shape), List.of(arrow));

        assertThat(send(viewer, "POST", remove(), body).status()).isEqualTo(403);
        for (Users u : List.of(otherMember, outsider)) {
            Reply r = send(u, "POST", remove(), body);
            assertThat(r.status()).isEqualTo(404);
            assertThat(r.message()).isEqualTo("Board not found");
        }
        assertThat(send(null, "POST", remove(), body).status()).isEqualTo(401);
        assertThat(left()).containsExactly(3, 2, 4);
        assertThat(messages()).isEmpty();
    }
}
