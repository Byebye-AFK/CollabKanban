package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Boards.ColumnType;
import com.collabKanban.Kanban.UserSpace.Users;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** Arrows between tasks and shapes. */
class CanvasArrowsIntegrationTest extends WhiteboardHttpFixture {

    private Long task, other, shape, box;

    @BeforeEach
    void putThingsUp() {
        signIn(member);
        task = addOne("a").id();
        other = addOne("b").id();
        List<Long> shapes = addNotes(2);
        shape = shapes.get(0);
        box = shapes.get(1);
    }

    private String create() {
        return board() + "/arrows";
    }

    private static Map<String, Object> itemEnd(Long id) {
        return Map.of("type", "ITEM", "id", id);
    }

    private static Map<String, Object> shapeEnd(Long id) {
        return Map.of("type", "SHAPE", "id", id);
    }

    private static Map<String, Object> arrow(Object from, Object to) {
        return Map.of("from", from, "to", to);
    }

    private String arrows(Object... arrows) {
        return json(Map.of("arrows", List.of(arrows)));
    }

    private JsonNode listed() {
        return send(viewer, "GET", board(), null).body().get("arrows");
    }

    private int stored() {
        return count("whiteboard_arrow", "board_id = ?", boardId);
    }

    @Test
    void arrowsJoinTasksAndShapes() {
        messages();

        Reply r = send(member, "POST", create(), arrows(arrow(itemEnd(task), itemEnd(other)),
                arrow(itemEnd(other), itemEnd(task)), arrow(itemEnd(task), shapeEnd(shape)), arrow(shapeEnd(shape), shapeEnd(box))));

        assertThat(r.status()).isEqualTo(200);
        JsonNode made = r.body().get("arrows");
        assertThat(made).hasSize(4);
        assertThat(made.get(0).get("boardId").asLong()).isEqualTo(boardId);
        assertThat(made.get(2).get("from").get("type").asString()).isEqualTo("ITEM");
        assertThat(made.get(2).get("from").get("id").asLong()).isEqualTo(task);
        assertThat(made.get(2).get("to").get("type").asString()).isEqualTo("SHAPE");
        assertThat(made.get(2).get("to").get("id").asLong()).isEqualTo(shape);
        assertThat(listed()).isEqualTo(made);
        assertThat(messages()).containsExactly(WHITEBOARD);
    }

    @Test
    void thereIsOneArrowFromOneThingToAnother() {
        send(member, "POST", create(), arrows(arrow(itemEnd(task), itemEnd(other))));
        messages();

        for (String body : List.of(arrows(arrow(shapeEnd(shape), shapeEnd(box)), arrow(itemEnd(task), itemEnd(other))),
                arrows(arrow(shapeEnd(shape), shapeEnd(box)), arrow(shapeEnd(shape), shapeEnd(box))))) {
            Reply r = send(member, "POST", create(), body);
            assertThat(r.status()).isEqualTo(409);
            assertThat(r.message()).isEqualTo("That arrow is already there");
        }
        assertThat(stored()).isEqualTo(1);
        assertThat(messages()).isEmpty();
    }

    @Test
    void anEndMustBeOnThisBoard() {
        signIn(manager);
        Long elsewhere = newBoard();
        newColumn(elsewhere, "To do", ColumnType.TODO);
        Long foreign = add(elsewhere, "secret").getFirst().id();
        Long foreignShape = send(manager, "POST", "/board/" + elsewhere + "/whiteboard/shapes", shapes(note()))
                .body().get("shapes").get(0).get("id").asLong();
        messages();

        for (Object end : List.of(itemEnd(foreign), shapeEnd(foreignShape), itemEnd(999999999L), shapeEnd(999999999L))) {
            for (Object bad : List.of(arrow(itemEnd(task), end), arrow(end, itemEnd(task)))) {
                Reply r = send(member, "POST", create(), arrows(arrow(itemEnd(task), itemEnd(other)), bad));
                assertThat(r.status()).isEqualTo(404);
                assertThat(r.message()).isEqualTo("That task or shape is not on this whiteboard");
            }
        }
        assertThat(stored()).isZero();
        assertThat(messages()).isEmpty();
    }

