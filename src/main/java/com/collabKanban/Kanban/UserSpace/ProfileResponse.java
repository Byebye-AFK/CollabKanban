package com.collabKanban.Kanban.UserSpace;

/** The signed-in person's own profile (the JSON names are the contract). */
public record ProfileResponse(Long userId, String name, String email, String avatarPath) {

    static ProfileResponse of(Users user) {
        return new ProfileResponse(user.getUserId(), user.getName(), user.getEmail(), user.avatarPath());
    }
}
