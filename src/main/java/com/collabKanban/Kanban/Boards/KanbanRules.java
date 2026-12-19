package com.collabKanban.Kanban.Boards;

/**
 * The board's work-in-progress limits, derived from the size of its team.
 *
 * To do: one card per teammate, counted across every TODO column.
 * In progress: half of that, counted across every IN_PROGRESS column.
 * Half is rounded up so a team of one (or any odd team) still has room
 * for work in progress. Done columns have no limit.
 *
 * Limits only matter while the board's Kanban mode is on, and they are
 * soft: the board warns when a type is over its limit, it does not refuse
 * the card.
 */
public final class KanbanRules {

    private KanbanRules() {
    }

    public static int todoLimit(int teamSize) {
        return Math.max(teamSize, 0);
    }

    public static int inProgressLimit(int teamSize) {
        int size = Math.max(teamSize, 0);
        return (size + 1) / 2;
    }
}
