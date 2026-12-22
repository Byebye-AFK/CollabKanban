package com.collabKanban.Kanban.authentication;

import com.collabKanban.Kanban.Access.AccessChangedEvent;
import com.collabKanban.Kanban.UserSpace.UserRepo;
import com.collabKanban.Kanban.UserSpace.Users;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Finds or creates the account behind a Google sign-in.
 *
 * Password signup never proves that the person owns the email, so an unverified account may have been made by
 * someone else in advance. The first Google sign-in therefore claims it: the password is cleared and every
 * token issued so far stops working (token_version), which leaves the Google user as the only one with access.
 */
@Service
public class GoogleAccountService {

    private static final Logger log = LoggerFactory.getLogger(GoogleAccountService.class);

    private final UserRepo userRepo;
    private final ApplicationEventPublisher events;

    public GoogleAccountService(UserRepo userRepo, ApplicationEventPublisher events) {
        this.userRepo = userRepo;
        this.events = events;
    }

    /**
     * The verified account for this email. Throws DataIntegrityViolationException when another request creates
     * the same account at the same moment; the caller then tries again and finds it.
     */
    @Transactional
    public Users signIn(String email, String newAccountName) {
        // The lock must come with the first read: an entity that is already loaded is not refreshed by a later
        // lock query, and a second sign-in would then claim the account again and end the token just issued.
        Users user = userRepo.lockByEmail(email).orElse(null);
        if (user == null) {
            Users newUser = new Users();
            newUser.setName(newAccountName);
            newUser.setEmail(email);
            newUser.setEmailVerified(true);
            userRepo.save(newUser);
            return newUser;
        }
        if (!user.isEmailVerified()) {
            user.setPassword(null);
            user.setEmailVerified(true);
            user.setTokenVersion(user.getTokenVersion() + 1);
            // After commit, BoardFrameGuard re-checks the sockets that are still open for this account.
            events.publishEvent(new AccessChangedEvent(user.getUserId()));
            log.info("account_claimed user={}", user.getUserId());
        }
        return user;
    }
}
