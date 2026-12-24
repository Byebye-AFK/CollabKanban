package com.collabKanban.Kanban.Whiteboard;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import tools.jackson.databind.JsonNode;

import static org.assertj.core.api.Assertions.assertThat;

/** What a card move tells the other people on the board: enough to redraw the card without asking again. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class CardMoveMessageIntegrationTest extends WhiteboardHttpFixture {

    @Test
    void theBroadcastAndTheAnswerSayWhereTheCardIsNow() {
        Reply created = send(member, "POST", "/card/create", "{\"columnId\":" + todoId + ",\"title\":\"c\"}");
        long cardId = created.body().get("cardId").asLong();
        long version = created.body().get("version").asLong();
        assertThat(created.body().get("columnId").asLong()).isEqualTo(todoId);
        messages();

        Reply moved = send(member, "PUT", "/card/move/" + cardId,
                "{\"targetColumnId\":" + doneId + ",\"position\":7,\"version\":" + version + "}");

        assertThat(moved.status()).isEqualTo(200);
        JsonNode sent = mapper.readTree(json(messages().getFirst()));
        for (JsonNode card : new JsonNode[]{moved.body(), sent}) {
            assertThat(card.get("cardId").asLong()).isEqualTo(cardId);
            assertThat(card.get("columnId").asLong()).isEqualTo(doneId);
            assertThat(card.get("position").asLong()).isEqualTo(7);
            assertThat(card.get("version").asLong()).isEqualTo(version + 1);
        }
    }

    @Test
    void theBoardGetSendsTheSameCardAsTheBroadcast() {
        Reply created = send(member, "POST", "/card/create", "{\"columnId\":" + todoId + ",\"title\":\"c\"}");
        messages();
        send(member, "PUT", "/card/move/" + created.body().get("cardId").asLong(),
                "{\"targetColumnId\":" + doneId + ",\"position\":7}");
        JsonNode sent = mapper.readTree(json(messages().getFirst()));

        Reply board = send(member, "GET", "/board/" + boardId, null);

        JsonNode listed = null;
        for (JsonNode column : board.body().get("columns")) {
            for (JsonNode card : column.get("cards")) {
                listed = card;
                assertThat(card.get("columnId").asLong()).isEqualTo(column.get("columnId").asLong());
            }
        }
        assertThat(listed).isEqualTo(sent);
    }
}
