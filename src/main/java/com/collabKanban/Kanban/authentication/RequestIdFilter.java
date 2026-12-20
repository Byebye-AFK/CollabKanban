package com.collabKanban.Kanban.authentication;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Tags every request with an id: the client's X-Request-Id if it is a short
 * safe token, otherwise a random UUID. The id is in the logging MDC
 * ("requestId") and echoed in the X-Request-Id response header. Runs first so
 * security-filter logs carry it too.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class RequestIdFilter extends OncePerRequestFilter {

    public static final String HEADER = "X-Request-Id";
    public static final String MDC_KEY = "requestId";
    private static final Pattern SAFE = Pattern.compile("^[A-Za-z0-9._-]{1,64}$");

    /** Also run on the container's /error forward so those logs carry the id. */
    @Override
    protected boolean shouldNotFilterErrorDispatch() {
        return false;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain chain) throws ServletException, IOException {
        // On the /error dispatch the request attribute from the first pass
        // is reused, so the same id appears in both log stretches.
        String id = request.getAttribute(MDC_KEY) instanceof String existing ? existing : null;
        if (id == null) {
            String incoming = request.getHeader(HEADER);
            id = incoming != null && SAFE.matcher(incoming).matches()
                    ? incoming : UUID.randomUUID().toString();
            request.setAttribute(MDC_KEY, id);
        }
        MDC.put(MDC_KEY, id);
        response.setHeader(HEADER, id);
        try {
            chain.doFilter(request, response);
        } finally {
            MDC.remove(MDC_KEY);
        }
    }
}
