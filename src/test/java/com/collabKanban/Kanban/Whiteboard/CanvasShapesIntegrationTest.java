package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.UserSpace.Users;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/** Notes, text and boxes. */
class CanvasShapesIntegrationTest extends WhiteboardHttpFixture {

    private String create() {
        return board() + "/shapes";
    }

    private JsonNode listed() {
        return send(viewer, "GET", board(), null).body().get("shapes");
    }

    @Test
    void shapesAreCreatedAndListed() {
        messages();

        Reply r = send(member, "POST", create(), shapes(
                note("text", "one\r\ntwo"), note("kind", "TEXT", "x", -100000, "y", 100000, "width", 40,
                        "height", 4000), note("kind", "BOX", "color", "PINK"), note("color", "BLUE", "text", "  ")));

        assertThat(r.status()).isEqualTo(200);
        JsonNode made = r.body().get("shapes");
        JsonNode first = made.get(0);
        assertThat(first.get("boardId").asLong()).isEqualTo(boardId);
        assertThat(first.get("kind").asString()).isEqualTo("NOTE");
        assertThat(first.get("color").asString()).isEqualTo("YELLOW");
        assertThat(first.get("text").asString()).isEqualTo("one\ntwo");
        assertThat(first.get("width").asInt()).isEqualTo(200);
        assertThat(first.get("height").asInt()).isEqualTo(100);
        assertThat(first.get("version").asLong()).isZero();
        assertThat(made.get(1).get("color").asString()).isEqualTo("GRAY");
        assertThat(made.get(1).get("text").asString()).isEmpty();
        assertThat(made.get(1).get("x").asInt()).isEqualTo(-100000);
        assertThat(made.get(2).get("color").asString()).isEqualTo("PINK");
        assertThat(made.get(3).get("text").asString()).isEqualTo("  ");
        assertThat(listed()).isEqualTo(made);
        assertThat(messages()).containsExactly(WHITEBOARD);
    }

    @Test
    void badShapesAreRefusedAndNothingIsSaved() {
        messages();
        for (Object bad : List.<Object>of(note("kind", "CIRCLE"), note("kind", "note"), note("kind", 0),
                note("color", "RED"), note("color", 1), note("width", 39), note("width", 4001), note("height", 39),
                note("height", 4001), note("x", 100001), note("y", -100001), note("width", "NaN"),
                note("width", 1e30), note("text", "x".repeat(2001)), note("text", "a\u0000b"),
                Map.of("kind", "NOTE"), Map.of("x", 0, "y", 0, "width", 100, "height", 100))) {
            Reply r = send(member, "POST", create(), shapes(note(), bad));
            assertThat(r.status()).as(bad.toString()).isEqualTo(400);
        }
        for (String body : List.of("{}", "{\"shapes\":[]}", "{\"shapes\":[null]}",
                shapes(Collections.nCopies(101, note()).toArray()))) {
            assertThat(send(member, "POST", create(), body).status()).as(body).isEqualTo(400);
        }
        assertThat(count("whiteboard_shape", "board_id = ?", boardId)).isZero();
        assertThat(messages()).isEmpty();
    }

    @Test
    void theLargestRequestFitsAndABoardHoldsThreeHundredShapes() {
        Object[] full = IntStream.range(0, 100).mapToObj(i -> note("text", "😀".repeat(2000))).toArray();
        assertThat(send(member, "POST", create(), shapes(full)).status()).isEqualTo(200);
        addNotes(100);
        addNotes(99);

        Reply over = send(member, "POST", create(), shapes(note(), note()));

        assertThat(over.status()).isEqualTo(409);
        assertThat(over.message()).contains("300");
        assertThat(messages()).isEmpty();
        assertThat(send(member, "POST", create(), shapes(note())).status()).isEqualTo(200);
        assertThat(count("whiteboard_shape", "board_id = ?", boardId)).isEqualTo(300);
    }

