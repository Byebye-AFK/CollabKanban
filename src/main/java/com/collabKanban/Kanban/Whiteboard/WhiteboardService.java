package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Card.CardService;
import com.collabKanban.Kanban.Card.TextRules;
import com.collabKanban.Kanban.DTO.CreateCardReq;
import com.collabKanban.Kanban.Response.CardResponse;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.*;
import org.springframework.data.domain.Limit;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * A board's whiteboard tasks: people note them down, and push them onto the board as cards. Board readers see the
 * whiteboard, board editors change it. The lock order, and which changes lock
 * the board, are described on {@link WhiteboardGate}.
 */
@Service
public class WhiteboardService {

    static final int MAX_TASKS_PER_REQUEST = 100;
    /** The largest position a browser holds exactly; it also keeps "goes last" clear of overflow. */
    static final long MAX_POSITION = (1L << 53) - 1;

    static final String STALE_MESSAGE = "Someone else changed this task first. Reload and try again.";
    static final String PUSHED_MESSAGE = "Edit this task on its card";

    private final WhiteboardRepo items;
    private final WhiteboardShapeRepo shapes;
    private final WhiteboardArrowRepo arrows;
    private final CardService cardService;
    private final TaskList taskList;
    private final WhiteboardGate gate;

    public WhiteboardService(WhiteboardRepo items, WhiteboardShapeRepo shapes, WhiteboardArrowRepo arrows,
                             CardService cardService, TaskList taskList, WhiteboardGate gate) {
        this.items = items;
        this.shapes = shapes;
        this.arrows = arrows;
        this.cardService = cardService;
        this.taskList = taskList;
        this.gate = gate;
    }

    // ── Read ─────────────────────────────────────────────────
    // One snapshot for the three lists, so an arrow is never listed without its ends.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Whiteboard list(Long boardId) {
        gate.requireReader(boardId);
        return new Whiteboard(items.rows(boardId).stream().map(Item::of).toList(), TaskList.MAX_TASKS,
                shapes.findByBoardIdOrderById(boardId).stream().map(Shape::of).toList(),
                arrows.findByBoardIdOrderById(boardId).stream().map(Arrow::of).toList(),
                ShapeService.MAX_SHAPES, ArrowService.MAX_ARROWS);
    }

    // ── Add ──────────────────────────────────────────────────
    @Transactional
    public AddedTasks add(Long boardId, AddTasksReq req) {
        gate.requireEditor(boardId);
        List<WhiteboardItem> added = newItems(boardId, req);
        // Adds to one board queue here, so two cannot both fit under the limit or take the same position or slot.
        gate.lockBoard(boardId);
        taskList.requireRoom(boardId, added.size());
        placeInFreeSlots(boardId, req.tasks(), added);
        taskList.append(boardId, added);
        List<Long> ids = items.saveAllAndFlush(added).stream().map(WhiteboardItem::getId).toList();
        gate.publishChanged(boardId);
        return new AddedTasks(items.rowsOf(ids).stream().map(Item::of).toList());
    }

    /** A task sent without a place gets the next slot that nothing on the board, or in the request, covers. */
    private void placeInFreeSlots(Long boardId, List<NewTask> tasks, List<WhiteboardItem> added) {
        if (tasks.stream().allMatch(t -> t.x() != null)) {
            return;
        }
        List<Box> taken = new ArrayList<>(items.tiles(boardId));
        taken.addAll(shapes.boxes(boardId));
        tasks.stream().filter(t -> t.x() != null).forEach(t -> taken.add(FreeSlots.tile(t.x(), t.y())));
        FreeSlots slots = new FreeSlots(taken);
        for (int i = 0; i < tasks.size(); i++) {
            if (tasks.get(i).x() == null) {
                Box slot = slots.next();
                added.get(i).setX(slot.x());
                added.get(i).setY(slot.y());
            }
        }
    }

    /** The request's tasks as unsaved items, all checked before any is saved. */
    private List<WhiteboardItem> newItems(Long boardId, AddTasksReq req) {
        List<NewTask> tasks = CanvasRules.entries(req == null ? null : req.tasks(), MAX_TASKS_PER_REQUEST,
                "Add at least one task", "Add up to " + MAX_TASKS_PER_REQUEST + " tasks at a time");
        Long author = gate.currentUserId();
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        List<WhiteboardItem> result = new ArrayList<>();
        for (NewTask task : tasks) {
            WhiteboardItem item = new WhiteboardItem();
            item.setBoardId(boardId);
            item.setTaskName(requireName(task.name()));
            item.setTaskDescription(TextRules.description(task.description()));
            if (task.x() != null || task.y() != null) {
                item.setX(CanvasRules.coordinate(task.x()));
                item.setY(CanvasRules.coordinate(task.y()));
            }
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
            gate.publishChanged(item.getBoardId());
        }
        return read(id);
    }

    // ── Delete ───────────────────────────────────────────────
    @Transactional
    public void delete(Long id) {
        // The board first: the arrows go with the task, and two such cascades could each wait for the other.
        gate.lockBoard(requireEditableBoardOf(id));
        WhiteboardItem item = lockItem(id);
        items.delete(item);
        gate.publishChanged(item.getBoardId());
    }

    @Transactional
    public Removed removeFinished(Long boardId) {
        gate.requireEditor(boardId);
        gate.lockBoard(boardId);
        int removed = items.deleteFinished(boardId);
        if (removed > 0) {
            gate.publishChanged(boardId);
        }
        return new Removed(removed);
    }

    // ── Push ─────────────────────────────────────────────────
    // The one message this sends is createCard's "cards"; clients reload the whiteboard on it too.
    @Transactional
    public Pushed push(Long id) {
        Long boardId = requireEditableBoardOf(id);
        gate.lockBoard(boardId);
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
    private Long requireEditableBoardOf(Long itemId) {
        return gate.requireEditableBoard(items.boardIdOf(itemId), WhiteboardService::taskNotFound);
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
}
