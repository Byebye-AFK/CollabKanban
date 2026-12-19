package com.collabKanban.Kanban.Boards;

/**
 * What a column stands for in the Kanban flow. The person who makes a
 * column says which it is; the name alone is free text and decides nothing.
 * A board can have any number of columns of each type.
 */
public enum ColumnType {
    TODO,
    IN_PROGRESS,
    DONE
}
