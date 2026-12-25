package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.*;
import com.collabKanban.Kanban.authentication.JwtService;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/** The whiteboard fixture plus real HTTP calls and the live messages they cause. */
abstract class WhiteboardHttpFixture extends WhiteboardFixture {

    @LocalServerPort
    int port;

    @Autowired JwtService jwtService;
    @MockitoSpyBean SimpMessagingTemplate broker;

    final HttpClient http = HttpClient.newHttpClient();
    final JsonMapper mapper = JsonMapper.builder().build();

    record Reply(int status, JsonNode body) {
        String message() {
            return body.get("message").asString();
        }
    }

    Reply send(Users caller, String method, String path, String json) {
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

    String tasks(Object... tasks) {
        return mapper.writeValueAsString(Map.of("tasks", List.of(tasks)));
    }

    String board() {
        return "/board/" + boardId + "/whiteboard";
    }

    /** The messages sent to this board's topic since the last call. */
    List<Object> messages() {
        List<Object> sent = Mockito.mockingDetails(broker).getInvocations().stream()
                // Two arguments only: the template's own onward call to its three-argument form is recorded too.
                .filter(i -> i.getMethod().getName().equals("convertAndSend") && i.getArguments().length == 2)
                .filter(i -> ("/topic/board/" + boardId).equals(i.getArgument(0)))
                .map(i -> (Object) i.getArgument(1))
                .toList();
        Mockito.clearInvocations(broker);
        return sent;
    }

    static final Map<String, String> CARDS = Map.of("change", "cards");
    static final Map<String, String> WHITEBOARD = Map.of("change", "whiteboard");

    String json(Object value) {
        return mapper.writeValueAsString(value);
    }

    /** A 200 x 100 note's request entry; callers change what they need. */
    static Map<String, Object> note(Object... changes) {
        Map<String, Object> shape = new HashMap<>(Map.of("kind", "NOTE", "x", 0, "y", 0, "width", 200,
                "height", 100));
        for (int i = 0; i < changes.length; i += 2) {
            shape.put((String) changes[i], changes[i + 1]);
        }
        return shape;
    }

    String shapes(Object... shapes) {
        return json(Map.of("shapes", List.of(shapes)));
    }

    /** Adds notes through the API, as the member, and returns their ids. */
    List<Long> addNotes(int howMany) {
        Reply r = send(member, "POST", board() + "/shapes",
                shapes(IntStream.range(0, howMany).mapToObj(i -> note()).toArray()));
        assertThat(r.status()).isEqualTo(200);
        messages();
        return IntStream.range(0, howMany).mapToObj(i -> r.body().get("shapes").get(i).get("id").asLong()).toList();
    }
}
