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

    private static final String BUSY = "Someone else changed this at the same time. Please try again.";

    @Test
    void lockFailuresAndDeadlocksAre409WithAFriendlyMessage() {
        MockHttpServletRequest request = new MockHttpServletRequest("PUT", "/team/1");
        GlobalExceptionHandler handler = new GlobalExceptionHandler();

        for (org.springframework.dao.DataAccessException ex : new org.springframework.dao.DataAccessException[]{
                new org.springframework.dao.CannotAcquireLockException("lock"),
                new org.springframework.dao.PessimisticLockingFailureException("pess"),
                new org.springframework.dao.DeadlockLoserDataAccessException("dead", null)}) {
            ResponseEntity<Map<String, Object>> res = handler.handleLockFailure(ex, request);
            assertThat(res.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
            assertThat(res.getBody()).containsEntry("message", BUSY);
        }
    }

    @Test
    void aGenericDataAccessErrorWithDeadlockSqlStateIsAlso409() {
        MockHttpServletRequest request = new MockHttpServletRequest("PUT", "/team/1");
        org.springframework.dao.DataAccessException ex = new org.springframework.dao.UncategorizedDataAccessException(
                "x", new java.sql.SQLException("deadlock detected", "40P01")) { };

        ResponseEntity<Map<String, Object>> res = new GlobalExceptionHandler().handleOtherDataAccess(ex, request);

        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(res.getBody()).containsEntry("message", BUSY);
    }

    @Test
    void anUnrelatedDataAccessErrorIsRethrown() {
        MockHttpServletRequest request = new MockHttpServletRequest("PUT", "/team/1");
        org.springframework.dao.DataAccessException ex = new org.springframework.dao.UncategorizedDataAccessException(
                "x", new java.sql.SQLException("boom", "XX000")) { };

        org.junit.jupiter.api.Assertions.assertSame(ex, org.junit.jupiter.api.Assertions.assertThrows(
                org.springframework.dao.DataAccessException.class,
                () -> new GlobalExceptionHandler().handleOtherDataAccess(ex, request)));
    }
}
