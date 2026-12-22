package com.collabKanban.Kanban.UserSpace;

import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

/**
 * The signed-in person's own profile. The account is always the caller's: no method takes an id.
 *
 * The caller's entity was loaded by JwtFilter outside any transaction, so it is only used for its id and the row
 * is read again. Changes lock that row first, so concurrent ones cannot interleave.
 */
@Service
public class ProfileService {

    private static final Logger log = LoggerFactory.getLogger(ProfileService.class);

    private final UserRepo userRepo;
    private final UserAvatarRepo avatarRepo;
    private final WorkspaceAccess access;
    private final AvatarImages images;
    private final AvatarRateLimiter limiter;
    private final TransactionTemplate transaction;

    public ProfileService(UserRepo userRepo, UserAvatarRepo avatarRepo, WorkspaceAccess access, AvatarImages images,
                          AvatarRateLimiter limiter, PlatformTransactionManager transactions) {
        this.userRepo = userRepo;
        this.avatarRepo = avatarRepo;
        this.access = access;
        this.images = images;
        this.limiter = limiter;
        this.transaction = new TransactionTemplate(transactions);
    }

    public ProfileResponse get() {
        Long id = callerId();
        return userRepo.findById(id).map(ProfileResponse::of).orElseThrow(ProfileService::signedOut);
    }

    public ProfileResponse rename(String requested) {
        Long id = callerId();
        String name = ProfileNames.clean(requested);
        return transaction.execute(status -> {
            Users user = lock(id);
            user.setName(name);
            return ProfileResponse.of(user);
        });
    }

    public ProfileResponse setAvatar(byte[] upload) {
        Long id = callerId();
        limiter.check(id);
        // Decoded before the transaction, so no database connection or row lock is held meanwhile.
        byte[] picture = images.process(upload);
        ProfileResponse response = transaction.execute(status -> {
            Users user = lock(id);
            avatarRepo.deleteByUserId(id);
            avatarRepo.save(new UserAvatar(id, picture));
            // A new name for every upload: the old URL stops working and caches never show the old picture.
            user.setAvatarToken(UUID.randomUUID());
            return ProfileResponse.of(user);
        });
        log.info("avatar_set user={}", id);
        return response;
    }

    public ProfileResponse removeAvatar() {
        Long id = callerId();
        return transaction.execute(status -> {
            Users user = lock(id);
            avatarRepo.deleteByUserId(id);
            user.setAvatarToken(null);
            return ProfileResponse.of(user);
        });
    }

    private Long callerId() {
        return access.currentUser().getUserId();
    }

    private Users lock(Long id) {
        return userRepo.lockById(id).orElseThrow(ProfileService::signedOut);
    }

    /** The token outlived its account. */
    private static ResponseStatusException signedOut() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Please sign in again");
    }
}
