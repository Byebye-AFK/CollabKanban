package com.collabKanban.Kanban.UserSpace;

import com.collabKanban.Kanban.DTO.UpdateProfileReq;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;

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
}
