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
}
