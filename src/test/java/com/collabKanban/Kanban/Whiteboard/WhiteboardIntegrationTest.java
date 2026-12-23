package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Boards.ColumnType;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.*;
import com.collabKanban.Kanban.authentication.JwtService;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/** The whiteboard and card-edit endpoints over real HTTP against Postgres, live messages included. */
class WhiteboardIntegrationTest extends WhiteboardFixture {

    @LocalServerPort
    int port;

    @Autowired JwtService jwtService;
    @MockitoSpyBean SimpMessagingTemplate broker;

    private final HttpClient http = HttpClient.newHttpClient();
    private final JsonMapper mapper = JsonMapper.builder().build();

    private record Reply(int status, JsonNode body) {
        String message() {
            return body.get("message").asString();
        }
    }

    private Reply send(Users caller, String method, String path, String json) {
        try {
            HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                    .method(method, json == null ? HttpRequest.BodyPublishers.noBody()
                            : HttpRequest.BodyPublishers.ofString(json));
            if (caller != null) {
                b.header("Authorization", "Bearer " + jwtService.generateToken(caller));
            }
            if (json != null) {
                b.header("Content-Type", "application/json");
            }
            HttpResponse<String> r = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
            return new Reply(r.statusCode(), r.body().isEmpty() ? null : mapper.readTree(r.body()));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private String tasks(Object... tasks) {
        return mapper.writeValueAsString(Map.of("tasks", List.of(tasks)));
    }

    private String board() {
        return "/board/" + boardId + "/whiteboard";
    }

    /** The messages sent to this board's topic since the last call. */
    private List<Object> messages() {
        List<Object> sent = Mockito.mockingDetails(broker).getInvocations().stream()
                // Two arguments only: the template's own onward call to its three-argument form is recorded too.
                .filter(i -> i.getMethod().getName().equals("convertAndSend") && i.getArguments().length == 2)
                .filter(i -> ("/topic/board/" + boardId).equals(i.getArgument(0)))
                .map(i -> (Object) i.getArgument(1))
                .toList();
        Mockito.clearInvocations(broker);
        return sent;
    }

    private static final Map<String, String> CARDS = Map.of("change", "cards");
    private static final Map<String, String> WHITEBOARD = Map.of("change", "whiteboard");

    // ── Shapes ───────────────────────────────────────────────

    @Test
    void listAndItemsHaveTheContractShape() {
        Reply added = send(member, "POST", board(), tasks(
                Map.of("name", "  First  ", "description", "a\r\nb\tc"), Map.of("name", "Second")));

        assertThat(added.status()).isEqualTo(200);
        JsonNode first = added.body().get("items").get(0);
        assertThat(first.get("boardId").asLong()).isEqualTo(boardId);
        assertThat(first.get("name").asString()).isEqualTo("First");
        assertThat(first.get("description").asString()).isEqualTo("a\nb\tc");
        assertThat(first.get("position").asLong()).isEqualTo(1000);
        assertThat(first.get("version").asLong()).isZero();
        assertThat(first.get("createdAt").asString()).endsWith("Z");
        assertThat(first.get("createdBy").get("userId").asLong()).isEqualTo(member.getUserId());
        assertThat(first.get("createdBy").get("userName").asString()).isEqualTo("member");
        assertThat(first.get("createdBy").get("avatarPath").isNull()).isTrue();
        assertThat(first.get("card").isNull()).isTrue();
        assertThat(added.body().get("items").get(1).get("position").asLong()).isEqualTo(2000);
        assertThat(added.body().get("items").get(1).get("description").isNull()).isTrue();

        Reply listed = send(viewer, "GET", board(), null);
        assertThat(listed.status()).isEqualTo(200);
        assertThat(listed.body().get("limit").asInt()).isEqualTo(200);
        assertThat(listed.body().get("items")).hasSize(2);
        assertThat(listed.body().get("items").get(0)).isEqualTo(first);
    }

    // ── Permissions ──────────────────────────────────────────

    @Test
    void whoMayReadTheWhiteboard() {
        signIn(manager);
        addOne("t");
        for (Users u : List.of(manager, leader, member, viewer)) {
            assertThat(send(u, "GET", board(), null).status()).as(u.getName()).isEqualTo(200);
        }
        Reply unknown = send(member, "GET", "/board/999999999/whiteboard", null);
        for (Users u : List.of(otherMember, outsider)) {
            Reply r = send(u, "GET", board(), null);
            assertThat(r.status()).as(u.getName()).isEqualTo(404);
            assertThat(r.message()).isEqualTo(unknown.message()).isEqualTo("Board not found");
        }
        assertThat(send(null, "GET", board(), null).status()).isEqualTo(401);
    }

    private record Call(String method, String path, String body, int ok, String hidden) {
    }

    /** Every write endpoint, each on a fresh target. */
    private List<Call> writes() {
        signIn(manager);
        List<Item> items = add(boardId, "edit", "delete", "push");
        Long cardId = newCard(todoId, "card");
        messages();
        return List.of(
                new Call("POST", board(), tasks(Map.of("name", "new")), 200, "Board not found"),
                new Call("PATCH", "/whiteboard/" + items.get(0).id(), "{\"name\":\"x\",\"version\":0}", 200,
                        "Task not found"),
                new Call("DELETE", "/whiteboard/" + items.get(1).id(), null, 204, "Task not found"),
                new Call("POST", "/whiteboard/" + items.get(2).id() + "/push", null, 200, "Task not found"),
                new Call("DELETE", board() + "/finished", null, 200, "Board not found"),
                new Call("PATCH", "/card/" + cardId, "{\"title\":\"x\"}", 200, "Card not found"));
    }

    @Test
    void viewersAndStrangersCannotChangeAnything() {
        List<Call> calls = writes();
        for (Call c : calls) {
            Reply refused = send(viewer, c.method(), c.path(), c.body());
            assertThat(refused.status()).as("viewer " + c).isEqualTo(403);
            for (Users u : List.of(otherMember, outsider)) {
                Reply r = send(u, c.method(), c.path(), c.body());
                assertThat(r.status()).as(u.getName() + " " + c).isEqualTo(404);
                assertThat(r.message()).isEqualTo(c.hidden());
            }
        }
        assertThat(messages()).isEmpty();
        signIn(manager);
        assertThat(list()).extracting(Item::name).containsExactly("edit", "delete", "push");
        assertThat(count("card", "column_id = ?", todoId)).isEqualTo(1);
    }

    @Test
    void managersLeadersAndMembersCanChangeEverything() {
        for (Users u : List.of(manager, leader, member)) {
            for (Call c : writes()) {
                assertThat(send(u, c.method(), c.path(), c.body()).status()).as(u.getName() + " " + c)
                        .isEqualTo(c.ok());
            }
            signIn(manager);
            list().forEach(i -> whiteboard.delete(i.id()));
        }
    }

    @Test
    void unknownIdsAreNotFound() {
        assertThat(send(member, "PATCH", "/whiteboard/999999999", "{}").message()).isEqualTo("Task not found");
        assertThat(send(member, "DELETE", "/whiteboard/999999999", null).status()).isEqualTo(404);
        assertThat(send(member, "POST", "/whiteboard/999999999/push", null).status()).isEqualTo(404);
        assertThat(send(member, "DELETE", "/board/999999999/whiteboard/finished", null).status()).isEqualTo(404);
        assertThat(send(member, "PATCH", "/card/999999999", "{}").message()).isEqualTo("Card not found");
    }

    // ── Adding ───────────────────────────────────────────────

    @Test
    void badTasksAreRefusedAndNothingIsSaved() {
        String longName = "n".repeat(256);
        for (String body : List.of("{}", "{\"tasks\":[]}", "{\"tasks\":[null]}",
                tasks(Map.of("name", "ok"), Map.of("name", "  ")), tasks(Map.of("name", "ok"), Map.of()),
                tasks(Map.of("name", longName)), tasks(Map.of("name", "a\u0000b")), tasks(Map.of("name", "a\nb")),
                tasks(Map.of("name", "a", "description", "d".repeat(2001))),
                tasks(Map.of("name", "a", "description", "x\u0000")),
                tasks(IntStream.range(0, 101).mapToObj(i -> Map.of("name", "t" + i)).toArray()))) {
            Reply r = send(member, "POST", board(), body);
            assertThat(r.status()).as(body).isEqualTo(400);
            assertThat(r.message()).isNotBlank();
        }
        assertThat(count("whiteboard_item", "board_id = ?", boardId)).isZero();
        assertThat(send(member, "POST", board(), tasks(Map.of("name", "n".repeat(255),
                "description", "d".repeat(2000)))).status()).isEqualTo(200);
    }

    @Test
    void aBoardHoldsTwoHundredTasks() {
        signIn(member);
        String[] hundred = IntStream.range(0, 100).mapToObj(i -> "t" + i).toArray(String[]::new);
        add(boardId, hundred);
        add(boardId, java.util.Arrays.copyOf(hundred, 99));
        messages();

        Reply over = send(member, "POST", board(), tasks(Map.of("name", "a"), Map.of("name", "b")));
        assertThat(over.status()).isEqualTo(409);
        assertThat(over.message()).contains("200");
        assertThat(messages()).isEmpty();
        assertThat(send(member, "POST", board(), tasks(Map.of("name", "a"))).status()).isEqualTo(200);
        assertThat(count("whiteboard_item", "board_id = ?", boardId)).isEqualTo(200);
    }

    // ── Editing ──────────────────────────────────────────────

    @Test
    void patchingATaskChangesOnlyWhatIsSent() {
        signIn(member);
        Item item = whiteboard.add(boardId, new AddTasksReq(List.of(new NewTask("name", "text")))).items().getFirst();
        String path = "/whiteboard/" + item.id();

        Reply renamed = send(member, "PATCH", path, "{\"name\":\" new \",\"version\":0}");
        assertThat(renamed.body().get("name").asString()).isEqualTo("new");
        assertThat(renamed.body().get("description").asString()).isEqualTo("text");
        assertThat(renamed.body().get("version").asLong()).isEqualTo(1);

        Reply stale = send(member, "PATCH", path, "{\"name\":\"late\",\"version\":0}");
        assertThat(stale.status()).isEqualTo(409);

        Reply cleared = send(member, "PATCH", path, "{\"description\":\"\",\"position\":5,\"version\":1}");
        assertThat(cleared.body().get("description").isNull()).isTrue();
        assertThat(cleared.body().get("name").asString()).isEqualTo("new");
        assertThat(cleared.body().get("position").asLong()).isEqualTo(5);

        assertThat(send(member, "PATCH", path, "{\"name\":\" \",\"version\":2}").status()).isEqualTo(400);
        assertThat(send(member, "PATCH", path, "{\"position\":9223372036854775807,\"version\":2}").status())
                .isEqualTo(400);
    }

    // ── Pushing ──────────────────────────────────────────────

    @Test
    void pushingMakesAnUnassignedCardAtTheEndOfTheFirstToDoColumn() {
        signIn(manager);
        newColumn(boardId, "Later to do", ColumnType.TODO);
        newCard(todoId, "already there");
        Item item = whiteboard.add(boardId, new AddTasksReq(List.of(new NewTask("push me", "details"))))
                .items().getFirst();
        messages();

        Reply r = send(member, "POST", "/whiteboard/" + item.id() + "/push", null);

        assertThat(r.status()).isEqualTo(200);
        JsonNode card = r.body().get("card");
        assertThat(card.get("title").asString()).isEqualTo("push me");
        assertThat(card.get("description").asString()).isEqualTo("details");
        assertThat(card.get("position").asLong()).isEqualTo(2000);
        assertThat(card.get("assignedTo").isNull()).isTrue();
        JsonNode ref = r.body().get("item").get("card");
        assertThat(ref.get("cardId").asLong()).isEqualTo(card.get("cardId").asLong());
        assertThat(ref.get("title").asString()).isEqualTo("push me");
        assertThat(ref.get("columnId").asLong()).isEqualTo(todoId);
        assertThat(ref.get("columnName").asString()).isEqualTo("To do");
        assertThat(ref.get("status").asString()).isEqualTo("TODO");
        assertThat(r.body().get("item").get("version").asLong()).isEqualTo(1);
        assertThat(messages()).containsExactly(CARDS);

        Reply again = send(member, "POST", "/whiteboard/" + item.id() + "/push", null);
        assertThat(again.status()).isEqualTo(409);
        assertThat(again.message()).isEqualTo("This task is already on the board");
        assertThat(messages()).isEmpty();
    }

    @Test
    void aPushedTaskIsEditedOnItsCardButCanStillBeReordered() {
        signIn(member);
        Item item = addOne("name");
        whiteboard.push(item.id());
        String path = "/whiteboard/" + item.id();

        for (String body : List.of("{\"name\":\"other\",\"version\":1}", "{\"description\":\"d\",\"version\":1}")) {
            Reply r = send(member, "PATCH", path, body);
            assertThat(r.status()).isEqualTo(409);
            assertThat(r.message()).isEqualTo("Edit this task on its card");
        }
        Reply moved = send(member, "PATCH", path, "{\"name\":\"name\",\"position\":1,\"version\":1}");
        assertThat(moved.status()).isEqualTo(200);
        assertThat(moved.body().get("position").asLong()).isEqualTo(1);

        assertThat(send(member, "DELETE", path, null).status()).isEqualTo(204);
        assertThat(count("card", "column_id = ?", todoId)).isEqualTo(1);
    }

    @Test
    void pushingNeedsAToDoColumn() {
        signIn(manager);
        Item item = addOne("t");
        columService.deleteColum(todoId);

        Reply r = send(member, "POST", "/whiteboard/" + item.id() + "/push", null);

        assertThat(r.status()).isEqualTo(409);
        assertThat(r.message()).isEqualTo("Add a To do column first");
    }

    @Test
    void theStatusFollowsTheCardAndFinishedTasksCanBeCleared() {
        signIn(member);
        List<Item> items = add(boardId, "done", "doing", "waiting");
        Long done = whiteboard.push(items.get(0).id()).card().getCardId();
        Long doing = whiteboard.push(items.get(1).id()).card().getCardId();
        moveCard(done, doneId);
        moveCard(doing, doingId);
        assertThat(item(items.get(0).id()).card().status()).isEqualTo(ColumnType.DONE);
        assertThat(item(items.get(1).id()).card().status()).isEqualTo(ColumnType.IN_PROGRESS);
        messages();

        Reply r = send(member, "DELETE", board() + "/finished", null);

        assertThat(r.body().get("removed").asInt()).isEqualTo(1);
        assertThat(messages()).containsExactly(WHITEBOARD);
        assertThat(list()).extracting(Item::name).containsExactly("doing", "waiting");
        assertThat(count("card", "card_id = ?", done)).isEqualTo(1);
        assertThat(send(member, "DELETE", board() + "/finished", null).body().get("removed").asInt()).isZero();
        assertThat(messages()).isEmpty();
    }

    // ── Editing cards ────────────────────────────────────────

    @Test
    void patchingACardTellsAbsentFromNull() {
        signIn(member);
        Long cardId = newCard(todoId, "title");
        String path = "/card/" + cardId;

        Reply assigned = send(member, "PATCH", path,
                "{\"assignedTo\":" + viewer.getUserId() + ",\"description\":\"d\",\"version\":0}");
        assertThat(assigned.status()).isEqualTo(200);
        assertThat(assigned.body().get("assignedToName").asString()).isEqualTo("viewer");
        assertThat(assigned.body().get("title").asString()).isEqualTo("title");
        assertThat(assigned.body().get("version").asLong()).isEqualTo(1);

        Reply renamed = send(member, "PATCH", path, "{\"title\":\" new \",\"version\":1}");
        assertThat(renamed.body().get("assignedTo").asLong()).isEqualTo(viewer.getUserId());
        assertThat(renamed.body().get("description").asString()).isEqualTo("d");
        assertThat(renamed.body().get("title").asString()).isEqualTo("new");

        Reply unassigned = send(member, "PATCH", path, "{\"assignedTo\":null,\"description\":\"\",\"version\":2}");
        assertThat(unassigned.body().get("assignedTo").isNull()).isTrue();
        assertThat(unassigned.body().get("description").isNull()).isTrue();
        assertThat(unassigned.body().get("title").asString()).isEqualTo("new");

        Reply stale = send(member, "PATCH", path, "{\"title\":\"late\",\"version\":2}");
        assertThat(stale.status()).isEqualTo(409);
        assertThat(stale.message()).contains("Reload");
    }

    @Test
    void onlyPeopleWhoCanReadTheBoardCanBeAssigned() {
        signIn(member);
        Long cardId = newCard(todoId, "title");
        for (Users u : List.of(manager, leader, member, viewer)) {
            assertThat(send(member, "PATCH", "/card/" + cardId, "{\"assignedTo\":" + u.getUserId() + "}").status())
                    .as(u.getName()).isEqualTo(200);
        }
        messages();
        for (Long id : List.of(otherMember.getUserId(), outsider.getUserId(), 999999999L)) {
            Reply r = send(member, "PATCH", "/card/" + cardId, "{\"assignedTo\":" + id + "}");
            assertThat(r.status()).isEqualTo(400);
            assertThat(r.message()).isEqualTo("That person can't be assigned on this board");
        }
        assertThat(messages()).isEmpty();
    }

    @Test
    void cardTextIsCheckedOnCreateAndEdit() {
        signIn(member);
        Long cardId = newCard(todoId, "title");
        for (String field : List.of("\"title\":\"" + "t".repeat(256) + "\"", "\"title\":\"  \"",
                "\"title\":\"a\\u0000\"", "\"title\":\"ok\",\"description\":\"" + "d".repeat(2001) + "\"",
                "\"title\":\"ok\",\"description\":\"a\\u0000\"")) {
            assertThat(send(member, "PATCH", "/card/" + cardId, "{" + field + "}").status()).as(field)
                    .isEqualTo(400);
            assertThat(send(member, "POST", "/card/create", "{\"columnId\":" + todoId + "," + field + "}").status())
                    .as(field).isEqualTo(400);
        }
        // Longer than the old varchar(255): this used to answer "That already exists".
        assertThat(send(member, "POST", "/card/create", "{\"columnId\":" + todoId
                + ",\"title\":\"long\",\"description\":\"" + "d".repeat(2000) + "\"}").status()).isEqualTo(200);
    }

    // ── Live messages ────────────────────────────────────────

    @Test
    void oneMessagePerChange() {
        messages();
        send(member, "POST", board(), tasks(Map.of("name", "a"), Map.of("name", "b"), Map.of("name", "c")));
        assertThat(messages()).containsExactly(WHITEBOARD);
        signIn(member);
        Long id = list().getFirst().id();
        send(member, "PATCH", "/whiteboard/" + id, "{\"position\":7}");
        assertThat(messages()).containsExactly(WHITEBOARD);
        send(member, "DELETE", "/whiteboard/" + id, null);
        assertThat(messages()).containsExactly(WHITEBOARD);

        Reply card = send(member, "POST", "/card/create", "{\"columnId\":" + todoId + ",\"title\":\"c\"}");
        assertThat(messages()).containsExactly(CARDS);
        long cardId = card.body().get("cardId").asLong();
        send(member, "PATCH", "/card/" + cardId, "{\"title\":\"d\"}");
        assertThat(messages()).containsExactly(CARDS);
        send(member, "PUT", "/card/move/" + cardId, "{\"targetColumnId\":" + doneId + ",\"position\":1}");
        // A move keeps its own payload: the card itself.
        assertThat(messages()).singleElement().extracting("cardId").isEqualTo(cardId);
        send(member, "DELETE", "/card/" + cardId, null);
        assertThat(messages()).containsExactly(CARDS);

        Reply column = send(member, "POST", "/column/create",
                "{\"boardId\":" + boardId + ",\"name\":\"n\",\"type\":\"TODO\"}");
        assertThat(messages()).containsExactly(CARDS);
        send(member, "DELETE", "/column/" + column.body().get("columnId").asLong(), null);
        assertThat(messages()).containsExactly(CARDS);
    }

    @Test
    void messagesGoOutOnlyAfterCommit() {
        signIn(member);
        messages();
        TransactionTemplate tx = new TransactionTemplate(transactions);
        tx.executeWithoutResult(s -> {
            Item item = addOne("t");
            whiteboard.push(item.id());
            assertThat(messages()).isEmpty();
        });
        assertThat(messages()).containsExactlyInAnyOrder(WHITEBOARD, CARDS);

        tx.executeWithoutResult(s -> {
            addOne("undone");
            newCard(todoId, "undone");
            s.setRollbackOnly();
        });
        assertThat(messages()).isEmpty();
    }

    // ── Abuse ────────────────────────────────────────────────

    @Test
    void oversizedBodiesAreRefusedBeforeParsing() throws Exception {
        String huge = "{\"tasks\":[" + "{},".repeat(400_000) + "{}]}";
        assertThat(send(outsider, "POST", board(), huge).status()).isEqualTo(413);

        // No declared length: counted while it is read.
        HttpResponse<String> streamed = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + board()))
                .header("Authorization", "Bearer " + jwtService.generateToken(outsider))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofInputStream(() -> new java.io.ByteArrayInputStream(huge.getBytes())))
                .build(), HttpResponse.BodyHandlers.ofString());
        assertThat(streamed.statusCode()).isEqualTo(400);

        // The largest request the rules allow still fits: 100 tasks of full length, four bytes a character.
        Map<String, String> full = Map.of("name", "😀".repeat(255), "description", "😀".repeat(2000));
        assertThat(send(member, "POST", board(), tasks(java.util.Collections.nCopies(100, full).toArray())).status())
                .isEqualTo(200);
    }

    @Test
    void editsThatChangeNothingSendNoMessage() {
        signIn(member);
        Item task = add(boardId, "t").getFirst();
        Long cardId = newCard(todoId, "card");
        messages();
        assertThat(send(member, "PATCH", "/whiteboard/" + task.id(), "{}").status()).isEqualTo(200);
        assertThat(send(member, "PATCH", "/card/" + cardId, "{\"title\":\"card\"}").status()).isEqualTo(200);
        assertThat(messages()).isEmpty();
    }

    @Test
    void waitingForALockedBoardGivesUp() {
        signIn(member);
        long started = System.nanoTime();
        Reply reply = new TransactionTemplate(transactions).execute(s -> {
            jdbc.queryForList("select 1 from ctx_test.board where board_id = ? for update", boardId);
            return send(member, "POST", board(), tasks(Map.of("name", "late")));
        });
        assertThat(reply.status()).isEqualTo(409);
        assertThat(java.time.Duration.ofNanos(System.nanoTime() - started).toSeconds()).isBetween(2L, 8L);
    }

    @Test
    void theAssigneeFlagCannotBeSentByTheClient() {
        signIn(member);
        Long cardId = newCard(todoId, "card");
        send(member, "PATCH", "/card/" + cardId, "{\"assignedTo\":" + member.getUserId() + "}");
        Reply reply = send(member, "PATCH", "/card/" + cardId, "{\"assigneeSent\":true}");
        assertThat(reply.status()).isEqualTo(200);
        assertThat(reply.body().get("assignedTo").asLong()).isEqualTo(member.getUserId());
    }
}
