package com.collabKanban.Kanban.Errors;

import org.junit.jupiter.api.Test;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class GlobalExceptionHandlerTest {

    @Test
    void staleWrite_is409WithEntityNeutralMessageAndUsualShape() {
        MockHttpServletRequest request = new MockHttpServletRequest("PUT", "/anything/1");

        ResponseEntity<Map<String, Object>> res = new GlobalExceptionHandler()
                .handleStaleWrite(new OptimisticLockingFailureException("stale"), request);

        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(res.getBody())
                .containsEntry("status", 409)
                .containsEntry("error", "Conflict")
                .containsEntry("message", "Someone else changed this first. Reload and try again.")
                .containsEntry("path", "/anything/1")
                .containsKey("timestamp");
    }
}
