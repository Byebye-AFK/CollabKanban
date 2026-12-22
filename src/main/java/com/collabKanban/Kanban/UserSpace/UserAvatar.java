package com.collabKanban.Kanban.UserSpace;

import jakarta.persistence.*;
import lombok.Getter;
import org.springframework.data.domain.Persistable;

/**
 * The stored picture of one account. Kept apart from Users so the bytes are only read by the serving endpoint.
 */
@Getter
@Entity
@Table(name = "user_avatars")
public class UserAvatar implements Persistable<Long> {

    @Id
    @Column(name = "user_id")
    private Long userId;

    @Column(nullable = false)
    private byte[] image;

    protected UserAvatar() {
    }

    public UserAvatar(Long userId, byte[] image) {
        this.userId = userId;
        this.image = image;
    }

    @Override
    public Long getId() {
        return userId;
    }

    // A row is replaced by delete and insert, never updated, so save() need not load the old bytes first.
    @Override
    public boolean isNew() {
        return true;
    }
}
