package com.collabKanban.Kanban.Invite;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Collections;

/**
 * Works out the caller's IP for the per-IP rate limit and stores it as a request attribute.
 *
 * With {@code server.forward-headers-strategy=framework}, Spring's own filter takes the LEFTMOST
 * X-Forwarded-For entry as the remote address, and a client can put anything there. A proxy only ever appends
 * the address it saw, so the trustworthy entries are the ones at the RIGHT end: with {@code trustedHops}
 * proxies in front of the app, the client address is the entry {@code trustedHops} from the right. This filter
 * runs before Spring's (see {@link InviteConfig}) so it still sees the raw header; with no header, or fewer
 * entries than trusted hops, it falls back to the socket address.
 */
public class ClientIpFilter extends OncePerRequestFilter {

    public static final String ATTRIBUTE = "invite.clientIp";

    private final int trustedHops;

    public ClientIpFilter(int trustedHops) {
        this.trustedHops = Math.max(1, trustedHops);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        request.setAttribute(ATTRIBUTE, resolve(request));
        chain.doFilter(request, response);
    }

    String resolve(HttpServletRequest request) {
        StringBuilder joined = new StringBuilder();
        for (String line : Collections.list(request.getHeaders("X-Forwarded-For"))) {
            if (joined.length() > 0) {
                joined.append(',');
            }
            joined.append(line);
        }
        if (joined.length() > 0) {
            String[] entries = joined.toString().split(",", -1);
            int index = entries.length - trustedHops;
            if (index >= 0 && !entries[index].isBlank()) {
                return entries[index].trim();
            }
        }
        return request.getRemoteAddr();
    }

    /** The address to rate-limit on: the filter's result, or the socket address if the filter did not run. */
    public static String of(HttpServletRequest request) {
        Object value = request.getAttribute(ATTRIBUTE);
        return value instanceof String s ? s : request.getRemoteAddr();
    }
}
