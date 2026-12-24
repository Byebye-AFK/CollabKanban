package com.collabKanban.Kanban.Whiteboard;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.Setter;

/**
 * An arrow between two things on a whiteboard. Each end is a task or a shape: exactly one of its two ids is set.
 * It is never changed, and the database removes it with either end (see V7).
 */
@Entity
@Table(name = "whiteboard_arrow")
@Getter
@Setter
public class WhiteboardArrow {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, updatable = false)
    private Long boardId;

    @Column(updatable = false)
    private Long fromItemId;

    @Column(updatable = false)
    private Long fromShapeId;

    @Column(updatable = false)
    private Long toItemId;

    @Column(updatable = false)
    private Long toShapeId;
}
