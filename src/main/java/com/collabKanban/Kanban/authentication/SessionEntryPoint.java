package com.collabKanban.Kanban.authentication;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.AuthenticationEntryPoint;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;

/**
 * 401 for unauthenticated requests, in the same JSON shape as
 * GlobalExceptionHandler ({timestamp, status, error, message, path}) plus a
 * machine-readable "code" the SPA uses to drop the session.
 *
 * "path" is always null: URLs may carry secrets (invite tokens) and must
 * never be echoed back. All values are constants, so no JSON escaping needed.
 */
public class SessionEntryPoint implements AuthenticationEntryPoint {

    @Override
    public void commence(HttpServletRequest request, HttpServletResponse response,
                         AuthenticationException authException) throws IOException {
        HttpStatus status = HttpStatus.UNAUTHORIZED;
        response.setStatus(status.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getWriter().write("{\"timestamp\":\"" + Instant.now()
                + "\",\"status\":" + status.value()
                + ",\"error\":\"" + status.getReasonPhrase()
                + "\",\"message\":\"Please sign in again\""
                + ",\"code\":\"SESSION_INVALID\""
                + ",\"path\":null}");
    }
}
