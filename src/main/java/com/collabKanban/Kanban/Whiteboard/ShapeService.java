package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Card.TextRules;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.CreateShapesReq;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.CreatedShapes;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.NewShape;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.Shape;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.UpdateShapeReq;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Objects;

/**
 * Notes, text and boxes on a board's whiteboard. Board editors create, rewrite, recolour and delete them; moving and
 * resizing is {@link LayoutService}'s, so it never clashes with someone writing.
 */
@Service
public class ShapeService {

    static final int MAX_SHAPES = 300;
    static final int MAX_SHAPES_PER_REQUEST = 100;

    static final String STALE_MESSAGE = "Someone else changed this first. Reload and try again.";

    private final WhiteboardShapeRepo shapes;
    private final WhiteboardGate gate;

    public ShapeService(WhiteboardShapeRepo shapes, WhiteboardGate gate) {
        this.shapes = shapes;
        this.gate = gate;
    }

    /** All of the shapes, or none. */
    @Transactional
    public CreatedShapes create(Long boardId, CreateShapesReq req) {
        gate.requireEditor(boardId);
        List<WhiteboardShape> added = CanvasRules.entries(req == null ? null : req.shapes(), MAX_SHAPES_PER_REQUEST,
                        "Add at least one shape", "Add up to " + MAX_SHAPES_PER_REQUEST + " shapes at a time")
                .stream().map(shape -> newShape(boardId, shape)).toList();
        // Adds to one board queue here, so two cannot both fit under the limit.
        gate.lockBoard(boardId);
        if (shapes.countByBoardId(boardId) + added.size() > MAX_SHAPES) {
            throw CanvasRules.conflict("A whiteboard holds up to " + MAX_SHAPES
                    + " notes, texts and boxes. Remove some to make room.");
        }
        List<Shape> saved = shapes.saveAllAndFlush(added).stream().map(Shape::of).toList();
        gate.publishChanged(boardId);
        return new CreatedShapes(saved);
    }

    /** A field that is absent or null is left as it is; a text of "" clears it. */
    @Transactional
    public Shape update(Long id, UpdateShapeReq req) {
        if (req == null) {
            throw CanvasRules.badRequest("Say what to change");
        }
        requireEditableBoardOf(id);
        WhiteboardShape shape = lockShape(id);
        if (req.version() != null && !Objects.equals(req.version(), shape.getVersion())) {
            throw CanvasRules.conflict(STALE_MESSAGE);
        }
        if (req.text() != null) {
            shape.setText(requireText(req.text()));
        }
        if (req.color() != null) {
            shape.setColor(requireColor(req.color()));
        }
        Long before = shape.getVersion();
        shapes.saveAndFlush(shape);
        // An edit that changes nothing sends no message, so it cannot be repeated to make everyone reload.
        if (!Objects.equals(before, shape.getVersion())) {
            gate.publishChanged(shape.getBoardId());
        }
        return Shape.of(shape);
    }

    /** Its arrows go with it (V7). */
    @Transactional
    public void delete(Long id) {
        // The board first, as for deleting a task: its arrows go with it.
        gate.lockBoard(requireEditableBoardOf(id));
        WhiteboardShape shape = lockShape(id);
        shapes.delete(shape);
        gate.publishChanged(shape.getBoardId());
    }

    private static WhiteboardShape newShape(Long boardId, NewShape request) {
        ShapeKind kind = CanvasRules.choice(ShapeKind.class, request.kind(), "A shape is a NOTE, TEXT or BOX");
        WhiteboardShape shape = new WhiteboardShape();
        shape.setBoardId(boardId);
        shape.setKind(kind);
        shape.setX(CanvasRules.coordinate(request.x()));
        shape.setY(CanvasRules.coordinate(request.y()));
        shape.setWidth(CanvasRules.size(request.width()));
        shape.setHeight(CanvasRules.size(request.height()));
        shape.setText(requireText(request.text()));
        shape.setColor(request.color() != null ? requireColor(request.color())
                : kind == ShapeKind.NOTE ? ShapeColor.YELLOW : ShapeColor.GRAY);
        return shape;
    }

    private static String requireText(String text) {
        return TextRules.text(text, "Notes and boxes can hold up to " + TextRules.MAX_DESCRIPTION + " characters");
    }

    private static ShapeColor requireColor(String color) {
        return CanvasRules.choice(ShapeColor.class, color,
                "Pick yellow, blue, green, pink, purple or gray");
    }

    private Long requireEditableBoardOf(Long id) {
        return gate.requireEditableBoard(shapes.boardIdOf(id), ShapeService::shapeNotFound);
    }

    private WhiteboardShape lockShape(Long id) {
        return shapes.lock(id).orElseThrow(ShapeService::shapeNotFound);
    }

    private static ResponseStatusException shapeNotFound() {
        return CanvasRules.notFound("Shape not found");
    }
}
