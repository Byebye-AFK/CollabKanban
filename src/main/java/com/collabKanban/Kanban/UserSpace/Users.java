package com.collabKanban.Kanban.UserSpace;

import com.collabKanban.Kanban.Team.TeamMembers;
import com.collabKanban.Kanban.WorkSpace.WorkspaceMembers;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;


import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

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

    /** Public name of the current profile picture; null when there is none. Every upload gets a new one. */
    @Column(name = "avatar_token", unique = true)
    private UUID avatarToken;

    /** The picture's URL path on this API, or null. Not a getter, so it is never treated as a property. */
    public String avatarPath() {
        return avatarToken == null ? null : "/avatars/" + avatarToken;
    }


    @OneToMany( mappedBy = "user",cascade = CascadeType.ALL)
    private List<WorkspaceMembers> memberships=new ArrayList<>();

    @OneToMany(mappedBy = "members",cascade = CascadeType.ALL)
    private List<TeamMembers> teams=new ArrayList<>();



}
