package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.RemoveReq;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Objects;

/**
 * Takes many tasks, shapes and arrows off a board's whiteboard at once. Arrows of a removed task or shape go with it
 * (V7) and cards stay. An id that is gone, or is on another board, is skipped.
 */
@Service
public class RemovalService {

    static final int MAX_IDS_PER_REQUEST = 1000;

    private final WhiteboardRepo items;
    private final WhiteboardShapeRepo shapes;
    private final WhiteboardArrowRepo arrows;
    private final WhiteboardGate gate;

    public RemovalService(WhiteboardRepo items, WhiteboardShapeRepo shapes, WhiteboardArrowRepo arrows,
                          WhiteboardGate gate) {
        this.items = items;
        this.shapes = shapes;
        this.arrows = arrows;
        this.gate = gate;
    }

    @Transactional
    public void remove(Long boardId, RemoveReq req) {
        gate.requireEditor(boardId);
        List<Long> itemIds = ids(req == null ? null : req.items());
        List<Long> shapeIds = ids(req == null ? null : req.shapes());
        List<Long> arrowIds = ids(req == null ? null : req.arrows());
        requireSize(itemIds.size() + shapeIds.size() + arrowIds.size());

        gate.lockBoard(boardId);
        // Tasks, then shapes, each in id order, before any arrow goes (see WhiteboardGate).
        List<Long> foundItems = itemIds.isEmpty() ? List.of() : items.lockForRemoval(boardId, itemIds);
        List<Long> foundShapes = shapeIds.isEmpty() ? List.of() : shapes.lockForRemoval(boardId, shapeIds);
        int removed = arrowIds.isEmpty() ? 0 : arrows.deleteOnBoard(boardId, arrowIds);
        removed += foundItems.isEmpty() ? 0 : items.deleteOnBoard(boardId, foundItems);
        removed += foundShapes.isEmpty() ? 0 : shapes.deleteOnBoard(boardId, foundShapes);
        if (removed > 0) {
            gate.publishChanged(boardId);
        }
    }

    /** A list that is left out is empty. */
    private static List<Long> ids(List<Long> list) {
        if (list == null) {
            return List.of();
        }
        if (list.stream().anyMatch(Objects::isNull)) {
            throw CanvasRules.badRequest("Say what to remove");
        }
        return list;
    }

    private static void requireSize(int things) {
        if (things == 0) {
            throw CanvasRules.badRequest("Say what to remove");
        }
        if (things > MAX_IDS_PER_REQUEST) {
            throw CanvasRules.badRequest("Remove up to " + MAX_IDS_PER_REQUEST + " things at a time");
        }
    }
}
