package com.collabKanban.Kanban.Whiteboard;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;

/**
 * A task on a board's whiteboard. It holds plain ids, not associations, on purpose: no entity cascades to or from a
 * task, so the database alone decides what happens when its board, card or author goes (see V6).
 */
@Entity
@Table(name = "whiteboard_item")
@Getter
@Setter
public class WhiteboardItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, updatable = false)
    private Long boardId;

    @Column(nullable = false)
    private String taskName;

    @Column(columnDefinition = "text")
    private String taskDescription;

    /** Null while the task is waiting. */
    private Long cardId;

    @Column(nullable = false)
    private Long position;

    @Column(name = "created_by", updatable = false)
    private Long createdById;

    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    // Set on insert, then only by WhiteboardLayoutRepo, so that saving an edit can never put a task back.
    @Column(nullable = false, updatable = false)
    private int x;

    @Column(nullable = false, updatable = false)
    private int y;

    @Version
    private Long version;
}
