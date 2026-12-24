package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Boards.ColumnType;
import com.collabKanban.Kanban.UserSpace.Users;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/** Putting cards that are already on the board onto the whiteboard. */
class CanvasCardsIntegrationTest extends WhiteboardHttpFixture {

    private String place() {
        return board() + "/cards";
    }

    private static Map<String, Object> at(Long cardId, int x, int y) {
        return Map.of("cardId", cardId, "x", x, "y", y);
    }

    private String cards(Object... cards) {
        return mapper.writeValueAsString(Map.of("cards", List.of(cards)));
    }

    private int tasksOnBoard() {
        return count("whiteboard_item", "board_id = ?", boardId);
    }

    @Test
    void aPlacedCardBecomesATaskNamedAfterIt() {
        signIn(member);
        add(boardId, "first");
        Long todo = newCard(todoId, "Card A");
        Long done = newCard(doneId, "Card B");
        messages();

        Reply r = send(member, "POST", place(), cards(at(todo, 10, 20), at(done, -5, 0)));

        assertThat(r.status()).isEqualTo(200);
        JsonNode items = r.body().get("items");
        assertThat(items).hasSize(2);
        JsonNode a = items.get(0);
        assertThat(a.get("name").asString()).isEqualTo("Card A");
        assertThat(a.get("description").isNull()).isTrue();
        assertThat(a.get("x").asInt()).isEqualTo(10);
        assertThat(a.get("y").asInt()).isEqualTo(20);
        assertThat(a.get("position").asLong()).isEqualTo(2000);
        assertThat(a.get("createdBy").get("userId").asLong()).isEqualTo(member.getUserId());
        assertThat(a.get("card").get("cardId").asLong()).isEqualTo(todo);
        assertThat(a.get("card").get("status").asString()).isEqualTo("TODO");
        assertThat(items.get(1).get("card").get("status").asString()).isEqualTo("DONE");
        assertThat(messages()).containsExactly(WHITEBOARD);
    }

    @Test
    void takingItOffKeepsTheCardAndDeletingTheCardLeavesTheTaskWaiting() {
        signIn(member);
        Long kept = newCard(todoId, "kept");
        Long gone = newCard(todoId, "gone");
        JsonNode items = send(member, "POST", place(), cards(at(kept, 1, 1), at(gone, 2, 2))).body().get("items");

        assertThat(send(member, "DELETE", "/whiteboard/" + items.get(0).get("id").asLong(), null).status())
                .isEqualTo(204);
        cardService.deleteCard(gone);

        assertThat(count("card", "card_id = ?", kept)).isEqualTo(1);
        assertThat(list()).singleElement().satisfies(task -> {
            assertThat(task.name()).isEqualTo("gone");
            assertThat(task.card()).isNull();
            assertThat(task.x()).isEqualTo(2);
        });
    }

    @Test
    void aCardIsOnTheWhiteboardOnce() {
        signIn(member);
        Long first = newCard(todoId, "a");
        Long second = newCard(todoId, "b");
        Long pushed = whiteboard.push(addOne("pushed").id()).card().getCardId();
        send(member, "POST", place(), cards(at(first, 0, 0)));
        messages();

        for (Long already : List.of(first, pushed)) {
            Reply r = send(member, "POST", place(), cards(at(second, 0, 0), at(already, 0, 0)));
            assertThat(r.status()).isEqualTo(409);
            assertThat(r.message()).isEqualTo("That card is already on the whiteboard");
        }
        assertThat(send(member, "POST", place(), cards(at(second, 0, 0), at(second, 9, 9))).status()).isEqualTo(400);
        assertThat(tasksOnBoard()).isEqualTo(2);
        assertThat(messages()).isEmpty();
    }

    @Test
    void aCardFromAnotherBoardIsNotFoundLikeOneThatDoesNotExist() {
        signIn(manager);
        Long elsewhere = newBoard();
        Long foreign = newCard(newColumn(elsewhere, "To do", ColumnType.TODO), "secret");
        send(manager, "POST", "/board/" + elsewhere + "/whiteboard/cards", cards(at(foreign, 0, 0)));
        Long mine = newCard(todoId, "mine");
        messages();

        for (Long id : List.of(foreign, 999999999L)) {
            Reply r = send(member, "POST", place(), cards(at(mine, 0, 0), at(id, 0, 0)));
            assertThat(r.status()).isEqualTo(404);
            assertThat(r.message()).isEqualTo("Card not found");
        }
        assertThat(tasksOnBoard()).isZero();
        assertThat(messages()).isEmpty();
    }

    @Test
    void onlyEditorsPlaceCards() {
        signIn(member);
        String body = cards(at(newCard(todoId, "c"), 0, 0));

        assertThat(send(viewer, "POST", place(), body).status()).isEqualTo(403);
        for (Users u : List.of(otherMember, outsider)) {
            Reply r = send(u, "POST", place(), body);
            assertThat(r.status()).isEqualTo(404);
            assertThat(r.message()).isEqualTo("Board not found");
        }
        assertThat(send(null, "POST", place(), body).status()).isEqualTo(401);
        assertThat(tasksOnBoard()).isZero();
        assertThat(send(leader, "POST", place(), body).status()).isEqualTo(200);
    }

    @Test
    void badRequestsAreRefused() {
        signIn(member);
        Long card = newCard(todoId, "c");
        String many = cards(IntStream.range(0, 101).mapToObj(i -> at((long) i, 0, 0)).toArray());
        for (String body : List.of("{}", "{\"cards\":[]}", "{\"cards\":[null]}", many,
                "{\"cards\":[{\"x\":0,\"y\":0}]}", "{\"cards\":[{\"cardId\":" + card + "}]}",
                "{\"cards\":[{\"cardId\":" + card + ",\"x\":0}]}",
                "{\"cards\":[{\"cardId\":" + card + ",\"x\":100001,\"y\":0}]}",
                "{\"cards\":[{\"cardId\":1e400,\"x\":0,\"y\":0}]}")) {
            assertThat(send(member, "POST", place(), body).status()).as(body).isEqualTo(400);
        }
        assertThat(tasksOnBoard()).isZero();
    }

    @Test
    void placedCardsCountTowardsTheTaskLimit() {
        signIn(member);
        String[] hundred = IntStream.range(0, 100).mapToObj(i -> "t" + i).toArray(String[]::new);
        add(boardId, hundred);
        add(boardId, Arrays.copyOf(hundred, 99));
        Long a = newCard(todoId, "a");
        Long b = newCard(todoId, "b");

        Reply over = send(member, "POST", place(), cards(at(a, 0, 0), at(b, 0, 0)));

        assertThat(over.status()).isEqualTo(409);
        assertThat(over.message()).contains("200");
        assertThat(send(member, "POST", place(), cards(at(a, 0, 0))).status()).isEqualTo(200);
        assertThat(tasksOnBoard()).isEqualTo(200);
    }
}
