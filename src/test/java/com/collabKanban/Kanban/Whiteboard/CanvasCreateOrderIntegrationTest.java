package com.collabKanban.Kanban.Whiteboard;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/** Clients match what they asked for to what they got by its place in the answer. */
class CanvasCreateOrderIntegrationTest extends WhiteboardHttpFixture {

    private <T> List<T> read(JsonNode array, java.util.function.Function<JsonNode, T> field) {
        return IntStream.range(0, array.size()).mapToObj(i -> field.apply(array.get(i))).toList();
    }

    private JsonNode created(String path, String body, String list) {
        Reply r = send(member, "POST", board() + path, body);
        assertThat(r.status()).isEqualTo(200);
        return r.body().get(list);
    }

    @Test
    void everyCreateAnswersInRequestOrder() {
        signIn(member);
        List<String> names = IntStream.range(0, 30).mapToObj(i -> "t" + (i * 7 % 30)).toList();
        JsonNode tasks = created("", tasks(names.stream().map(n -> Map.of("name", n)).toArray()), "items");
        assertThat(read(tasks, t -> t.get("name").asString())).isEqualTo(names);

        // Cards asked for newest first, against the order of their ids.
        List<Long> cards = IntStream.range(0, 5).mapToObj(i -> newCard(todoId, "c" + i)).toList().reversed();
        JsonNode placed = created("/cards", json(Map.of("cards", cards.stream()
                .map(id -> Map.of("cardId", id, "x", 0, "y", 0)).toList())), "items");
        assertThat(read(placed, t -> t.get("card").get("cardId").asLong())).isEqualTo(cards);

        List<String> texts = List.of("d", "a", "c", "b");
        JsonNode shapes = created("/shapes", shapes(texts.stream().map(t -> note("text", t)).toArray()), "shapes");
        assertThat(read(shapes, s -> s.get("text").asString())).isEqualTo(texts);

        List<Long> ids = read(tasks, t -> t.get("id").asLong()).subList(0, 6).reversed();
        JsonNode arrows = created("/arrows", json(Map.of("arrows", IntStream.range(0, 5).mapToObj(i -> Map.of(
                "from", Map.of("type", "ITEM", "id", ids.get(i)),
                "to", Map.of("type", "ITEM", "id", ids.get(i + 1)))).toList())), "arrows");
        assertThat(read(arrows, a -> a.get("from").get("id").asLong())).isEqualTo(ids.subList(0, 5));
    }
}
