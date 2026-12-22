package com.collabKanban.Kanban.Errors;

import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import static org.assertj.core.api.Assertions.assertThat;

/** People must see why a request was refused, over real HTTP, and never the inside of a server failure. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ErrorMessageTest {

    @LocalServerPort
    int port;

    @Test
    void aRefusalCarriesItsReason() throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/user/add"))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("{\"name\":\" \",\"email\":\"a@x.io\",\"password\":\"p\"}"))
                .build();

        HttpResponse<String> response = HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(400);
        assertThat(response.body()).contains("\"message\":\"Name", "\"path\":\"/user/add\"");
    }

    @Test
    void aServerFailureKeepsItsReasonToItself() {
        HttpServletRequest request = new MockHttpServletRequest("GET", "/x");
        var failure = new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "db host 10.0.0.1 refused");

        var answer = new GlobalExceptionHandler().handleRefusal(failure, request);

        assertThat(answer.getStatusCode()).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR);
        assertThat(answer.getBody()).containsEntry("message", "Internal Server Error");
    }

    @Test
    void aRefusalWithoutAReasonStillHasAMessage() {
        var answer = new GlobalExceptionHandler().handleRefusal(
                new ResponseStatusException(HttpStatus.NOT_FOUND), new MockHttpServletRequest("GET", "/x"));

        assertThat(answer.getBody()).containsEntry("message", "Not Found");
    }
}
