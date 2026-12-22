package com.collabKanban.Kanban;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * /actuator/health is for uptime pingers: reachable without signing in, and it
 * says only UP or DOWN (no database or disk details). No other actuator
 * endpoint is exposed.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class HealthEndpointTest {

    @LocalServerPort
    int port;

    private final HttpClient http = HttpClient.newHttpClient();

    private HttpResponse<String> call(String method, String path) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .method(method, HttpRequest.BodyPublishers.noBody())
                .build();
        return http.send(request, HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void healthIsPublicAndSaysUp() throws Exception {
        HttpResponse<String> response = call("GET", "/actuator/health");

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.body()).contains("\"status\":\"UP\"");
    }

    @Test
    void healthShowsNoDetails() throws Exception {
        String body = call("GET", "/actuator/health").body();

        assertThat(body).doesNotContain("components").doesNotContain("details").doesNotContain("db");
    }

    @Test
    void headRequestsWorkForPingers() throws Exception {
        assertThat(call("HEAD", "/actuator/health").statusCode()).isEqualTo(200);
    }

    // Pingers are often configured with a trailing slash or a probe group;
    // those must not get the sign-in 401 either.
    @Test
    void trailingSlashAndProbeGroupsArePublic() throws Exception {
        for (String path : new String[]{"/actuator/health/", "/actuator/health/liveness", "/actuator/health/readiness"}) {
            HttpResponse<String> response = call("GET", path);
            assertThat(response.statusCode()).as(path).isEqualTo(200);
            assertThat(response.body()).as(path).contains("\"status\":\"UP\"");
        }
    }

    @Test
    void otherActuatorEndpointsAreNotExposed() throws Exception {
        for (String path : new String[]{"/actuator/env", "/actuator/beans", "/actuator/info", "/actuator"}) {
            int status = call("GET", path).statusCode();
            assertThat(status).as(path).isIn(401, 403, 404);
        }
    }
}
