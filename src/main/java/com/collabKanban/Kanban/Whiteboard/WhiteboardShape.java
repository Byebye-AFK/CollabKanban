package com.collabKanban.Kanban.Whiteboard;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import lombok.Getter;
import lombok.Setter;

/** A note, text or box on a board's whiteboard. Plain ids, as in {@link WhiteboardItem}. */
@Entity
@Table(name = "whiteboard_shape")
@Getter
@Setter
public class WhiteboardShape {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, updatable = false)
    private Long boardId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, updatable = false, length = 8)
    private ShapeKind kind;

    // Where it is and how big: set on insert, then only by WhiteboardLayoutRepo, so that saving new text can never
    // put a shape back where it was.
    @Column(nullable = false, updatable = false)
    private int x;

    @Column(nullable = false, updatable = false)
    private int y;

    @Column(nullable = false, updatable = false)
    private int width;

    @Column(nullable = false, updatable = false)
    private int height;

    @Column(nullable = false, columnDefinition = "text")
    private String text;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 8)
    private ShapeColor color;

    @Version
    private Long version;
}
