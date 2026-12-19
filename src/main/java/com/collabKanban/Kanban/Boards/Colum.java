package com.collabKanban.Kanban.Boards;

import com.collabKanban.Kanban.Card.Card;
import jakarta.persistence.*;
import lombok.Getter;

import lombok.Setter;

import java.util.ArrayList;
import java.util.List;

@Entity
@Getter
@Setter

public class Colum {


    @Id
    @GeneratedValue(strategy=GenerationType.IDENTITY)
    private Long columnId;

    @Column(nullable = false)
    private String name;

    private Long position;

    // Nullable in the table so columns made before types existed still load;
    // every new column must be given one.
    @Enumerated(EnumType.STRING)
    private ColumnType type;

    @ManyToOne
    @JoinColumn(name="boardId",nullable = false)
    private Board board;

    @OneToMany(mappedBy = "colum",
                cascade = CascadeType.ALL,
                orphanRemoval = true)
    List<Card> cards=new ArrayList<>();




}
