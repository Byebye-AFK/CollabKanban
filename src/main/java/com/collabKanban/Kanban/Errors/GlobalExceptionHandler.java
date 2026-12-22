package com.collabKanban.Kanban.Errors;

import jakarta.persistence.EntityNotFoundException;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.Map;

/**
 * Gives refusals their message, and turns persistence failures that the client
 * can recover from into proper status codes. The body has the same shape as Spring's default error JSON
 * ({timestamp, status, error, message, path}), so the frontend's
 * parseApiError() reads it without changes.
 *
 * Deliberately no catch-all Exception handler: anything unexpected stays a 500
 * from Spring's default error handling, which does not repeat the exception's
 * message, since that could carry internal details.
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    /**
     * The 4xx answers services throw on purpose; their reason is written for the person, so it is sent.
     * Spring's default error JSON would leave it out.
     */
    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, Object>> handleRefusal(
            ResponseStatusException ex, HttpServletRequest request) {
        HttpStatus status = HttpStatus.valueOf(ex.getStatusCode().value());
        boolean isSafe = status.is4xxClientError() && ex.getReason() != null;
        return error(status, isSafe ? ex.getReason() : status.getReasonPhrase(), request);
    }

    /**
     * Someone else committed a change to the same row first (@Version
     * mismatch at flush) on any versioned entity; the message is deliberately
     * entity-neutral. OptimisticLockingFailureException is the parent of
     * ObjectOptimisticLockingFailureException, so both are covered.
     *
     * This is one of two sources of a 409 on a card move. The other is the
     * explicit version check in CardService, which throws
     * ResponseStatusException(CONFLICT) when the client's version is stale;
     * handleRefusal answers that one. The frontend answers either 409
     * by resyncing the board.
     */
    @ExceptionHandler(OptimisticLockingFailureException.class)
    public ResponseEntity<Map<String, Object>> handleStaleWrite(
            OptimisticLockingFailureException ex, HttpServletRequest request) {
        log.debug("Optimistic lock conflict on {}", request.getRequestURI(), ex);
        return error(HttpStatus.CONFLICT,
                "Someone else changed this first. Reload and try again.", request);
    }

    /** A getReferenceById() proxy pointed at a row that does not exist. */
    @ExceptionHandler(EntityNotFoundException.class)
    public ResponseEntity<Map<String, Object>> handleMissingEntity(
            EntityNotFoundException ex, HttpServletRequest request) {
        log.debug("Missing entity on {}", request.getRequestURI(), ex);
        return error(HttpStatus.NOT_FOUND, "That item no longer exists.", request);
    }

    /** Over spring.servlet.multipart.max-file-size; the only upload is the profile picture. */
    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<Map<String, Object>> handleTooLarge(
            MaxUploadSizeExceededException ex, HttpServletRequest request) {
        log.debug("Upload too large on {}", request.getRequestURI(), ex);
        return error(HttpStatus.CONTENT_TOO_LARGE, "That picture is too large. The limit is 2 MB.", request);
    }

    /** A multipart body that cannot be read is the client's mistake, not a server error. */
    @ExceptionHandler(MultipartException.class)
    public ResponseEntity<Map<String, Object>> handleBadUpload(MultipartException ex, HttpServletRequest request) {
        log.debug("Unreadable upload on {}", request.getRequestURI(), ex);
        return error(HttpStatus.BAD_REQUEST, "The upload could not be read. Please try again.", request);
    }

    private static ResponseEntity<Map<String, Object>> error(
            HttpStatus status, String message, HttpServletRequest request) {
        return ResponseEntity.status(status).body(Map.of(
                "timestamp", Instant.now().toString(),
                "status", status.value(),
                "error", status.getReasonPhrase(),
                "message", message,
                "path", request.getRequestURI()));
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<Map<String, Object>> handleDuplicate(
            DataIntegrityViolationException ex, HttpServletRequest request) {
        log.debug("Constraint violation on {}", request.getRequestURI(), ex);
        return error(HttpStatus.CONFLICT, "That already exists.", request);
    }

    private static final String BUSY = "Someone else changed this at the same time. Please try again.";

    /** A row lock could not be had, or Postgres picked this transaction as a deadlock victim. */
    @ExceptionHandler(org.springframework.dao.PessimisticLockingFailureException.class)
    public ResponseEntity<Map<String, Object>> handleLockFailure(
            org.springframework.dao.DataAccessException ex, HttpServletRequest request) {
        log.warn("Lock failure on {}", request.getRequestURI(), ex);
        return error(HttpStatus.CONFLICT, BUSY, request);
    }

    /**
     * Other data-access errors are 409 only when the driver reported a deadlock (40P01), a lock timeout
     * (55P03) or a serialization failure (40001); anything else is rethrown so it stays a 500.
     */
    @ExceptionHandler(org.springframework.dao.DataAccessException.class)
    public ResponseEntity<Map<String, Object>> handleOtherDataAccess(
            org.springframework.dao.DataAccessException ex, HttpServletRequest request) {
        for (Throwable t = ex; t != null; t = t.getCause() == t ? null : t.getCause()) {
            if (t instanceof java.sql.SQLException sql && sql.getSQLState() != null
                    && java.util.Set.of("40P01", "55P03", "40001").contains(sql.getSQLState())) {
                log.warn("Lock-related SQL failure ({}) on {}", sql.getSQLState(), request.getRequestURI(), ex);
                return error(HttpStatus.CONFLICT, BUSY, request);
            }
        }
        throw ex;
    }
}
