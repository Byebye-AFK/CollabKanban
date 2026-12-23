package com.collabKanban.Kanban.Whiteboard;

import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface WhiteboardRepo extends JpaRepository<WhiteboardItem, Long> {

    /** One query for a whole whiteboard, authors, cards and columns included. */
    String ROWS = "SELECT new com.collabKanban.Kanban.Whiteboard.WhiteboardRow(i.id, i.boardId, i.taskName, "
            + "i.taskDescription, i.position, i.version, i.createdAt, u.userId, u.name, u.avatarToken, "
            + "c.cardId, c.title, col.columnId, col.name, col.type) "
            + "FROM WhiteboardItem i "
            + "LEFT JOIN Users u ON u.userId = i.createdById "
            + "LEFT JOIN Card c ON c.cardId = i.cardId "
            + "LEFT JOIN c.colum col ";

    @Query(ROWS + "WHERE i.boardId = :boardId ORDER BY i.position, i.id")
    List<WhiteboardRow> rows(@Param("boardId") Long boardId);

    @Query(ROWS + "WHERE i.id IN :ids ORDER BY i.position, i.id")
    List<WhiteboardRow> rowsOf(@Param("ids") Collection<Long> ids);

    /** Only the id, so the row is not in the session before {@link #lock} reads it. */
    @Query("SELECT i.boardId FROM WhiteboardItem i WHERE i.id = :id")
    Optional<Long> boardIdOf(@Param("id") Long id);

    /**
     * Locks the task and reads it as last committed. It must be the first read of the row in the transaction: a
     * later lock query would not refresh an entity the session already holds. While it is held, deleting the task's
     * card waits, so no change here can write a card id that has just been cleared.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT i FROM WhiteboardItem i WHERE i.id = :id")
    Optional<WhiteboardItem> lock(@Param("id") Long id);

    long countByBoardId(Long boardId);

    /** The highest position on the whiteboard, or null when it is empty. */
    @Query("SELECT max(i.position) FROM WhiteboardItem i WHERE i.boardId = :boardId")
    Long lastPosition(@Param("boardId") Long boardId);

    /** The board's To do columns in board order, at most {@code limit}. */
    @Query("SELECT c.columnId FROM Colum c WHERE c.board.boardId = :boardId "
            + "AND c.type = com.collabKanban.Kanban.Boards.ColumnType.TODO "
            + "ORDER BY c.position ASC NULLS LAST, c.columnId")
    List<Long> todoColumns(@Param("boardId") Long boardId, Limit limit);

    /** Removes the tasks whose card is in a Done column; the cards stay. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("DELETE FROM WhiteboardItem i WHERE i.boardId = :boardId AND i.cardId IN "
            + "(SELECT c.cardId FROM Card c JOIN c.colum col "
            + "WHERE col.type = com.collabKanban.Kanban.Boards.ColumnType.DONE)")
    int deleteFinished(@Param("boardId") Long boardId);
}
