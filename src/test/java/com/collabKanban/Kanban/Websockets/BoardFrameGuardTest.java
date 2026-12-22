package com.collabKanban.Kanban.Websockets;

import com.collabKanban.Kanban.Access.AccessChangedEvent;
import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Boards.BoardRepo;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.authentication.MyuserDetailsService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class BoardFrameGuardTest {

    private final MessageChannel channel = mock(MessageChannel.class);
    private final StompSessionUsers sessions = new StompSessionUsers();
    private final BoardRepo boardRepo = mock(BoardRepo.class);
    private final AccessPolicy policy = mock(AccessPolicy.class);
    private final MyuserDetailsService userDetailsService = mock(MyuserDetailsService.class);
    private final AtomicLong clock = new AtomicLong(1_000_000L);
    private BoardFrameGuard guard;
    private Users user;
    private Board board;

    @BeforeEach
    void setUp() {
        guard = new BoardFrameGuard(sessions, boardRepo, policy, userDetailsService, clock::get);
        user = new Users();
        user.setUserId(1L);
        board = new Board();
        board.setBoardId(5L);
        sessions.put("s1", user);
        when(userDetailsService.isStillCurrent(user)).thenReturn(true);
        when(boardRepo.findById(5L)).thenReturn(Optional.of(board));
    }

    private static Message<byte[]> frame(String sessionId, String destination) {
        SimpMessageHeaderAccessor accessor = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
        accessor.setSessionId(sessionId);
        accessor.setDestination(destination);
        accessor.setLeaveMutable(true);
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }

    @Test
    void aFrameToAReaderIsDelivered() {
        when(policy.canReadBoard(user, board)).thenReturn(true);
        Message<byte[]> frame = frame("s1", "/topic/board/5");

        assertThat(guard.preSend(frame, channel)).isSameAs(frame);
    }

    @Test
    void aRemovedMemberStopsReceivingFrames() {
        when(policy.canReadBoard(user, board)).thenReturn(true);
        assertThat(guard.preSend(frame("s1", "/topic/board/5"), channel)).isNotNull();

        // The member is removed: the service publishes an event, and the next frame is dropped at once,
        // even though the 15 s cache entry has not expired.
        when(policy.canReadBoard(user, board)).thenReturn(false);
        guard.onAccessChanged(new AccessChangedEvent(1L));

        assertThat(guard.preSend(frame("s1", "/topic/board/5"), channel)).isNull();
    }

    @Test
    void aSessionFromBeforeTheAccountWasClaimedStopsReceivingFrames() {
        when(policy.canReadBoard(user, board)).thenReturn(true);
        assertThat(guard.preSend(frame("s1", "/topic/board/5"), channel)).isNotNull();

        // The account may still read the board; only this session is too old.
        when(userDetailsService.isStillCurrent(user)).thenReturn(false);
        guard.onAccessChanged(new AccessChangedEvent(1L));

        assertThat(guard.preSend(frame("s1", "/topic/board/5"), channel)).isNull();
    }

    @Test
    void withoutAnEventARevocationIsStillSeenWhenTheCacheExpires() {
        when(policy.canReadBoard(user, board)).thenReturn(true);
        assertThat(guard.preSend(frame("s1", "/topic/board/5"), channel)).isNotNull();

        when(policy.canReadBoard(user, board)).thenReturn(false);
        clock.addAndGet(BoardFrameGuard.TTL_MILLIS - 1);
        assertThat(guard.preSend(frame("s1", "/topic/board/5"), channel)).isNotNull();   // still cached
        clock.addAndGet(2);
        assertThat(guard.preSend(frame("s1", "/topic/board/5"), channel)).isNull();      // expired, re-checked
    }

    @Test
    void theDecisionIsCachedSoTheDatabaseIsNotHitPerFrame() {
        when(policy.canReadBoard(user, board)).thenReturn(true);

        for (int i = 0; i < 20; i++) {
            guard.preSend(frame("s1", "/topic/board/5"), channel);
        }

        verify(policy, times(1)).canReadBoard(user, board);
    }

    @Test
    void anEventForAnotherUserKeepsThisUsersCache() {
        when(policy.canReadBoard(user, board)).thenReturn(true);
        guard.preSend(frame("s1", "/topic/board/5"), channel);

        guard.onAccessChanged(new AccessChangedEvent(2L));
        guard.preSend(frame("s1", "/topic/board/5"), channel);

        verify(policy, times(1)).canReadBoard(user, board);
    }

    @Test
    void anEveryoneEventClearsTheWholeCache() {
        when(policy.canReadBoard(user, board)).thenReturn(true);
        guard.preSend(frame("s1", "/topic/board/5"), channel);

        guard.onAccessChanged(AccessChangedEvent.everyone());
        guard.preSend(frame("s1", "/topic/board/5"), channel);

        verify(policy, times(2)).canReadBoard(user, board);
    }

    @Test
    void aDeletedBoardOrAnUnknownSessionDropsTheFrame() {
        when(boardRepo.findById(6L)).thenReturn(Optional.empty());

        assertThat(guard.preSend(frame("s1", "/topic/board/6"), channel)).isNull();
        assertThat(guard.preSend(frame("ghost", "/topic/board/5"), channel)).isNull();
    }

    @Test
    void framesToOtherDestinationsAndNonMessageFramesPassUntouched() {
        Message<byte[]> other = frame("s1", "/topic/card/move/5");
        Message<byte[]> noDestination = MessageBuilder.createMessage(new byte[0],
                SimpMessageHeaderAccessor.create(SimpMessageType.HEARTBEAT).getMessageHeaders());

        assertThat(guard.preSend(other, channel)).isSameAs(other);
        assertThat(guard.preSend(noDestination, channel)).isSameAs(noDestination);
        verify(policy, times(0)).canReadBoard(any(), any());
    }

    @Test
    void disconnectForgetsTheSessionAndItsCache() {
        when(policy.canReadBoard(user, board)).thenReturn(true);
        guard.preSend(frame("s1", "/topic/board/5"), channel);

        guard.onDisconnect(new SessionDisconnectEvent(this,
                MessageBuilder.createMessage(new byte[0], SimpMessageHeaderAccessor.create(SimpMessageType.DISCONNECT).getMessageHeaders()),
                "s1", CloseStatus.NORMAL));

        assertThat(sessions.get("s1")).isEmpty();
        assertThat(guard.preSend(frame("s1", "/topic/board/5"), channel)).isNull();
    }
}