    @Test
    void patchingChangesTextAndColorOnly() {
        String path = "/whiteboard/shapes/" + addNotes(1).getFirst();

        Reply written = send(member, "PATCH", path, "{\"text\":\"hi\",\"version\":0,\"x\":50,\"width\":50}");
        assertThat(written.status()).isEqualTo(200);
        assertThat(written.body().get("text").asString()).isEqualTo("hi");
        assertThat(written.body().get("color").asString()).isEqualTo("YELLOW");
        assertThat(written.body().get("version").asLong()).isEqualTo(1);
        assertThat(written.body().get("x").asInt()).isZero();
        assertThat(written.body().get("width").asInt()).isEqualTo(200);
        assertThat(messages()).containsExactly(WHITEBOARD);

        Reply stale = send(member, "PATCH", path, "{\"text\":\"late\",\"version\":0}");
        assertThat(stale.status()).isEqualTo(409);
        assertThat(stale.message()).contains("Reload");

        Reply coloured = send(member, "PATCH", path, "{\"color\":\"GREEN\"}");
        assertThat(coloured.body().get("text").asString()).isEqualTo("hi");
        assertThat(coloured.body().get("color").asString()).isEqualTo("GREEN");
        assertThat(messages()).containsExactly(WHITEBOARD);

        assertThat(send(member, "PATCH", path, "{}").status()).isEqualTo(200);
        assertThat(send(member, "PATCH", path, "{\"text\":\"hi\",\"color\":\"GREEN\"}").status()).isEqualTo(200);
        assertThat(messages()).isEmpty();

        assertThat(send(member, "PATCH", path, "{\"color\":\"RED\"}").status()).isEqualTo(400);
        assertThat(send(member, "PATCH", path, "{\"text\":\"" + "x".repeat(2001) + "\"}").status()).isEqualTo(400);
        assertThat(send(member, "PATCH", path, "{\"text\":\"\"}").body().get("text").asString()).isEmpty();
    }

    @Test
    void shapesCanBeDeleted() {
        List<Long> ids = addNotes(2);

        assertThat(send(member, "DELETE", "/whiteboard/shapes/" + ids.getFirst(), null).status()).isEqualTo(204);

        assertThat(messages()).containsExactly(WHITEBOARD);
        assertThat(listed()).hasSize(1);
        assertThat(send(member, "DELETE", "/whiteboard/shapes/" + ids.getFirst(), null).status()).isEqualTo(404);
    }

    @Test
    void onlyEditorsChangeShapesAndStrangersCannotTellTheyExist() {
        String path = "/whiteboard/shapes/" + addNotes(1).getFirst();

        assertThat(send(viewer, "POST", create(), shapes(note())).status()).isEqualTo(403);
        assertThat(send(viewer, "PATCH", path, "{\"text\":\"v\"}").status()).isEqualTo(403);
        assertThat(send(viewer, "DELETE", path, null).status()).isEqualTo(403);
        for (Users u : List.of(otherMember, outsider)) {
            assertThat(send(u, "POST", create(), shapes(note())).message()).isEqualTo("Board not found");
            for (String target : List.of(path, "/whiteboard/shapes/999999999")) {
                for (Reply r : List.of(send(u, "PATCH", target, "{\"text\":\"v\"}"),
                        send(u, "DELETE", target, null))) {
                    assertThat(r.status()).isEqualTo(404);
                    assertThat(r.message()).isEqualTo("Shape not found");
                }
            }
        }
        assertThat(send(null, "DELETE", path, null).status()).isEqualTo(401);
        assertThat(messages()).isEmpty();
        assertThat(count("whiteboard_shape", "board_id = ? AND text = ''", boardId)).isEqualTo(1);
    }

    @Test
    void newTasksKeepClearOfShapes() {
        send(member, "POST", create(), shapes(note("width", 500)));

        Reply r = send(member, "POST", board(), tasks(Map.of("name", "a")));

        assertThat(r.body().get("items").get(0).get("x").asInt()).isEqualTo(528);
    }
}
