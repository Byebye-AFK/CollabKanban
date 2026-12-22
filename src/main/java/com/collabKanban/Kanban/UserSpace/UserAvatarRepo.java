package com.collabKanban.Kanban.UserSpace;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;
import java.util.UUID;

public interface UserAvatarRepo extends JpaRepository<UserAvatar, Long> {

    /** A bulk delete: removes the row without loading the picture. */
    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM UserAvatar a WHERE a.userId = :userId")
    void deleteByUserId(@Param("userId") Long userId);

    @Query("SELECT a.image FROM UserAvatar a, Users u WHERE u.userId = a.userId AND u.avatarToken = :token")
    Optional<byte[]> findImageByToken(@Param("token") UUID token);
}
