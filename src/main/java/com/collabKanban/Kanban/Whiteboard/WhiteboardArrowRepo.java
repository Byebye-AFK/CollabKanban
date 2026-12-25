package com.collabKanban.Kanban.Whiteboard;

import java.util.Collection;
import org.springframework.data.jpa.repository.Modifying;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface WhiteboardArrowRepo extends JpaRepository<WhiteboardArrow, Long> {

    List<WhiteboardArrow> findByBoardIdOrderById(Long boardId);

    /** Only the id, so the row is not in the session before {@link #lock} reads it. */
    @Query("SELECT a.boardId FROM WhiteboardArrow a WHERE a.id = :id")
    Optional<Long> boardIdOf(@Param("id") Long id);

    /** Empty when the arrow is gone, on its own or with one of its ends. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT a FROM WhiteboardArrow a WHERE a.id = :id")
    Optional<WhiteboardArrow> lock(@Param("id") Long id);

    /** One statement for all of them; returns how many were there. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("DELETE FROM WhiteboardArrow t WHERE t.boardId = :boardId AND t.id IN :ids")
    int deleteOnBoard(@Param("boardId") Long boardId, @Param("ids") Collection<Long> ids);
}
