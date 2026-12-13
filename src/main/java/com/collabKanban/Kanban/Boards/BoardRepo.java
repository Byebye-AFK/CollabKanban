package com.collabKanban.Kanban.Boards;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface BoardRepo extends JpaRepository<Board, Long> {

    /**
     * Locks the board row for the rest of the transaction. Column create takes
     * this lock before reading the top position, so two creates on the same
     * board (even an empty one) cannot both pick the same position.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT b FROM Board b WHERE b.boardId = :boardId")
    Optional<Board> lockBoard(@Param("boardId") Long boardId);
}
