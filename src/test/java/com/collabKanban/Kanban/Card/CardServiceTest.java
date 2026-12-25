package com.collabKanban.Kanban.Card;

import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Boards.BoardChangedEvent;
import com.collabKanban.Kanban.Boards.Colum;
import com.collabKanban.Kanban.Boards.ColumRepo;
import com.collabKanban.Kanban.DTO.CreateCardReq;
import com.collabKanban.Kanban.DTO.MoveCardReq;
import com.collabKanban.Kanban.DTO.UpdateCardReq;
import com.collabKanban.Kanban.Response.CardResponse;
import com.collabKanban.Kanban.UserSpace.UserRepo;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.same;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class CardServiceTest {

    @Mock private CardRepo cardRepo;
    @Mock private ColumRepo columRepo;
    @Mock private UserRepo userRepo;
    @Mock private WorkspaceAccess access;
    @Mock private AccessPolicy policy;
    @Mock private ApplicationEventPublisher events;

    private CardService service;

    @BeforeEach
    void setUp() {
        service = new CardService(cardRepo, columRepo, userRepo, access, policy, events);
        // Callers can read the board unless a test says otherwise.
        Users caller = new Users();
        lenient().when(access.currentUser()).thenReturn(caller);
        lenient().when(policy.canReadBoard(same(caller), any())).thenReturn(true);
    }

    // ── Fixtures ─────────────────────────────────────────────
    private static Board board(long id) {
        Board board = new Board();
        board.setBoardId(id);
        return board; // no team: the case that used to fail (#6)
    }

    private static Colum column(long id, Board board) {
        Colum column = new Colum();
        column.setColumnId(id);
        column.setBoard(board);
        return column;
    }

    private static Card card(long id, Colum column, long version) {
        Card card = new Card();
        card.setCardId(id);
        card.setTitle("Card " + id);
        card.setDescription("Details");
        card.setPosition(1000L);
        card.setColum(column);
        card.setVersion(version);
        return card;
    }

    private static MoveCardReq move(long targetColumnId, long position, Long version) {
        MoveCardReq req = new MoveCardReq();
        req.setTargetColumnId(targetColumnId);
        req.setPosition(position);
        req.setVersion(version);
        return req;
    }

    private static CreateCardReq create(String title, Long columnId, Long position) {
        CreateCardReq req = new CreateCardReq();
        req.setTitle(title);
        req.setColumnId(columnId);
        req.setPosition(position);
        return req;
    }

    private static HttpStatus statusOf(ResponseStatusException ex) {
        return HttpStatus.valueOf(ex.getStatusCode().value());
    }

    // ── Assignee ─────────────────────────────────────────────
    private Users assignee() {
        Users u = new Users();
        u.setUserId(7L);
        u.setName("Grace");
        return u;
    }

    @Test
    void assigneeWhoCanReadTheBoardIsAccepted() {
        Board board = board(1L);
        Colum column = column(10L, board);
        Users grace = assignee();
        when(columRepo.findById(10L)).thenReturn(Optional.of(column));
        when(cardRepo.lockColumn(10L)).thenReturn(Optional.of(column));
        when(userRepo.findById(7L)).thenReturn(Optional.of(grace));
        when(policy.canReadBoard(grace, board)).thenReturn(true);
        when(cardRepo.save(any(Card.class))).thenAnswer(inv -> inv.getArgument(0));
        CreateCardReq req = create("Task", 10L, 1000L);
        req.setAssignedTo(7L);

        CardResponse res = service.createCard(req);

        assertEquals(7L, res.getAssignedTo());
    }

    @Test
    void assigneeWhoCannotReadTheBoardIs400AndNothingIsSaved() {
        Board board = board(1L);
        Colum column = column(10L, board);
        Users grace = assignee();
        when(columRepo.findById(10L)).thenReturn(Optional.of(column));
        when(cardRepo.lockColumn(10L)).thenReturn(Optional.of(column));
        when(userRepo.findById(7L)).thenReturn(Optional.of(grace));
        when(policy.canReadBoard(grace, board)).thenReturn(false);
        CreateCardReq req = create("Task", 10L, 1000L);
        req.setAssignedTo(7L);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.createCard(req));

        assertEquals(HttpStatus.BAD_REQUEST, statusOf(ex));
        assertEquals("That person can't be assigned on this board", ex.getReason());
        verify(cardRepo, never()).save(any());
    }

    @Test
    void anUnknownAssigneeIdGetsTheSameGeneric400() {
        Colum column = column(10L, board(1L));
        when(columRepo.findById(10L)).thenReturn(Optional.of(column));
        when(cardRepo.lockColumn(10L)).thenReturn(Optional.of(column));
        when(userRepo.findById(7L)).thenReturn(Optional.empty());
        CreateCardReq req = create("Task", 10L, 1000L);
        req.setAssignedTo(7L);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.createCard(req));

        assertEquals(HttpStatus.BAD_REQUEST, statusOf(ex));
        assertEquals("That person can't be assigned on this board", ex.getReason());
    }

    // ── Move ─────────────────────────────────────────────────
    @Test
    void aMoveAnswersAndBroadcastsTheColumnTheCardIsNowIn() {
        Board board = board(1L);
        when(cardRepo.findByCardId(100L)).thenReturn(card(100L, column(10L, board), 3L));
        when(columRepo.findById(20L)).thenReturn(Optional.of(column(20L, board)));
        when(cardRepo.saveAndFlush(any())).thenAnswer(i -> i.getArgument(0));

        CardResponse res = service.moveCard(100L, move(20L, 2000L, 3L));

        assertEquals(20L, res.getColumnId());
        ArgumentCaptor<CardMovedEvent> event = ArgumentCaptor.forClass(CardMovedEvent.class);
        verify(events).publishEvent(event.capture());
        assertEquals(20L, event.getValue().res().getColumnId());
    }

    @Test
    void moveOfMissingCardIs404NotNullPointer() {
        when(cardRepo.findByCardId(99L)).thenReturn(null);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.moveCard(99L, move(20L, 2000L, null)));

        assertEquals(HttpStatus.NOT_FOUND, statusOf(ex));
        verify(cardRepo, never()).saveAndFlush(any());
    }

    @Test
    void moveWithStaleVersionIs409() {
        Board board = board(1L);
        when(cardRepo.findByCardId(100L)).thenReturn(card(100L, column(10L, board), 3L));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.moveCard(100L, move(20L, 2000L, 2L)));

        assertEquals(HttpStatus.CONFLICT, statusOf(ex));
        verify(cardRepo, never()).saveAndFlush(any());
        verify(events, never()).publishEvent(any());
    }

    @Test
    void moveToAnotherBoardsColumnIs400() {
        when(cardRepo.findByCardId(100L)).thenReturn(card(100L, column(10L, board(1L)), 0L));
        when(columRepo.findById(50L)).thenReturn(Optional.of(column(50L, board(2L))));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.moveCard(100L, move(50L, 2000L, null)));

        assertEquals(HttpStatus.BAD_REQUEST, statusOf(ex));
        verify(cardRepo, never()).saveAndFlush(any());
    }

    @Test
    void moveToMissingColumnIs404() {
        when(cardRepo.findByCardId(100L)).thenReturn(card(100L, column(10L, board(1L)), 0L));
        when(columRepo.findById(77L)).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.moveCard(100L, move(77L, 2000L, null)));

        assertEquals(HttpStatus.NOT_FOUND, statusOf(ex));
    }

    @Test
    void moveIsForbiddenWhenAccessCheckFails() {
        Board board = board(1L);
        when(cardRepo.findByCardId(100L)).thenReturn(card(100L, column(10L, board), 0L));
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "no"))
                .when(access).requireBoardEditor(board);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.moveCard(100L, move(20L, 2000L, null)));

        assertEquals(HttpStatus.FORBIDDEN, statusOf(ex));
        verify(cardRepo, never()).saveAndFlush(any());
    }

    @Test
    void moveOnTeamlessBoardSucceedsAndBroadcastsFullCard() {
        Board board = board(1L);
        Colum target = column(20L, board);
        when(cardRepo.findByCardId(100L)).thenReturn(card(100L, column(10L, board), 3L));
        when(columRepo.findById(20L)).thenReturn(Optional.of(target));
        when(cardRepo.saveAndFlush(any(Card.class))).thenAnswer(inv -> {
            Card saved = inv.getArgument(0);
            saved.setVersion(saved.getVersion() + 1); // what the flush does
            return saved;
        });

        CardResponse res = service.moveCard(100L, move(20L, 2500L, 3L));

        verify(access).requireBoardEditor(board);
        assertEquals(2500L, res.getPosition());
        assertEquals(4L, res.getVersion());
        assertEquals("Details", res.getDescription());
        assertNull(res.getAssignedTo());

        ArgumentCaptor<CardMovedEvent> event = ArgumentCaptor.forClass(CardMovedEvent.class);
        verify(events).publishEvent(event.capture());
        assertEquals(1L, event.getValue().boardId());
        assertEquals(res, event.getValue().res());
    }

    // ── Read ─────────────────────────────────────────────────
    @Test
    void unassignedCardCanBeRead() {
        Board board = board(1L);
        when(cardRepo.findByCardId(100L)).thenReturn(card(100L, column(10L, board), 5L));

        CardResponse res = service.getCard(100L);

        verify(access).requireBoardReader(board);
        assertNull(res.getAssignedTo());
        assertEquals(5L, res.getVersion());
        assertEquals("Card 100", res.getTitle());
    }

    @Test
    void assignedCardReportsAssigneeId() {
        Card card = card(100L, column(10L, board(1L)), 0L);
        Users user = new Users();
        user.setUserId(7L);
        card.setAssignedTo(user);
        when(cardRepo.findByCardId(100L)).thenReturn(card);

        assertEquals(7L, service.getCard(100L).getAssignedTo());
    }

    @Test
    void readingMissingCardIs404() {
        when(cardRepo.findByCardId(1L)).thenReturn(null);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.getCard(1L));

        assertEquals(HttpStatus.NOT_FOUND, statusOf(ex));
    }

    // ── Create ───────────────────────────────────────────────
    @Test
    void createHonoursClientPosition() {
        Colum column = column(10L, board(1L));
        when(columRepo.findById(10L)).thenReturn(Optional.of(column));
        when(cardRepo.lockColumn(10L)).thenReturn(Optional.of(column));
        when(cardRepo.save(any(Card.class))).thenAnswer(inv -> inv.getArgument(0));

        CardResponse res = service.createCard(create("Write tests", 10L, 4242L));

        assertEquals(4242L, res.getPosition());
        verify(access).requireBoardEditor(column.getBoard());
        verify(cardRepo, never()).findTop(any());
    }

    @Test
    void createIsAuthorisedBeforeTheColumnRowLockIsTaken() {
        Colum column = column(10L, board(1L));
        when(columRepo.findById(10L)).thenReturn(Optional.of(column));
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN)).when(access).requireBoardEditor(column.getBoard());

        assertThrows(ResponseStatusException.class, () -> service.createCard(create("T", 10L, null)));

        verify(cardRepo, never()).lockColumn(any());
    }

    @Test
    void createInEmptyColumnUses1000() {
        Colum column = column(10L, board(1L));
        when(columRepo.findById(10L)).thenReturn(Optional.of(column));
        when(cardRepo.lockColumn(10L)).thenReturn(Optional.of(column));
        when(cardRepo.findTop(column)).thenReturn(null);
        when(cardRepo.save(any(Card.class))).thenAnswer(inv -> inv.getArgument(0));

        CardResponse res = service.createCard(create("First", 10L, null));

        assertEquals(1000L, res.getPosition());
    }

    @Test
    void createAfterExistingCardAddsStep() {
        Colum column = column(10L, board(1L));
        when(columRepo.findById(10L)).thenReturn(Optional.of(column));
        when(cardRepo.lockColumn(10L)).thenReturn(Optional.of(column));
        when(cardRepo.findTop(column)).thenReturn(card(5L, column, 0L)); // position 1000
        when(cardRepo.save(any(Card.class))).thenAnswer(inv -> inv.getArgument(0));

        assertEquals(2000L, service.createCard(create("Second", 10L, null)).getPosition());
    }

    @Test
    void createWithBlankTitleIs400() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.createCard(create("  ", 10L, null)));

        assertEquals(HttpStatus.BAD_REQUEST, statusOf(ex));
        verify(cardRepo, never()).save(any());
    }

    @Test
    void createWithoutColumnIs400() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.createCard(create("Title", null, null)));

        assertEquals(HttpStatus.BAD_REQUEST, statusOf(ex));
    }

    @Test
    void createInMissingColumnIs404() {
        when(columRepo.findById(10L)).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.createCard(create("Title", 10L, null)));

        assertEquals(HttpStatus.NOT_FOUND, statusOf(ex));
        verify(cardRepo, never()).lockColumn(any());
    }

    // ── Edit ─────────────────────────────────────────────────
    @Test
    void editWithStaleVersionIs409AndAnnouncesNothing() {
        when(cardRepo.findByCardId(100L)).thenReturn(card(100L, column(10L, board(1L)), 3L));
        UpdateCardReq req = new UpdateCardReq();
        req.setTitle("New");
        req.setVersion(2L);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.updateCard(100L, req));

        assertEquals(HttpStatus.CONFLICT, statusOf(ex));
        verify(cardRepo, never()).saveAndFlush(any());
        verify(events, never()).publishEvent(any());
    }

    @Test
    void editWithoutAssigneeKeepsIt() {
        Card card = card(100L, column(10L, board(1L)), 0L);
        card.setAssignedTo(assignee());
        when(cardRepo.findByCardId(100L)).thenReturn(card);
        when(cardRepo.saveAndFlush(card)).thenAnswer(call -> {
            card.setVersion(1L); // as Hibernate does when something changed
            return card;
        });
        UpdateCardReq req = new UpdateCardReq();
        req.setTitle("  New  ");

        CardResponse res = service.updateCard(100L, req);

        assertEquals("New", res.getTitle());
        assertEquals("Details", res.getDescription());
        assertEquals(7L, res.getAssignedTo());
        verify(events).publishEvent(new BoardChangedEvent(1L, "cards"));
    }

    // ── Delete ───────────────────────────────────────────────
    @Test
    void deleteChecksEditorAndRemovesCard() {
        Board board = board(1L);
        Card card = card(100L, column(10L, board), 0L);
        when(cardRepo.findByCardId(100L)).thenReturn(card);

        CardResponse res = service.deleteCard(100L);

        verify(access).requireBoardEditor(board);
        verify(cardRepo).delete(card);
        assertEquals(100L, res.getCardId());
    }
}
