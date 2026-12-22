package com.collabKanban.Kanban.DTO;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/** PATCH /user/me. The name is the only thing a person can change; anything else sent (email, ids) is ignored. */
@JsonIgnoreProperties(ignoreUnknown = true)
public record UpdateProfileReq(String name) {
}
