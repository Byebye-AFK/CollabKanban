package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.ItemPlace;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.LayoutReq;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.ShapePlace;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

/**
 * Moving tasks and shapes, and resizing shapes, many at a time. The last write wins: no versions are checked or
 * bumped, and a thing that has gone, or is on another board, is skipped.
 */
@Service
public class LayoutService {

    static final int MAX_THINGS_PER_REQUEST = 500;

    private final WhiteboardLayoutRepo layout;
    private final WhiteboardGate gate;

    public LayoutService(WhiteboardLayoutRepo layout, WhiteboardGate gate) {
        this.layout = layout;
        this.gate = gate;
    }

    @Transactional
    public void move(Long boardId, LayoutReq req) {
        gate.requireEditor(boardId);
        List<ItemPlace> items = req == null || req.items() == null ? List.of() : req.items();
        List<ShapePlace> shapes = req == null || req.shapes() == null ? List.of() : req.shapes();
        requireSize(items.size() + shapes.size());
        Map<Long, ItemPlace> itemById = byId(items, ItemPlace::id);
        Map<Long, ShapePlace> shapeById = byId(shapes, ShapePlace::id);
        // Every entry is checked, also one that a later entry for the same id replaces.
        items.forEach(LayoutService::check);
        shapes.forEach(LayoutService::check);

        // Several rows are written here: queue with everything else that does that (see WhiteboardGate).
        gate.lockBoard(boardId);
        int changed = moveItems(boardId, List.copyOf(itemById.values()))
                + moveShapes(boardId, List.copyOf(shapeById.values()));
        if (changed > 0) {
            gate.publishChanged(boardId);
        }
    }

    private int moveItems(Long boardId, List<ItemPlace> places) {
        return places.isEmpty() ? 0 : layout.moveItems(boardId,
                array(places, ItemPlace::id, Long[]::new), array(places, ItemPlace::x, Integer[]::new),
                array(places, ItemPlace::y, Integer[]::new));
    }

    private int moveShapes(Long boardId, List<ShapePlace> places) {
        return places.isEmpty() ? 0 : layout.moveShapes(boardId,
                array(places, ShapePlace::id, Long[]::new), array(places, ShapePlace::x, Integer[]::new),
                array(places, ShapePlace::y, Integer[]::new), array(places, ShapePlace::width, Integer[]::new),
                array(places, ShapePlace::height, Integer[]::new));
    }

    private static <T, V> V[] array(List<T> from, Function<T, V> field, java.util.function.IntFunction<V[]> type) {
        return from.stream().map(field).toArray(type);
    }

    private static void requireSize(int things) {
        if (things == 0) {
            throw CanvasRules.badRequest("Say what to move");
        }
        if (things > MAX_THINGS_PER_REQUEST) {
            throw CanvasRules.badRequest("Move up to " + MAX_THINGS_PER_REQUEST + " things at a time");
        }
    }

    /** By id, the last entry for an id winning. 400 for an entry that is null or has none. */
    private static <T> Map<Long, T> byId(List<T> places, Function<T, Long> id) {
        Map<Long, T> result = new LinkedHashMap<>();
        for (T place : places) {
            if (place == null || id.apply(place) == null) {
                throw CanvasRules.badRequest("Say what to move");
            }
            result.put(id.apply(place), place);
        }
        return result;
    }

    private static void check(ItemPlace place) {
        CanvasRules.coordinate(place.x());
        CanvasRules.coordinate(place.y());
    }

    private static void check(ShapePlace place) {
        CanvasRules.coordinate(place.x());
        CanvasRules.coordinate(place.y());
        CanvasRules.size(place.width());
        CanvasRules.size(place.height());
    }
}
