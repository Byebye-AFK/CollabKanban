package com.collabKanban.Kanban.Whiteboard;

/** The rectangle something takes up on the canvas. */
record Box(int x, int y, int width, int height) {

    boolean overlaps(Box other) {
        return x < other.x + other.width && other.x < x + width
                && y < other.y + other.height && other.y < y + height;
    }
}
