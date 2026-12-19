package com.collabKanban.Kanban.Boards;

import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.WorkSpace.Workspace;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.util.ArrayList;
import java.util.List;
@Entity
@Getter
@Setter

public class Board {

    @GeneratedValue(strategy= GenerationType.IDENTITY)
    @Id
    private Long boardId;

    @ManyToOne
    @JoinColumn(name="workspaceId",nullable = false)
    private Workspace workspace;

    @Column(nullable = false)
    private String name;
    
    private Long position;

    @OneToMany(mappedBy = "board",
                cascade=CascadeType.ALL,
                orphanRemoval=true)
    List<Colum> columns=new ArrayList<>();

    @ManyToOne
    @JoinColumn(name="teamId")   // nullable: a board does not have to belong to a team
    private Team team;

    // Boxed so the column can be added to an existing table; null reads as off.
    private Boolean kanbanMode;

    public boolean isKanbanModeOn() {
        return Boolean.TRUE.equals(kanbanMode);
    }


}
