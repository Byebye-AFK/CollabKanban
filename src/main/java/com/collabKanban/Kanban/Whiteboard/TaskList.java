package com.collabKanban.Kanban.Whiteboard;

import org.springframework.stereotype.Component;

import java.util.List;

/**
 * What adding tasks to a board needs, however they arrive: room under the limit and a place at the end of the list.
 * Both are only right while the board row is locked (see {@link WhiteboardGate}), so that two additions cannot both
 * fit or take the same position.
 */
@Component
class TaskList {

    static final int MAX_TASKS = 200;
    static final long POSITION_STEP = 1000L;

    private final WhiteboardRepo items;

    TaskList(WhiteboardRepo items) {
        this.items = items;
    }

    /** 409 unless {@code more} tasks still fit. */
    void requireRoom(Long boardId, int more) {
        if (items.countByBoardId(boardId) + more > MAX_TASKS) {
            throw CanvasRules.conflict("A whiteboard holds up to " + MAX_TASKS + " tasks. Remove some to make room.");
        }
    }

    /** Gives the unsaved tasks the positions after the last one. */
    void append(Long boardId, List<WhiteboardItem> added) {
        Long last = items.lastPosition(boardId);
        long position = last == null ? 0 : last;
        for (WhiteboardItem item : added) {
            position += POSITION_STEP;
            item.setPosition(position);
        }
    }
}
