package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.*;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/**
 * The endpoints that came with the canvas: placing cards, moving and removing things, shapes and
 * arrows. Like
 * {@link WhiteboardController}, thin: the services throw ResponseStatusException for every failure.
 */
@RestController
public class CanvasController {

    private final CardPlacementService placement;

    private final ShapeService shapes;

    private final LayoutService layout;

    private final ArrowService arrows;

    private final RemovalService removal;

    public CanvasController(CardPlacementService placement, LayoutService layout, ShapeService shapes,
                            ArrowService arrows, RemovalService removal) {
        this.placement = placement;
        this.shapes = shapes;
        this.layout = layout;
        this.arrows = arrows;
        this.removal = removal;
    }

    @PostMapping("/board/{boardId}/whiteboard/cards")
    public ResponseEntity<AddedTasks> placeCards(@PathVariable Long boardId, @RequestBody PlaceCardsReq req) {
        return ResponseEntity.ok(placement.place(boardId, req));
    }

    @PatchMapping("/board/{boardId}/whiteboard/layout")
    public ResponseEntity<Void> move(@PathVariable Long boardId, @RequestBody LayoutReq req) {
        layout.move(boardId, req);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/board/{boardId}/whiteboard/remove")
    public ResponseEntity<Void> remove(@PathVariable Long boardId, @RequestBody RemoveReq req) {
        removal.remove(boardId, req);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/board/{boardId}/whiteboard/shapes")
    public ResponseEntity<CreatedShapes> createShapes(@PathVariable Long boardId, @RequestBody CreateShapesReq req) {
        return ResponseEntity.ok(shapes.create(boardId, req));
    }

    @PatchMapping("/whiteboard/shapes/{id}")
    public ResponseEntity<Shape> updateShape(@PathVariable Long id, @RequestBody UpdateShapeReq req) {
        return ResponseEntity.ok(shapes.update(id, req));
    }

    @DeleteMapping("/whiteboard/shapes/{id}")
    public ResponseEntity<Void> deleteShape(@PathVariable Long id) {
        shapes.delete(id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/board/{boardId}/whiteboard/arrows")
    public ResponseEntity<CreatedArrows> createArrows(@PathVariable Long boardId, @RequestBody CreateArrowsReq req) {
        return ResponseEntity.ok(arrows.create(boardId, req));
    }

    @DeleteMapping("/whiteboard/arrows/{id}")
    public ResponseEntity<Void> deleteArrow(@PathVariable Long id) {
        arrows.delete(id);
        return ResponseEntity.noContent().build();
    }
}
