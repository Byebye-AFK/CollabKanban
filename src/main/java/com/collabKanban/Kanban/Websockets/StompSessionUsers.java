package com.collabKanban.Kanban.Websockets;

import com.collabKanban.Kanban.UserSpace.Users;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Which user is behind which STOMP session. Filled on CONNECT, read by {@link BoardFrameGuard} (outbound
 * frames carry a session id but not the user), emptied when the session disconnects.
 */
@Component
public class StompSessionUsers {

    private final Map<String, Users> bySession = new ConcurrentHashMap<>();

    public void put(String sessionId, Users user) {
        if (sessionId != null && user != null) {
            bySession.put(sessionId, user);
        }
    }

    public Optional<Users> get(String sessionId) {
        return sessionId == null ? Optional.empty() : Optional.ofNullable(bySession.get(sessionId));
    }

    public void remove(String sessionId) {
        if (sessionId != null) {
            bySession.remove(sessionId);
        }
    }
}
