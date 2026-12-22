package com.collabKanban.Kanban.UserSpace;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.util.UUID;

/** Serves profile pictures. Public: an img tag sends no token, and the URL itself cannot be guessed. */
@RestController
public class AvatarController {

    // A URL never changes its picture (a new upload gets a new URL), so browsers may keep it for good.
    private static final CacheControl CACHE = CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable();

    private final UserAvatarRepo avatarRepo;

    public AvatarController(UserAvatarRepo avatarRepo) {
        this.avatarRepo = avatarRepo;
    }

    @GetMapping("/avatars/{token}")
    public ResponseEntity<byte[]> get(@PathVariable String token) {
        byte[] image = avatarRepo.findImageByToken(parse(token)).orElseThrow(AvatarController::notFound);
        return ResponseEntity.ok().contentType(MediaType.IMAGE_JPEG).cacheControl(CACHE).body(image);
    }

    // Taken as a string so that a malformed one is just another unknown picture.
    private static UUID parse(String token) {
        try {
            return UUID.fromString(token);
        } catch (IllegalArgumentException e) {
            throw notFound();
        }
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Picture not found");
    }
}
