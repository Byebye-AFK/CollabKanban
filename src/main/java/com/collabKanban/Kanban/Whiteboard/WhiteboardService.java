package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Boards.BoardChangedEvent;
import com.collabKanban.Kanban.Boards.BoardRepo;
import com.collabKanban.Kanban.Card.CardService;
import com.collabKanban.Kanban.Card.TextRules;
import com.collabKanban.Kanban.DTO.CreateCardReq;
import com.collabKanban.Kanban.Response.CardResponse;
import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.*;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Limit;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * A board's whiteboard: tasks people note down, and push onto the board as cards. Board readers see it, board
 * editors change it. As in CardService, every change is authorised first, then locked, then made.
 *
 * Lock order, so that no two transactions wait for each other: board row, then task row, then column row (column
 * deletion takes board, column, then the tasks of its cards, which a push never holds). Adding,
 * pushing and clearing lock the board (as do deleting a column or a board); editing and deleting one task lock only
 * that task and nothing after it.
 */
@Service
public class WhiteboardService {

    static final int MAX_TASKS = 200;
    static final int MAX_TASKS_PER_REQUEST = 100;
    static final long POSITION_STEP = 1000L;
    /** The largest position a browser holds exactly; it also keeps "goes last" clear of overflow. */
    static final long MAX_POSITION = (1L << 53) - 1;

    static final String STALE_MESSAGE = "Someone else changed this task first. Reload and try again.";
    static final String PUSHED_MESSAGE = "Edit this task on its card";

    private final WhiteboardRepo items;
    private final BoardRepo boardRepo;
    private final CardService cardService;
    private final WorkspaceAccess access;
    private final AccessPolicy policy;
    private final ApplicationEventPublisher events;

    public WhiteboardService(WhiteboardRepo items, BoardRepo boardRepo, CardService cardService,
                             WorkspaceAccess access, AccessPolicy policy, ApplicationEventPublisher events) {
        this.items = items;
        this.boardRepo = boardRepo;
        this.cardService = cardService;
        this.access = access;
        this.policy = policy;
        this.events = events;
    }

    // ── Read ─────────────────────────────────────────────────
    @Transactional(readOnly = true)
    public Whiteboard list(Long boardId) {
        access.requireBoardReader(requireBoard(boardId));
        return new Whiteboard(items.rows(boardId).stream().map(Item::of).toList(), MAX_TASKS);
    }

