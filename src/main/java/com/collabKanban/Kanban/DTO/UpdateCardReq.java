package com.collabKanban.Kanban.DTO;

import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Getter;
import lombok.Setter;

/** PATCH /card/{cardId}. A field that is not sent is left as it is. */
@Getter
@Setter
public class UpdateCardReq {
    private String title;
    private String description;
    private Long assignedTo;
    // "assignedTo": null unassigns, so it has to be told apart from no assignedTo at all: the setter runs only when
    // the field is in the request.
    @JsonIgnore
    @Setter(lombok.AccessLevel.NONE)
    private boolean assigneeSent;
    // Optional, as on a move: the card version the client last saw. When sent and stale, the edit is rejected with 409.
    private Long version;

    public void setAssignedTo(Long assignedTo) {
        this.assignedTo = assignedTo;
        this.assigneeSent = true;
    }
}
