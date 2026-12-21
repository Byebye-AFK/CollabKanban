package com.collabKanban.Kanban.Invite;

import com.collabKanban.Kanban.Invite.InviteDtos.*;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/** The limiter sits in front of the work: a refused call returns 429 and never reaches the service. */
class InviteControllerTest {

    InviteService invites = mock(InviteService.class);
    JoinRequestService requests = mock(JoinRequestService.class);
    WorkspaceAccess access = mock(WorkspaceAccess.class);
    InviteController controller =
            new InviteController(invites, requests, new InviteRateLimiter(Clock.systemUTC()), access);

    @Test
    void previewAndAcceptShareOneBudgetAndThen429() {
        Users u = new Users();
        u.setUserId(5L);
        when(access.currentUser()).thenReturn(u);
        MockHttpServletRequest http = new MockHttpServletRequest();
        http.setRemoteAddr("9.9.9.9");
        for (int i = 0; i < 10; i++) {
            controller.preview(new TokenReq("t"), http);
            controller.accept(new TokenReq("t"), http);
        }
        ResponseStatusException e = assertThrows(ResponseStatusException.class,
                () -> controller.accept(new TokenReq("t"), http));
        assertEquals(429, e.getStatusCode().value());
        assertThrows(ResponseStatusException.class, () -> controller.preview(new TokenReq("t"), http));
        verify(invites, times(10)).preview(any());
        verify(invites, times(10)).accept(any());
    }

    @Test
    void creationIsLimitedTo30PerHour() {
        Users u = new Users();
        u.setUserId(6L);
        when(access.currentUser()).thenReturn(u);
        for (int i = 0; i < 30; i++) {
            controller.create(new CreateInviteReq(1L, null, null, null));
        }
        assertEquals(429, assertThrows(ResponseStatusException.class,
                () -> controller.create(new CreateInviteReq(1L, null, null, null))).getStatusCode().value());
        verify(invites, times(30)).create(any());
    }
}
