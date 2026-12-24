package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.Arrow;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.CreateArrowsReq;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.CreatedArrows;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.End;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.EndRef;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.NewArrow;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Arrows between the tasks and shapes of one board. They are added and removed, never changed; the database removes
 * one with either of its ends.
 */
@Service
public class ArrowService {

    static final int MAX_ARROWS = 500;
    static final int MAX_ARROWS_PER_REQUEST = 100;

    /** A checked request for one arrow. */
    private record Link(End from, End to) {
    }

    private final WhiteboardArrowRepo arrows;
    private final WhiteboardRepo items;
    private final WhiteboardShapeRepo shapes;
    private final WhiteboardGate gate;

    public ArrowService(WhiteboardArrowRepo arrows, WhiteboardRepo items, WhiteboardShapeRepo shapes,
                        WhiteboardGate gate) {
        this.arrows = arrows;
        this.items = items;
        this.shapes = shapes;
        this.gate = gate;
    }

    /** All of the arrows, or none. */
    @Transactional
    public CreatedArrows create(Long boardId, CreateArrowsReq req) {
        gate.requireEditor(boardId);
        List<Link> links = CanvasRules.entries(req == null ? null : req.arrows(), MAX_ARROWS_PER_REQUEST,
                        "Add at least one arrow", "Add up to " + MAX_ARROWS_PER_REQUEST + " arrows at a time")
                .stream().map(ArrowService::link).toList();
        // Under the board lock no one else can add the same arrow, or fill the room that is left.
        gate.lockBoard(boardId);
        requireEnds(boardId, links);
        requireNewAndRoom(boardId, links);
        List<Arrow> saved = arrows.saveAllAndFlush(links.stream().map(l -> newArrow(boardId, l)).toList())
                .stream().map(Arrow::of).toList();
        gate.publishChanged(boardId);
        return new CreatedArrows(saved);
    }

    @Transactional
    public void delete(Long id) {
        gate.requireEditableBoard(arrows.boardIdOf(id), ArrowService::arrowNotFound);
        WhiteboardArrow arrow = arrows.lock(id).orElseThrow(ArrowService::arrowNotFound);
        arrows.delete(arrow);
        gate.publishChanged(arrow.getBoardId());
    }

    private static Link link(NewArrow request) {
        Link link = new Link(end(request.from()), end(request.to()));
        if (link.from().equals(link.to())) {
            throw CanvasRules.badRequest("An arrow needs two different ends");
        }
        return link;
    }

    private static End end(EndRef ref) {
        String message = "Each end of an arrow is a task or a shape";
        if (ref == null || ref.id() == null) {
            throw CanvasRules.badRequest(message);
        }
        return new End(CanvasRules.choice(EndType.class, ref.type(), message), ref.id());
    }

    /**
     * 404 unless every end is on this board, the same for one that is elsewhere as for one that never was. The ends
     * are held until the arrows are in: deleting one waits, and one deleted first is not found here.
     */
    private void requireEnds(Long boardId, List<Link> links) {
        Set<Long> itemIds = idsOf(EndType.ITEM, links);
        Set<Long> shapeIds = idsOf(EndType.SHAPE, links);
        boolean missing = (!itemIds.isEmpty() && items.lockEnds(boardId, itemIds).size() < itemIds.size())
                || (!shapeIds.isEmpty() && shapes.lockEnds(boardId, shapeIds).size() < shapeIds.size());
        if (missing) {
            throw CanvasRules.notFound("That task or shape is not on this whiteboard");
        }
    }

    private static Set<Long> idsOf(EndType type, List<Link> links) {
        return links.stream().flatMap(l -> Stream.of(l.from(), l.to())).filter(e -> e.type() == type)
                .map(End::id).collect(Collectors.toSet());
    }

    private void requireNewAndRoom(Long boardId, List<Link> links) {
        Set<Link> there = new HashSet<>();
        for (WhiteboardArrow a : arrows.findByBoardIdOrderById(boardId)) {
            Arrow arrow = Arrow.of(a);
            there.add(new Link(arrow.from(), arrow.to()));
        }
        int before = there.size();
        if (!links.stream().allMatch(there::add)) {
            throw CanvasRules.conflict("That arrow is already there");
        }
        if (before + links.size() > MAX_ARROWS) {
            throw CanvasRules.conflict("A whiteboard holds up to " + MAX_ARROWS + " arrows. Remove some to make room.");
        }
    }

    private static WhiteboardArrow newArrow(Long boardId, Link link) {
        WhiteboardArrow arrow = new WhiteboardArrow();
        arrow.setBoardId(boardId);
        arrow.setFromItemId(idIf(link.from(), EndType.ITEM));
        arrow.setFromShapeId(idIf(link.from(), EndType.SHAPE));
        arrow.setToItemId(idIf(link.to(), EndType.ITEM));
        arrow.setToShapeId(idIf(link.to(), EndType.SHAPE));
        return arrow;
    }

    private static Long idIf(End end, EndType type) {
        return end.type() == type ? end.id() : null;
    }

    private static ResponseStatusException arrowNotFound() {
        return CanvasRules.notFound("Arrow not found");
    }
}
