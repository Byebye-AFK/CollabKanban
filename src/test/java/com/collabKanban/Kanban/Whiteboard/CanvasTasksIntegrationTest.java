package com.collabKanban.Kanban.Whiteboard;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/** Where tasks sit on the canvas, and what GET answers besides them. */
class CanvasTasksIntegrationTest extends WhiteboardHttpFixture {

    private static Map<String, Object> at(String name, Object x, Object y) {
        return Map.of("name", name, "x", x, "y", y);
    }

    private static Map<String, Object> named(String name) {
        return Map.of("name", name);
    }

    /** "x,y" of each task in list order. */
    private List<String> places(JsonNode items) {
        return IntStream.range(0, items.size())
                .mapToObj(i -> items.get(i).get("x").asInt() + "," + items.get(i).get("y").asInt()).toList();
    }

    private List<String> listedPlaces() {
        return places(send(viewer, "GET", board(), null).body().get("items"));
    }

    @Test
    void anEmptyCanvasListsItsShapesArrowsAndLimits() {
        JsonNode body = send(viewer, "GET", board(), null).body();

        assertThat(body.get("items")).isEmpty();
        assertThat(body.get("shapes")).isEmpty();
        assertThat(body.get("arrows")).isEmpty();
        assertThat(body.get("limit").asInt()).isEqualTo(200);
        assertThat(body.get("shapeLimit").asInt()).isEqualTo(300);
        assertThat(body.get("arrowLimit").asInt()).isEqualTo(500);
    }

    @Test
    void tasksAreAddedWhereTheyAreAsked() {
        Reply r = send(member, "POST", board(), tasks(at("a", -100000, 100000), at("b", 7, -3)));

        assertThat(r.status()).isEqualTo(200);
        assertThat(places(r.body().get("items"))).containsExactly("-100000,100000", "7,-3");
        assertThat(listedPlaces()).containsExactly("-100000,100000", "7,-3");
    }

    @Test
    void tasksWithoutAPlaceFillTheNextFreeGridSlots() {
        // As the live frontend adds them: no x or y at all.
        send(member, "POST", board(), tasks(named("a"), named("b")));
        assertThat(listedPlaces()).containsExactly("0,0", "264,0");

        // One lies across the third and fourth slots, one asks for the sixth in the same request as the new ones.
        send(member, "POST", board(), tasks(at("across", 700, 50)));
        send(member, "POST", board(), tasks(named("c"), at("d", 0, 120), named("e"), named("f")));

        assertThat(listedPlaces()).containsExactly("0,0", "264,0", "700,50",
                "1056,0", "0,120", "264,120", "1056,120");
    }

    @Test
    void aSlotFreedByDeletingIsUsedAgain() {
        send(member, "POST", board(), tasks(named("a"), named("b"), named("c")));
        signIn(member);
        whiteboard.delete(list().get(1).id());

        send(member, "POST", board(), tasks(named("d")));

        assertThat(listedPlaces()).containsExactly("0,0", "528,0", "264,0");
    }

    @Test
    void badPlacesAreRefusedAndNothingIsSaved() {
        messages();
        for (String place : List.of("\"x\":1", "\"y\":1", "\"x\":null,\"y\":1", "\"x\":100001,\"y\":0",
                "\"x\":0,\"y\":-100001", "\"x\":2147483648,\"y\":0", "\"x\":1e400,\"y\":0", "\"x\":\"NaN\",\"y\":0",
                "\"x\":NaN,\"y\":0", "\"x\":\"left\",\"y\":0", "\"x\":[],\"y\":0")) {
            Reply r = send(member, "POST", board(), "{\"tasks\":[{\"name\":\"ok\"},{\"name\":\"a\"," + place + "}]}");
            assertThat(r.status()).as(place).isEqualTo(400);
        }
        assertThat(count("whiteboard_item", "board_id = ?", boardId)).isZero();
        assertThat(messages()).isEmpty();
    }

    @Test
    void editingAndPushingLeaveATaskWhereItIs() {
        send(member, "POST", board(), tasks(at("a", 33, 44)));
        signIn(member);
        Long id = list().getFirst().id();

        Reply edited = send(member, "PATCH", "/whiteboard/" + id, "{\"name\":\"b\",\"x\":1,\"y\":1}");
        Reply pushed = send(member, "POST", "/whiteboard/" + id + "/push", null);

        assertThat(edited.body().get("x").asInt()).isEqualTo(33);
        assertThat(pushed.body().get("item").get("y").asInt()).isEqualTo(44);
        assertThat(listedPlaces()).containsExactly("33,44");
    }
}
