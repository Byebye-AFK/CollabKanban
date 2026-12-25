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
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.Objects;

/**
 * Cards: create, edit, move, read, delete.
 *
 * Every failure is a ResponseStatusException (400 / 403 / 404 / 409), so the
 * controller can always answer 200 with the body. Permission checks go
 * through WorkspaceAccess, which also covers boards that have no team.
 */
@Service
public class CardService {

    /** Gap between neighbouring card positions, so a move can land between two cards. */
    static final long POSITION_STEP = 1000L;

    static final String STALE_CARD_MESSAGE = "Someone else changed this card first. Reload and try again.";

    private final CardRepo cardRepo;
    private final ColumRepo columRepo;
    private final UserRepo userRepo;
    private final WorkspaceAccess access;
    private final AccessPolicy policy;
    private final ApplicationEventPublisher events;

    public CardService(CardRepo cardRepo, ColumRepo columRepo, UserRepo userRepo,
                       WorkspaceAccess access, AccessPolicy policy, ApplicationEventPublisher events) {
        this.cardRepo = cardRepo;
        this.columRepo = columRepo;
        this.userRepo = userRepo;
        this.access = access;
        this.policy = policy;
        this.events = events;
    }

    // ── Create ───────────────────────────────────────────────
    @Transactional
    public CardResponse createCard(CreateCardReq req) {
        String title = requireTitle(req == null ? null : req.getTitle());
        String description = TextRules.description(req.getDescription());
        if (req.getColumnId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Pick a column for the card");
        }

        // Authorise first: someone who may not edit the board must not be able to queue on the column's row lock.
        Colum found = columRepo.findById(req.getColumnId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Column not found"));
        access.requireBoardEditor(found.getBoard());
        // Locking the column row (not the top card) serialises creates in the
        // same column, including the very first one, when there is no card to lock.
        Colum column = cardRepo.lockColumn(req.getColumnId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Column not found"));

        Card card = new Card();
        card.setTitle(title);
        card.setDescription(description);
        card.setAssignedTo(findAssignee(req.getAssignedTo(), column.getBoard()));
        card.setColum(column);
        card.setPosition(req.getPosition() != null ? req.getPosition() : nextPosition(column));

        CardResponse res = toResponse(cardRepo.save(card));
        publishCardsChanged(column.getBoard());
        return res;
    }

    private Long nextPosition(Colum column) {
        Card top = cardRepo.findTop(column);
        if (top == null || top.getPosition() == null) {
            return POSITION_STEP;
        }
        return top.getPosition() + POSITION_STEP;
    }

    // The assignee must be able to read the board (a manager of its workspace
    // or on its team), otherwise a card could be assigned to someone who can
    // never see it.
    private Users findAssignee(Long userId, Board board) {
        if (userId == null) {
            return null;
        }
        // The caller was already authorised to edit this board. An unknown id gets the same answer as a
        // person who cannot see the board, so ids cannot be probed for existence or names.
        Users assignee = userRepo.findById(userId).orElse(null);
        if (assignee == null || !policy.canReadBoard(assignee, board)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "That person can't be assigned on this board");
        }
        return assignee;
    }

    // ── Edit ─────────────────────────────────────────────────
    @Transactional
    public CardResponse updateCard(Long cardId, UpdateCardReq req) {
        if (req == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Say what to change");
        }
        Card card = requireCard(cardId);
        Board board = card.getColum().getBoard();
        access.requireBoardEditor(board);
        requireCurrentVersion(card, req.getVersion());

        if (req.getTitle() != null) {
            card.setTitle(requireTitle(req.getTitle()));
        }
        if (req.getDescription() != null) {
            card.setDescription(TextRules.description(req.getDescription()));
        }
        if (req.isAssigneeSent()) {
            card.setAssignedTo(findAssignee(req.getAssignedTo(), board));
        }
        // Flush now so the response carries the incremented @Version.
        Long before = card.getVersion();
        CardResponse res = toResponse(cardRepo.saveAndFlush(card));
        // An edit that changes nothing sends no message, so it cannot be repeated to make everyone reload.
        if (!Objects.equals(before, res.getVersion())) {
            publishCardsChanged(board);
        }
        return res;
    }

    // ── Move ─────────────────────────────────────────────────
    @Transactional
    public CardResponse moveCard(Long cardId, MoveCardReq req) {
        if (req == null || req.getTargetColumnId() == null || req.getPosition() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A move needs a target column and a position");
        }

        Card card = requireCard(cardId);
        Board board = card.getColum().getBoard();
        access.requireBoardEditor(board);

        requireCurrentVersion(card, req.getVersion());

        Colum target = columRepo.findById(req.getTargetColumnId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Column not found"));
        if (target.getBoard() == null || !Objects.equals(target.getBoard().getBoardId(), board.getBoardId())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Cards can only move within their board");
        }

        card.setColum(target);
        card.setPosition(req.getPosition());
        // Flush now so the response carries the incremented @Version.
        CardResponse res = toResponse(cardRepo.saveAndFlush(card));

        events.publishEvent(new CardMovedEvent(board.getBoardId(), res));
        return res;
    }

    // ── Read ─────────────────────────────────────────────────
    @Transactional(readOnly = true)
    public CardResponse getCard(Long id) {
        Card card = requireCard(id);
        access.requireBoardReader(card.getColum().getBoard());
        return toResponse(card);
    }

    // ── Delete ───────────────────────────────────────────────
    @Transactional
    public CardResponse deleteCard(Long id) {
        Card card = requireCard(id);
        access.requireBoardEditor(card.getColum().getBoard());
        CardResponse res = toResponse(card);
        cardRepo.delete(card);
        publishCardsChanged(card.getColum().getBoard());
        return res;
    }

    // ── Helpers ──────────────────────────────────────────────
    private Card requireCard(Long cardId) {
        Card card = cardId == null ? null : cardRepo.findByCardId(cardId);
        // No column: it was deleted, cards and all, between reading the card and reading its column.
        if (card == null || card.getColum() == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Card not found");
        }
        // The same answer for a card on a board the caller cannot read, so ids cannot be probed.
        if (!policy.canReadBoard(access.currentUser(), card.getColum().getBoard())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Card not found");
        }
        return card;
    }

    private static String requireTitle(String title) {
        return TextRules.title(title, "Give the card a title",
                "Card titles can be up to " + TextRules.MAX_TITLE + " characters");
    }

    // The client echoes the version it last saw; a different one means its copy is stale.
    private static void requireCurrentVersion(Card card, Long version) {
        if (version != null && !Objects.equals(version, card.getVersion())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, STALE_CARD_MESSAGE);
        }
    }

    private void publishCardsChanged(Board board) {
        events.publishEvent(new BoardChangedEvent(board.getBoardId(), "cards"));
    }

    /** The one Card → CardResponse mapping, used by every response and broadcast. */
    private static CardResponse toResponse(Card card) {
        CardResponse res = new CardResponse();
        res.setCardId(card.getCardId());
        res.setColumnId(card.getColum() == null ? null : card.getColum().getColumnId());
        res.setTitle(card.getTitle());
        res.setDescription(card.getDescription());
        res.setPosition(card.getPosition());
        Users assignee = card.getAssignedTo();
        if (assignee != null) {
            res.setAssignedTo(assignee.getUserId());
            res.setAssignedToName(assignee.getName());
            res.setAssignedToAvatarPath(assignee.avatarPath());
        }
        res.setVersion(card.getVersion());
        return res;
    }
}
