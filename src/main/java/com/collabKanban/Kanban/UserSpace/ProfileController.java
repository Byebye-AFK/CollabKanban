package com.collabKanban.Kanban.UserSpace;

import com.collabKanban.Kanban.DTO.UpdateProfileReq;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.time.Instant;
import java.util.Map;

/** The signed-in person's own profile; every route needs a token. */
@RestController
@RequestMapping("user/me")
public class ProfileController {

    private final ProfileService profileService;

    public ProfileController(ProfileService profileService) {
        this.profileService = profileService;
    }

    @GetMapping
    public ResponseEntity<ProfileResponse> get() {
        return ResponseEntity.ok(profileService.get());
    }

    @PatchMapping
    public ResponseEntity<ProfileResponse> rename(@RequestBody(required = false) UpdateProfileReq request) {
        return ResponseEntity.ok(profileService.rename(request == null ? null : request.name()));
    }

    @PutMapping("/avatar")
    public ResponseEntity<ProfileResponse> setAvatar(
            @RequestParam(value = "file", required = false) MultipartFile file) throws IOException {
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a picture to upload");
        }
        return ResponseEntity.ok(profileService.setAvatar(file.getBytes()));
    }

    @DeleteMapping("/avatar")
    public ResponseEntity<ProfileResponse> removeAvatar() {
        return ResponseEntity.ok(profileService.removeAvatar());
    }

    // The profile page shows these messages to the person, so they must be in the body. Spring Boot's default
    // error JSON leaves them out (Boot 4 no longer reads server.error.include-message).
    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, Object>> refused(ResponseStatusException ex, HttpServletRequest request) {
        HttpStatus status = HttpStatus.valueOf(ex.getStatusCode().value());
        return ResponseEntity.status(status).body(Map.of(
                "timestamp", Instant.now().toString(),
                "status", status.value(),
                "error", status.getReasonPhrase(),
                "message", String.valueOf(ex.getReason()),
                "path", request.getRequestURI()));
    }
}
