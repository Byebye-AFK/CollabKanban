package com.collabKanban.Kanban.UserSpace;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface UserRepo extends JpaRepository<Users, Long> {
        Users findByuserId(Long id);
        Users findByname(String name);
        Users findByemail(String email);

        /** Locks the account row, so two changes to one profile (two uploads, say) take turns. */
        @Lock(LockModeType.PESSIMISTIC_WRITE)
        @Query("SELECT u FROM Users u WHERE u.userId = :id")
        Optional<Users> lockById(@Param("id") Long id);

        /** The row stays locked until the transaction ends, so two Google sign-ins cannot both claim it. */
        @Lock(LockModeType.PESSIMISTIC_WRITE)
        @Query("SELECT u FROM Users u WHERE u.email = :email")
        Optional<Users> lockByEmail(@Param("email") String email);

        /** Null when the account is gone. */
        @Query("SELECT u.tokenVersion FROM Users u WHERE u.userId = :userId")
        Integer findTokenVersion(@Param("userId") Long userId);
}
