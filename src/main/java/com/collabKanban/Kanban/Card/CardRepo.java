package com.collabKanban.Kanban.Card;

import com.collabKanban.Kanban.Boards.Colum;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface CardRepo extends JpaRepository<Card,Long> {

    /**
     * Locks the column row for the rest of the transaction. createCard takes
     * this lock before reading the top position, so two creates in the same
     * column (even an empty one) cannot both pick the same position.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT c FROM Colum c WHERE c.columnId = :columnId")
    Optional<Colum> lockColumn(@Param("columnId") Long columnId);

    /** The card with the highest position in the column, or null if it is empty. */
    @Query("SELECT c FROM Card c WHERE c.colum = :columnId ORDER BY c.position DESC LIMIT 1")
    Card findTop(@Param("columnId") Colum columnId);

    Card findByCardId(Long cardId);

    /**
     * Account deletion keeps the card history: the card stays, but no longer points at the deleted user as
     * assignee or assigner. (The V2 foreign keys also say ON DELETE SET NULL; this keeps the session consistent.)
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE Card c SET c.assignedTo = null WHERE c.assignedTo = :user")
    void clearAssignee(@Param("user") com.collabKanban.Kanban.UserSpace.Users user);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE Card c SET c.assignedBy = null WHERE c.assignedBy = :user")
    void clearAssigner(@Param("user") com.collabKanban.Kanban.UserSpace.Users user);
}