    @Test
    void badArrowsAreRefused() {
        messages();
        List<String> bodies = new ArrayList<>(List.of("{}", "{\"arrows\":[]}", "{\"arrows\":[null]}",
                arrows(arrow(itemEnd(task), itemEnd(task))), arrows(arrow(shapeEnd(box), shapeEnd(box))),
                arrows(Map.of("from", itemEnd(task))), arrows(Map.of("to", itemEnd(task))),
                arrows(arrow(itemEnd(task), Map.of("type", "ITEM"))),
                arrows(arrow(itemEnd(task), Map.of("id", other))),
                arrows(arrow(itemEnd(task), Map.of("type", "CARD", "id", other))),
                arrows(arrow(itemEnd(task), Map.of("type", 0, "id", other)))));
        bodies.add(arrows(Collections.nCopies(101, arrow(itemEnd(task), itemEnd(other))).toArray()));

        for (String body : bodies) {
            assertThat(send(member, "POST", create(), body).status()).as(body).isEqualTo(400);
        }
        assertThat(stored()).isZero();
        assertThat(messages()).isEmpty();
    }

    @Test
    void aBoardHoldsFiveHundredArrows() {
        List<Long> ids = addNotes(30);
        List<Object> all = new ArrayList<>();
        for (Long from : ids) {
            for (Long to : ids) {
                if (!from.equals(to)) {
                    all.add(arrow(shapeEnd(from), shapeEnd(to)));
                }
            }
        }
        for (int start = 0; start < 500; start += 100) {
            int size = start == 400 ? 99 : 100;
            assertThat(send(member, "POST", create(), arrows(all.subList(start, start + size).toArray())).status())
                    .isEqualTo(200);
        }

        Reply over = send(member, "POST", create(), arrows(all.get(600), all.get(601)));

        assertThat(over.status()).isEqualTo(409);
        assertThat(over.message()).contains("500");
        assertThat(send(member, "POST", create(), arrows(all.get(600))).status()).isEqualTo(200);
        assertThat(stored()).isEqualTo(500);
    }

    @Test
    void anArrowGoesWithEitherEnd() {
        send(member, "POST", create(), arrows(arrow(itemEnd(task), itemEnd(other)), arrow(shapeEnd(shape), itemEnd(task)),
                arrow(itemEnd(other), shapeEnd(box)), arrow(shapeEnd(box), shapeEnd(shape))));
        messages();

        send(member, "DELETE", "/whiteboard/" + task, null);
        assertThat(listed()).hasSize(2);
        send(member, "DELETE", "/whiteboard/shapes/" + box, null);
        assertThat(listed()).isEmpty();
        assertThat(messages()).containsExactly(WHITEBOARD, WHITEBOARD);
    }

    @Test
    void arrowsCanBeDeletedOnTheirOwn() {
        Long id = send(member, "POST", create(), arrows(arrow(itemEnd(task), itemEnd(other)))).body().get("arrows").get(0)
                .get("id").asLong();
        messages();

        assertThat(send(member, "DELETE", "/whiteboard/arrows/" + id, null).status()).isEqualTo(204);

        assertThat(messages()).containsExactly(WHITEBOARD);
        assertThat(stored()).isZero();
        assertThat(send(member, "DELETE", "/whiteboard/arrows/" + id, null).status()).isEqualTo(404);
        assertThat(count("whiteboard_item", "board_id = ?", boardId)).isEqualTo(2);
    }

    @Test
    void onlyEditorsChangeArrowsAndStrangersCannotTellTheyExist() {
        String body = arrows(arrow(itemEnd(task), itemEnd(other)));
        String path = "/whiteboard/arrows/"
                + send(member, "POST", create(), body).body().get("arrows").get(0).get("id").asLong();
        messages();

        assertThat(send(viewer, "POST", create(), body).status()).isEqualTo(403);
        assertThat(send(viewer, "DELETE", path, null).status()).isEqualTo(403);
        for (Users u : List.of(otherMember, outsider)) {
            assertThat(send(u, "POST", create(), body).message()).isEqualTo("Board not found");
            for (String target : List.of(path, "/whiteboard/arrows/999999999")) {
                Reply r = send(u, "DELETE", target, null);
                assertThat(r.status()).isEqualTo(404);
                assertThat(r.message()).isEqualTo("Arrow not found");
            }
        }
        assertThat(send(null, "DELETE", path, null).status()).isEqualTo(401);
        assertThat(messages()).isEmpty();
        assertThat(stored()).isEqualTo(1);
    }
}
