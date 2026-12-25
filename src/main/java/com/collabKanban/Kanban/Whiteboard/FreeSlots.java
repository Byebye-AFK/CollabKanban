package com.collabKanban.Kanban.Whiteboard;

import java.util.ArrayList;
import java.util.List;

/**
 * Picks places for tasks added without one: the first grid slots, five to a row from (0, 0), that nothing covers.
 * A task tile is 240 x 96, as the client draws it, and slots are 24 apart. V7 laid existing tasks out the same way.
 */
final class FreeSlots {

    static final int TILE_WIDTH = 240;
    static final int TILE_HEIGHT = 96;
    private static final int GAP = 24;
    private static final int PER_ROW = 5;

    private final List<Box> taken;
    private int slot;

    FreeSlots(List<Box> taken) {
        this.taken = new ArrayList<>(taken);
    }

    static Box tile(int x, int y) {
        return new Box(x, y, TILE_WIDTH, TILE_HEIGHT);
    }

    /** The next free slot, which counts as taken from now on. */
    Box next() {
        while (true) {
            int x = (slot % PER_ROW) * (TILE_WIDTH + GAP);
            int y = (slot / PER_ROW) * (TILE_HEIGHT + GAP);
            slot++;
            // Shapes drawn over the whole grid could leave nothing free: then the first slot, on top of them.
            if (y > CanvasRules.MAX_COORDINATE) {
                return tile(0, 0);
            }
            Box candidate = tile(x, y);
            if (taken.stream().noneMatch(candidate::overlaps)) {
                taken.add(candidate);
                return candidate;
            }
        }
    }
}
