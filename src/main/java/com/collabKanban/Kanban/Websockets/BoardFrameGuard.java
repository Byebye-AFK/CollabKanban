package com.collabKanban.Kanban.Websockets;

import com.collabKanban.Kanban.Access.AccessChangedEvent;
import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Boards.BoardRepo;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.authentication.MyuserDetailsService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.event.EventListener;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Outbound guard on the client channel. {@link StompAuthInterceptor} checks access once, when a client
 * subscribes; this checks again for every frame sent to /topic/board/{id}, so someone who was removed from
 * the team (or lost manager rights, or whose board or account was deleted) stops receiving frames while their
 * socket is still open. A frame the user may not read is dropped (preSend returns null). The same goes for a
 * session that connected before the account's token version changed (a Google sign-in claimed the account).
 *
 * To stay cheap the decision is cached per (session, board) for {@link #TTL_MILLIS}. Membership changes publish
 * an {@link AccessChangedEvent} (after commit) that evicts the affected user's entries at once, so the cache
 * only ever delays a revocation when an event is somehow missed.
 */
@Component
public class BoardFrameGuard implements ChannelInterceptor {

    private static final Logger log = LoggerFactory.getLogger(BoardFrameGuard.class);

    static final long TTL_MILLIS = 15_000L;
    private static final Pattern BOARD_TOPIC = Pattern.compile("^/topic/board/(\\d{1,18})$");

    private record Key(String sessionId, long boardId) {
    }

    private record Decision(long userId, boolean allowed, long expiresAt) {
    }

    private final StompSessionUsers sessions;
    private final BoardRepo boardRepo;
    private final AccessPolicy policy;
    private final MyuserDetailsService userDetailsService;
    private final LongSupplier nowMillis;
    private final Map<Key, Decision> cache = new ConcurrentHashMap<>();

    @Autowired
    public BoardFrameGuard(StompSessionUsers sessions, BoardRepo boardRepo, AccessPolicy policy,
                           MyuserDetailsService userDetailsService) {
        this(sessions, boardRepo, policy, userDetailsService, System::currentTimeMillis);
    }

    BoardFrameGuard(StompSessionUsers sessions, BoardRepo boardRepo, AccessPolicy policy,
                    MyuserDetailsService userDetailsService, LongSupplier nowMillis) {
        this.sessions = sessions;
        this.boardRepo = boardRepo;
        this.policy = policy;
        this.userDetailsService = userDetailsService;
        this.nowMillis = nowMillis;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        String destination = SimpMessageHeaderAccessor.getDestination(message.getHeaders());
        if (destination == null) {
            return message;
        }
        Matcher matcher = BOARD_TOPIC.matcher(destination);
        if (!matcher.matches()) {
            return message;
        }
        String sessionId = SimpMessageHeaderAccessor.getSessionId(message.getHeaders());
        long boardId = Long.parseLong(matcher.group(1));
        Optional<Users> user = sessions.get(sessionId);
        if (user.isEmpty()) {
            return null;
        }
        return mayRead(sessionId, user.get(), boardId) ? message : null;
    }

    private boolean mayRead(String sessionId, Users user, long boardId) {
        Key key = new Key(sessionId, boardId);
        long now = nowMillis.getAsLong();
        Decision cached = cache.get(key);
        if (cached != null && cached.expiresAt() > now) {
            return cached.allowed();
        }
        boolean allowed = userDetailsService.isStillCurrent(user)
                && boardRepo.findById(boardId).map(board -> policy.canReadBoard(user, board)).orElse(false);
        cache.put(key, new Decision(user.getUserId(), allowed, now + TTL_MILLIS));
        if (!allowed) {
            log.info("stomp_frame_dropped board={} user={}", boardId, user.getUserId());
        }
        return allowed;
    }

    /** Membership changed: forget the cached decisions of that user (or of everyone when userId is null). */
    @TransactionalEventListener(fallbackExecution = true)
    public void onAccessChanged(AccessChangedEvent event) {
        if (event.userId() == null) {
            cache.clear();
        } else {
            cache.values().removeIf(d -> d.userId() == event.userId());
        }
    }

    @EventListener
    public void onDisconnect(SessionDisconnectEvent event) {
        sessions.remove(event.getSessionId());
        cache.keySet().removeIf(key -> key.sessionId().equals(event.getSessionId()));
    }
}
