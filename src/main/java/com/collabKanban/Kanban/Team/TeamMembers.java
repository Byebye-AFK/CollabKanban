package com.collabKanban.Kanban.Team;

import com.collabKanban.Kanban.UserSpace.Users;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@Getter
@Setter
@Entity
@Table(uniqueConstraints = {@UniqueConstraint(columnNames = {"userId","teamId"})})
public class TeamMembers {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long teamMemberId;

    @ManyToOne
    @JoinColumn(name="userId", nullable = false)
    private Users members;

    @ManyToOne
    @JoinColumn(name="teamId", nullable = false)
    private Team teams;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private TeamRole role;

    // Who put this person on the team; null once that person deletes their account.
    @ManyToOne
    @JoinColumn(name = "added_by_id")
    private Users addedBy;

    @Column(nullable = false)
    private Instant addedAt = Instant.now();

}
