package com.collabKanban.Kanban.Invite;

/** Stored statuses only: an approved request is deleted, an expired one is filtered out when read. */
public enum JoinRequestStatus {
    PENDING,
    REJECTED
}
