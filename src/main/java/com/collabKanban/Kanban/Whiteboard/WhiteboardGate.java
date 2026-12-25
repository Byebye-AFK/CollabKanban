package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Boards.BoardChangedEvent;
import com.collabKanban.Kanban.Boards.BoardRepo;
import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.util.Optional;
import java.util.function.Supplier;

/**
 * What every whiteboard service does around a change: authorise the caller, lock the board, and say that the
 * whiteboard changed. As in CardService, a change is authorised first, then locked, then made.
 *
 * Lock order, so that no two transactions wait for each other: board row, then card, task and shape rows (tasks
 * before shapes), then arrow rows, then column row (column deletion takes board, column, then the tasks of its cards,
 * which a push never holds).
 *
 * The board is locked first by everything that adds (tasks, cards, shapes, arrows), moves things, pushes, clears
 * finished tasks, removes in bulk, or deletes a task or a shape, and by column and board deletion. Deletes need it because arrows go
 * with either end: without it, two deletes could each remove one of a pair of opposed arrows and wait for the other.
 * Editing a task or shape, and deleting an arrow or a card, lock no board; each writes a single whiteboard row.
 *
 * The known exception is account deletion: it sets created_by to null on tasks of many boards without locking them.
 * Should that and another change wait for each other, the database stops one, which gets a 409 to try again.
 */
@Component
class WhiteboardGate {

    private final BoardRepo boardRepo;
    private final WorkspaceAccess access;
    private final AccessPolicy policy;
    private final ApplicationEventPublisher events;

    WhiteboardGate(BoardRepo boardRepo, WorkspaceAccess access, AccessPolicy policy,
                   ApplicationEventPublisher events) {
        this.boardRepo = boardRepo;
        this.access = access;
        this.policy = policy;
        this.events = events;
    }

    /** 404 for a board that does not exist or that the caller cannot read. */
    void requireReader(Long boardId) {
        access.requireBoardReader(requireBoard(boardId));
    }

    void requireEditor(Long boardId) {
        access.requireBoardEditor(requireBoard(boardId));
    }

    /**
     * The board of a task, shape or arrow the caller may change. One on a board they cannot read answers exactly
     * like one that does not exist, so ids cannot be probed; someone who can only read it gets WorkspaceAccess's
     * 403.
     */
    Long requireEditableBoard(Optional<Long> boardId, Supplier<ResponseStatusException> notFound) {
        Board board = boardId.flatMap(boardRepo::findById).orElseThrow(notFound);
        if (!policy.canReadBoard(access.currentUser(), board)) {
            throw notFound.get();
        }
        access.requireBoardEditor(board);
        return board.getBoardId();
    }

    /** Queues everything that adds to this board or moves many things on it. */
    void lockBoard(Long boardId) {
        boardRepo.lockBoard(boardId).orElseThrow(WhiteboardGate::boardNotFound);
    }

    Long currentUserId() {
        return access.currentUser().getUserId();
    }

    /** Sent once the change has committed. */
    void publishChanged(Long boardId) {
        events.publishEvent(new BoardChangedEvent(boardId, "whiteboard"));
    }

    private Board requireBoard(Long boardId) {
        return boardRepo.findById(boardId).orElseThrow(WhiteboardGate::boardNotFound);
    }

    private static ResponseStatusException boardNotFound() {
        return CanvasRules.notFound("Board not found");
    }
}
