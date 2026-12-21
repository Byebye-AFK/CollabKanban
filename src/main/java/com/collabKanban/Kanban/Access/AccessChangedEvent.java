package com.collabKanban.Kanban.Access;

/**
 * Published when someone may have lost (or gained) access: a member removed or re-roled, a manager removed, a
 * team or board deleted, an account deleted. The WebSocket frame guard drops its cached read decisions for
 * {@code userId} (or for everyone when {@code userId} is null), so a removed person stops receiving board
 * frames at once instead of when the cache expires.
 */
public record AccessChangedEvent(Long userId) {

    public static AccessChangedEvent everyone() {
        return new AccessChangedEvent(null);
    }
}
