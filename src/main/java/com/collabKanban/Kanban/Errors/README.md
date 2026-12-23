# Errors

## Overview
One `@RestControllerAdvice`, `GlobalExceptionHandler`, sends the message
of the refusals services throw and turns persistence exceptions into HTTP errors. The body has the same JSON shape as Spring's
default error response, so the frontend's `parseApiError` reads both the same
way.

## Interface
| Handler | Exception | Status | `message` |
|---|---|---|---|
| `handleRefusal` | `ResponseStatusException` | its own | its reason for a 4xx; only the status phrase for a 5xx or when it has none |
| `handleStaleWrite` | `OptimisticLockingFailureException` (and subclasses, e.g. `ObjectOptimisticLockingFailureException`) | 409 CONFLICT | "Someone else changed this first. Reload and try again." (entity-neutral: it covers any versioned entity) |
| `handleMissingEntity` | `jakarta.persistence.EntityNotFoundException` | 404 NOT_FOUND | "That item no longer exists." |
| `handleDuplicate` | `DataIntegrityViolationException` | 409 CONFLICT | "That already exists." |

They return `ResponseEntity<Map<String,Object>>`, built by the private
`error()` helper, with the body
`{ timestamp, status, error, message, path }`. `timestamp` is
`Instant.now().toString()` and `path` is `request.getRequestURI()`.

Two more handlers cover the profile picture upload:
`MaxUploadSizeExceededException` is a 413 "That picture is too large. The
limit is 2 MB.", and any other `MultipartException` a 400.

`BodyLimitFilter` refuses bodies over 1 MB before they are parsed: 413 when the
length is declared, 400 when it is only found out while reading. Multipart
uploads keep their own limit.

A row lock not had within 3 seconds (`lock_timeout`, set on every pooled
connection in `application.properties`) is a 409 "please try again".

## Invariants
- There is deliberately no catch-all `Exception`/`Throwable` handler. Any other
  exception falls through to Spring's default error handling, which answers 500
  without the exception's message, so internal details stay in the log.
- A 409 on a card move has two sources, and the frontend resyncs the board on
  either:
  - the explicit version check in `Card/CardService`, which throws
    `ResponseStatusException(CONFLICT, ...)` when the version the client sent
    is stale (`handleRefusal` answers it);
  - `handleStaleWrite`, when two move transactions overlap on the server and
    the `@Version` check in [`../Card/README.md`](../Card/README.md) fails at
    flush.
- `handleDuplicate` is the backstop for unique columns. Signup checks for an
  existing email first and answers its own 409, so this handler only sees a
  race between two signups.
- A handler only sees exceptions that reach it unwrapped. Services throw
  `ResponseStatusException` or let these exceptions propagate as they are.

## Side Effects
- Each handler logs the request URI and the exception at DEBUG level through
  SLF4J.

## Verification
- Run: `mvn test` (from the repository root)
