package com.collabKanban.Kanban.Response;

import lombok.Getter;
import lombok.Setter;

import java.util.List;

@Getter
@Setter
public class WorkSpaceResponse {

    private Long workSpaceId;
    private String name;
    // Boxed so the JSON names stay "isManager" / "isOwner" (a primitive boolean getter would drop the "is").
    private Boolean isManager;
    private Boolean isOwner;
    private WorkspaceCapabilities capabilities;
    // The caller, so the client can recognise their own row in member lists by id.
    private UserResponse me;

    // Everyone in the workspace: managers and all team members, each once.
    private List<UserResponse> members;
    private List<UserResponse> managers;
    private List<TeamResponse> teams;
    private List<BoardResponse> boards;
}