    // ── Add ──────────────────────────────────────────────────
    @Transactional
    public AddedTasks add(Long boardId, AddTasksReq req) {
        access.requireBoardEditor(requireBoard(boardId));
        List<WhiteboardItem> added = newItems(boardId, req);
        // Adds to one board queue here, so two cannot both fit under the limit or take the same position.
        lockBoard(boardId);
        if (items.countByBoardId(boardId) + added.size() > MAX_TASKS) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "A whiteboard holds up to " + MAX_TASKS
                    + " tasks. Remove some to make room.");
        }
        Long last = items.lastPosition(boardId);
        long position = last == null ? 0 : last;
        for (WhiteboardItem item : added) {
            position += POSITION_STEP;
            item.setPosition(position);
        }
        List<Long> ids = items.saveAllAndFlush(added).stream().map(WhiteboardItem::getId).toList();
        publishChanged(boardId);
        return new AddedTasks(items.rowsOf(ids).stream().map(Item::of).toList());
    }

    /** The request's tasks as unsaved items, all checked before any is saved. */
    private List<WhiteboardItem> newItems(Long boardId, AddTasksReq req) {
        if (req == null || req.tasks() == null || req.tasks().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Add at least one task");
        }
        if (req.tasks().size() > MAX_TASKS_PER_REQUEST) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Add up to " + MAX_TASKS_PER_REQUEST + " tasks at a time");
        }
        Long author = access.currentUser().getUserId();
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        List<WhiteboardItem> result = new ArrayList<>();
        for (NewTask task : req.tasks()) {
            WhiteboardItem item = new WhiteboardItem();
            item.setBoardId(boardId);
            item.setTaskName(requireName(task == null ? null : task.name()));
            item.setTaskDescription(TextRules.description(task.description()));
            item.setCreatedById(author);
            item.setCreatedAt(now);
            result.add(item);
        }
        return result;
    }

    // ── Edit ─────────────────────────────────────────────────
    @Transactional
    public Item update(Long id, UpdateTaskReq req) {
        if (req == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Say what to change");
        }
        requireEditableBoardOf(id);
        WhiteboardItem item = lockItem(id);
        if (req.version() != null && !Objects.equals(req.version(), item.getVersion())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, STALE_MESSAGE);
        }

        String name = req.name() == null ? item.getTaskName() : requireName(req.name());
        String description = req.description() == null ? item.getTaskDescription()
                : TextRules.description(req.description());
        // Once pushed, the card holds the text; a second copy that could be edited would drift from it.
        if (item.getCardId() != null && !(name.equals(item.getTaskName())
                && Objects.equals(description, item.getTaskDescription()))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, PUSHED_MESSAGE);
        }
        if (req.position() != null && (req.position() > MAX_POSITION || req.position() < -MAX_POSITION)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "That position is out of range");
        }
        item.setTaskName(name);
        item.setTaskDescription(description);
        if (req.position() != null) {
            item.setPosition(req.position());
        }
        Long before = item.getVersion();
        items.saveAndFlush(item);
        // An edit that changes nothing sends no message, so it cannot be repeated to make everyone reload.
        if (!Objects.equals(before, item.getVersion())) {
            publishChanged(item.getBoardId());
        }
        return read(id);
    }

    // ── Delete ───────────────────────────────────────────────
    @Transactional
    public void delete(Long id) {
        requireEditableBoardOf(id);
        WhiteboardItem item = lockItem(id);
        items.delete(item);
        publishChanged(item.getBoardId());
    }

    @Transactional
    public Removed removeFinished(Long boardId) {
        access.requireBoardEditor(requireBoard(boardId));
        lockBoard(boardId);
        int removed = items.deleteFinished(boardId);
        if (removed > 0) {
            publishChanged(boardId);
        }
        return new Removed(removed);
    }

    // ── Push ─────────────────────────────────────────────────
    // The one message this sends is createCard's "cards"; clients reload the whiteboard on it too.
    @Transactional
    public Pushed push(Long id) {
        Long boardId = requireEditableBoardOf(id);
        lockBoard(boardId);
        // Read under the lock: of two pushes, the second sees the first one's card.
        WhiteboardItem item = lockItem(id);
        if (item.getCardId() != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This task is already on the board");
        }
        Long columnId = items.todoColumns(boardId, Limit.of(1)).stream().findFirst().orElseThrow(
                () -> new ResponseStatusException(HttpStatus.CONFLICT, "Add a To do column first"));

        CreateCardReq create = new CreateCardReq();
        create.setTitle(item.getTaskName());
        create.setDescription(item.getTaskDescription());
        create.setColumnId(columnId);
        CardResponse card = cardService.createCard(create);

        item.setCardId(card.getCardId());
        items.saveAndFlush(item);
        return new Pushed(read(id), card);
    }

    // ── Helpers ──────────────────────────────────────────────
    private Board requireBoard(Long boardId) {
        return boardRepo.findById(boardId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Board not found"));
    }

    /**
     * The board of a task the caller may change. A task on a board they cannot read answers exactly like a task
     * that does not exist, so ids cannot be probed; someone who can only read it gets WorkspaceAccess's 403.
     */
    private Long requireEditableBoardOf(Long itemId) {
        Long boardId = items.boardIdOf(itemId).orElseThrow(WhiteboardService::taskNotFound);
        Board board = boardRepo.findById(boardId).orElseThrow(WhiteboardService::taskNotFound);
        if (!policy.canReadBoard(access.currentUser(), board)) {
            throw taskNotFound();
        }
        access.requireBoardEditor(board);
        return boardId;
    }

    private void lockBoard(Long boardId) {
        boardRepo.lockBoard(boardId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Board not found"));
    }

    private WhiteboardItem lockItem(Long id) {
        return items.lock(id).orElseThrow(WhiteboardService::taskNotFound);
    }

    private Item read(Long id) {
        return Item.of(items.rowsOf(List.of(id)).getFirst());
    }

    private static String requireName(String name) {
        return TextRules.title(name, "Give every task a name",
                "Task names can be up to " + TextRules.MAX_TITLE + " characters");
    }

    private static ResponseStatusException taskNotFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Task not found");
    }

    private void publishChanged(Long boardId) {
        events.publishEvent(new BoardChangedEvent(boardId, "whiteboard"));
    }
}
