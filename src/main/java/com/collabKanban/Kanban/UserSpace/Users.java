package com.collabKanban.Kanban.UserSpace;

import com.collabKanban.Kanban.Team.TeamMembers;
import com.collabKanban.Kanban.WorkSpace.WorkspaceMembers;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;


import java.util.ArrayList;
import java.util.List;

@Getter
@Setter
@Entity

public class Users {

    @GeneratedValue( strategy = GenerationType.IDENTITY)
    @Id
    public Long userId;

    @Column( nullable = false)
    private String name;

    @Column( unique = true,nullable = false)
    private String email;

    private String password;

    /** True once a Google sign-in proved that the person owns the email. Password signup proves nothing. */
    @Column( nullable = false)
    private boolean emailVerified;

    /**
     * Tokens carry this number and stop working when it changes. Accounts from before it existed hold 0, which is
     * also what their tokens without the claim count as; new accounts start at 1 so such a token never fits them.
     */
    @Column( nullable = false)
    private int tokenVersion = 1;


    @OneToMany( mappedBy = "user",cascade = CascadeType.ALL)
    private List<WorkspaceMembers> memberships=new ArrayList<>();

    @OneToMany(mappedBy = "members",cascade = CascadeType.ALL)
    private List<TeamMembers> teams=new ArrayList<>();



}
