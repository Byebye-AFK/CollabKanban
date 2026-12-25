package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Boards.ColumnType;
import com.collabKanban.Kanban.UserSpace.Users;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

import java.util.Collections;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** Moving tasks and shapes, and resizing shapes. */
class CanvasLayoutIntegrationTest extends WhiteboardHttpFixture {

    private Long task, other, shape;

    @BeforeEach
    void putThingsUp() {
        signIn(member);
        task = addOne("a").id();
        other = addOne("b").id();
        shape = addNotes(1).getFirst();
    }

    private String layout() {
        return board() + "/layout";
    }

    private static Map<String, Object> move(Long id, int x, int y) {
        return Map.of("id", id, "x", x, "y", y);
    }

    private static Map<String, Object> resize(Long id, int x, int y, int width, int height) {
        return Map.of("id", id, "x", x, "y", y, "width", width, "height", height);
    }

    private String moves(List<?> items, List<?> shapes) {
        return json(Map.of("items", items, "shapes", shapes));
    }

    private JsonNode canvas() {
        return send(viewer, "GET", board(), null).body();
    }

    private String place(JsonNode thing) {
        return thing.get("x").asInt() + "," + thing.get("y").asInt();
    }

    @Test
    void thingsMoveWithoutANewVersionAndWithOneMessage() {
        messages();

        Reply r = send(member, "PATCH", layout(), moves(List.of(move(task, 10, 20), move(other, -30, 40)),
                List.of(resize(shape, 1, 2, 300, 400))));

        assertThat(r.status()).isEqualTo(204);
        assertThat(messages()).containsExactly(WHITEBOARD);
        JsonNode canvas = canvas();
        assertThat(place(canvas.get("items").get(0))).isEqualTo("10,20");
        assertThat(place(canvas.get("items").get(1))).isEqualTo("-30,40");
        assertThat(canvas.get("items").get(0).get("version").asLong()).isZero();
        assertThat(canvas.get("items").get(0).get("name").asString()).isEqualTo("a");
        JsonNode moved = canvas.get("shapes").get(0);
        assertThat(place(moved)).isEqualTo("1,2");
        assertThat(moved.get("width").asInt()).isEqualTo(300);
        assertThat(moved.get("height").asInt()).isEqualTo(400);
        assertThat(moved.get("version").asLong()).isZero();
        // So an edit begun before the move still goes through.
        assertThat(send(member, "PATCH", "/whiteboard/shapes/" + shape, "{\"text\":\"t\",\"version\":0}").status())
                .isEqualTo(200);
        assertThat(place(canvas().get("shapes").get(0))).isEqualTo("1,2");
    }

    @Test
    void movingNothingSendsNoMessage() {
        send(member, "PATCH", layout(), moves(List.of(move(task, 5, 5)), List.of()));
        messages();

        assertThat(send(member, "PATCH", layout(), moves(List.of(move(task, 5, 5), move(999999999L, 1, 1)),
                List.of(resize(shape, 0, 0, 200, 100)))).status()).isEqualTo(204);
        assertThat(send(member, "PATCH", layout(),
                json(Map.of("shapes", List.of(resize(999999999L, 0, 0, 200, 100))))).status()).isEqualTo(204);

        assertThat(messages()).isEmpty();
    }

    @Test
    void thingsOnOtherBoardsAreSkipped() {
        signIn(manager);
        Long elsewhere = newBoard();
        newColumn(elsewhere, "To do", ColumnType.TODO);
        Long foreign = add(elsewhere, "secret").getFirst().id();
        Long foreignShape = send(manager, "POST", "/board/" + elsewhere + "/whiteboard/shapes", shapes(note()))
                .body().get("shapes").get(0).get("id").asLong();

        assertThat(send(member, "PATCH", layout(), moves(List.of(move(foreign, 9, 9), move(task, 7, 7)),
                List.of(resize(foreignShape, 9, 9, 90, 90)))).status()).isEqualTo(204);

        assertThat(count("whiteboard_item", "id = ? AND x = 0", foreign)).isEqualTo(1);
        assertThat(count("whiteboard_shape", "id = ? AND width = 200", foreignShape)).isEqualTo(1);
        assertThat(count("whiteboard_item", "id = ? AND x = 7", task)).isEqualTo(1);
    }

    @Test
    void theLastPlaceSentForAThingWins() {
        send(member, "PATCH", layout(), moves(List.of(move(task, 1, 1), move(task, 2, 2)), List.of()));

        assertThat(place(canvas().get("items").get(0))).isEqualTo("2,2");
    }

    @Test
    void fiveHundredThingsMayMoveAtOnce() {
        List<?> many = Collections.nCopies(499, move(task, 3, 3));

        assertThat(send(member, "PATCH", layout(), moves(many, List.of(resize(shape, 0, 0, 40, 4000)))).status())
                .isEqualTo(204);
        assertThat(send(member, "PATCH", layout(),
                moves(many, Collections.nCopies(2, resize(shape, 0, 0, 40, 40)))).status()).isEqualTo(400);
    }

    @Test
    void badMovesAreRefusedAndNothingMoves() {
        messages();
        String ok = "{\"id\":" + task + ",\"x\":50,\"y\":50}";
        for (String body : List.of("{}", "{\"items\":[],\"shapes\":[]}", "{\"items\":[null]}",
                "{\"items\":[" + ok + ",{\"x\":1,\"y\":1}]}",
                "{\"items\":[" + ok + ",{\"id\":1,\"x\":1}]}",
                "{\"items\":[" + ok + ",{\"id\":1,\"x\":100001,\"y\":0}]}",
                "{\"items\":[" + ok + ",{\"id\":1,\"x\":1e400,\"y\":0}]}",
                "{\"items\":[" + ok + ",{\"id\":1,\"x\":NaN,\"y\":0}]}",
                "{\"items\":[" + ok + "],\"shapes\":[null]}",
                "{\"items\":[" + ok + "],\"shapes\":[{\"id\":" + shape + ",\"x\":0,\"y\":0}]}",
                "{\"items\":[" + ok + "],\"shapes\":[{\"id\":" + shape
                        + ",\"x\":0,\"y\":0,\"width\":39,\"height\":100}]}")) {
            assertThat(send(member, "PATCH", layout(), body).status()).as(body).isEqualTo(400);
        }
        assertThat(count("whiteboard_item", "id = ? AND x = 0", task)).isEqualTo(1);
        assertThat(messages()).isEmpty();
    }

    @Test
    void onlyEditorsMoveThings() {
        String body = moves(List.of(move(task, 9, 9)), List.of());

        assertThat(send(viewer, "PATCH", layout(), body).status()).isEqualTo(403);
        for (Users u : List.of(otherMember, outsider)) {
            Reply r = send(u, "PATCH", layout(), body);
            assertThat(r.status()).isEqualTo(404);
            assertThat(r.message()).isEqualTo("Board not found");
        }
        assertThat(send(null, "PATCH", layout(), body).status()).isEqualTo(401);
        assertThat(count("whiteboard_item", "id = ? AND x = 0", task)).isEqualTo(1);
    }
}
