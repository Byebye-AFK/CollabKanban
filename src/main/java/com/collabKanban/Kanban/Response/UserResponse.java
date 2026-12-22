package com.collabKanban.Kanban.Response;

import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
public class UserResponse {

    private Long userId;
    private String userName;
    private String userEmail;
    private String avatarPath;

}
