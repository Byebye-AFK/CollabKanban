package com.collabKanban.Kanban.Whiteboard;

import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

/**
 * The only writer of where things are after they are added. Plain SQL, one statement for any number of things, so
 * that a move leaves {@code version} and the text alone. The arrays run side by side and hold each id once. Only
 * rows of the given board that would really change are touched; each method returns how many did.
 */
public interface WhiteboardLayoutRepo extends Repository<WhiteboardItem, Long> {

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "UPDATE {h-schema}whiteboard_item AS i SET x = v.x, y = v.y "
            + "FROM unnest(CAST(:ids AS bigint[]), CAST(:xs AS integer[]), CAST(:ys AS integer[])) AS v(id, x, y) "
            + "WHERE i.id = v.id AND i.board_id = :boardId AND (i.x, i.y) IS DISTINCT FROM (v.x, v.y)",
            nativeQuery = true)
    int moveItems(@Param("boardId") Long boardId, @Param("ids") Long[] ids, @Param("xs") Integer[] xs,
                  @Param("ys") Integer[] ys);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "UPDATE {h-schema}whiteboard_shape AS s "
            + "SET x = v.x, y = v.y, width = v.width, height = v.height "
            + "FROM unnest(CAST(:ids AS bigint[]), CAST(:xs AS integer[]), CAST(:ys AS integer[]), "
            + "CAST(:widths AS integer[]), CAST(:heights AS integer[])) AS v(id, x, y, width, height) "
            + "WHERE s.id = v.id AND s.board_id = :boardId "
            + "AND (s.x, s.y, s.width, s.height) IS DISTINCT FROM (v.x, v.y, v.width, v.height)",
            nativeQuery = true)
    int moveShapes(@Param("boardId") Long boardId, @Param("ids") Long[] ids, @Param("xs") Integer[] xs,
                   @Param("ys") Integer[] ys, @Param("widths") Integer[] widths, @Param("heights") Integer[] heights);
}
