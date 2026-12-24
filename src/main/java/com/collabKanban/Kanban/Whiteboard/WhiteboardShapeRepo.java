package com.collabKanban.Kanban.Whiteboard;

import org.springframework.data.jpa.repository.Modifying;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface WhiteboardShapeRepo extends JpaRepository<WhiteboardShape, Long> {

    List<WhiteboardShape> findByBoardIdOrderById(Long boardId);

    long countByBoardId(Long boardId);

    @Query("SELECT new com.collabKanban.Kanban.Whiteboard.Box(s.x, s.y, s.width, s.height) "
            + "FROM WhiteboardShape s WHERE s.boardId = :boardId")
    List<Box> boxes(@Param("boardId") Long boardId);

    /** Only the id, so the row is not in the session before {@link #lock} reads it. */
    @Query("SELECT s.boardId FROM WhiteboardShape s WHERE s.id = :id")
    Optional<Long> boardIdOf(@Param("id") Long id);

    /** Locks the shape and reads it as last committed; it must be the first read of the row in the transaction. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT s FROM WhiteboardShape s WHERE s.id = :id")
    Optional<WhiteboardShape> lock(@Param("id") Long id);

    /**
     * Those of the ids that are on this board, each held against deletion until the transaction ends. Locked in id
     * order; a row deleted first is left out. FOR SHARE also conflicts with
     * the lock an edit or delete takes first here (Hibernate's FOR NO KEY UPDATE); FOR KEY SHARE would not.
     */
    @Query(value = "SELECT id FROM {h-schema}whiteboard_shape WHERE board_id = :boardId AND id IN (:ids) "
            + "ORDER BY id FOR SHARE", nativeQuery = true)
    List<Long> lockEnds(@Param("boardId") Long boardId, @Param("ids") Collection<Long> ids);

    /** Those of the ids that are on this board, locked for deleting, in id order. */
    @Query(value = "SELECT id FROM {h-schema}whiteboard_shape WHERE board_id = :boardId AND id IN (:ids) "
            + "ORDER BY id FOR UPDATE", nativeQuery = true)
    List<Long> lockForRemoval(@Param("boardId") Long boardId, @Param("ids") Collection<Long> ids);

    /** One statement for all of them; returns how many were there. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("DELETE FROM WhiteboardShape t WHERE t.boardId = :boardId AND t.id IN :ids")
    int deleteOnBoard(@Param("boardId") Long boardId, @Param("ids") Collection<Long> ids);
}
