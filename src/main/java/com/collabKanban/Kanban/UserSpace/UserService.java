package com.collabKanban.Kanban.UserSpace;

import com.collabKanban.Kanban.Access.AccessChangedEvent;
import com.collabKanban.Kanban.Access.LeadershipService;
import com.collabKanban.Kanban.Card.CardRepo;
import com.collabKanban.Kanban.WorkSpace.Workspace;
import com.collabKanban.Kanban.DTO.CreateUserReq;
import com.collabKanban.Kanban.DTO.UserAuthReq;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.Team.TeamRepo;
import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
import com.collabKanban.Kanban.WorkSpace.WorkspaceRepo;
import com.collabKanban.Kanban.authentication.DetailsOfUser;
import com.collabKanban.Kanban.authentication.JwtService;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Objects;

@Service
public class UserService {

    private static final Logger log = LoggerFactory.getLogger(UserService.class);

    private static final int BCRYPT_STRENGTH = 12;
    private static final String BEARER_PREFIX = "Bearer ";

    private final UserRepo userRepo;
    private final AuthenticationManager manager;
    private final JwtService jwtService;
    private final WorkspaceAccess access;
    private final LeadershipService leadership;
    private final TeamRepo teamRepo;
    private final TeamMemberRepo teamMemberRepo;
    private final WorkspaceRepo workspaceRepo;
    private final CardRepo cardRepo;
    private final ApplicationEventPublisher events;
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(BCRYPT_STRENGTH);

    public UserService(UserRepo userRepo, AuthenticationManager manager,
                       JwtService jwtService, WorkspaceAccess access, LeadershipService leadership,
                       TeamRepo teamRepo, TeamMemberRepo teamMemberRepo, WorkspaceRepo workspaceRepo, CardRepo cardRepo,
                       ApplicationEventPublisher events) {
        this.userRepo = userRepo;
        this.manager = manager;
        this.jwtService = jwtService;
        this.access = access;
        this.leadership = leadership;
        this.teamRepo = teamRepo;
        this.teamMemberRepo = teamMemberRepo;
        this.workspaceRepo = workspaceRepo;
        this.cardRepo = cardRepo;
        this.events = events;
    }

    // ── Signup ──────────────────────────────────────────────────────
    // The response keeps the request's shape so the frontend contract is
    // unchanged, but never echoes the password back.
    public CreateUserReq addUser(CreateUserReq user) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Request body is required");
        }
        String name = requireText(user.getName(), "Name");
        String email = requireText(user.getEmail(), "Email");
        String password = requireText(user.getPassword(), "Password");

        // The unique column still backs this up (409 via GlobalExceptionHandler)
        // if two signups race past the check.
        if (userRepo.findByemail(email) != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "An account with that email already exists");
        }

        Users users = new Users();
        users.setName(name);
        users.setEmail(email);
        users.setPassword(encoder.encode(password));
        userRepo.save(users);

        CreateUserReq response = new CreateUserReq();
        response.setName(name);
        response.setEmail(email);
        response.setPassword(null);
        return response;
    }

    // ── Delete account ─────────────────────────────────────────────
    // Ownership is checked before existence, so a caller cannot probe which
    // ids exist by deleting other people's accounts. Someone who is the only
    // Team Leader of a team, or the only manager of a workspace, must hand
    // over first (409): LeadershipService locks those rows and refuses. The
    // database nulls workspace.owner_id and team_members.added_by_id that
    // point at the deleted account (FK ON DELETE SET NULL); the user's own
    // memberships cascade, and the counts of the teams they leave are recomputed.
    @Transactional
    public CreateUserReq deleteUser(Long userId) {
        Users caller = access.currentUser();
        if (userId == null || !Objects.equals(caller.getUserId(), userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You can only delete your own account");
        }

        Users user = userRepo.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));

        CreateUserReq response = new CreateUserReq();
        response.setName(user.getName());
        response.setEmail(user.getEmail());

        // 409 if they are the only leader/manager of something that matters; a boardless team they alone
        // belong to is returned instead, and goes with the account.
        List<Long> emptyTeamIds = leadership.guardAccountDeletion(user);
        List<Long> leavingIds = teamMemberRepo.findTeamsOf(user).stream()
                .map(Team::getTeamId)
                .filter(id -> !emptyTeamIds.contains(id))
                .toList();

        // The bulk updates clear the session, so everything is read again afterwards.
        workspaceRepo.clearOwner(user);
        teamMemberRepo.clearAddedBy(user);
        cardRepo.clearAssignee(user);
        cardRepo.clearAssigner(user);
        for (Long teamId : emptyTeamIds) {
            teamRepo.findById(teamId).ifPresent(team -> {
                Workspace workspace = team.getWorkspaces();
                if (workspace != null && workspace.getTeamsBworkspace() != null) {
                    workspace.getTeamsBworkspace().remove(team);
                }
                teamRepo.delete(team);
            });
        }
        teamRepo.flush();
        Users fresh = userRepo.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));
        userRepo.delete(fresh);
        userRepo.flush();
        for (Long teamId : leavingIds) {
            teamRepo.recount(teamId);
        }
        events.publishEvent(new AccessChangedEvent(userId));
        log.info("account_deleted user={} teams_left={} teams_deleted={}", userId, leavingIds.size(), emptyTeamIds.size());
        return response;
    }

    // ── Current user from a raw request ────────────────────────────
    // Kept null-safe for callers that still pass the servlet request; new
    // code should use WorkspaceAccess.currentUser() instead.
    public Users getuser(HttpServletRequest request) {
        String header = request == null ? null : request.getHeader("Authorization");
        if (header == null || !header.startsWith(BEARER_PREFIX) || header.length() == BEARER_PREFIX.length()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Please sign in again");
        }

        String token = header.substring(BEARER_PREFIX.length());
        Users user;
        try {
            String email = jwtService.extractUserName(token);
            user = email == null ? null : userRepo.findByemail(email);
            if (user != null && !jwtService.validateToken(token, new DetailsOfUser(user))) {
                user = null;
            }
        } catch (JwtException | IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Please sign in again");
        }

        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Please sign in again");
        }
        return user;
    }

    // ── Login ──────────────────────────────────────────────────────
    public String verifyUser(UserAuthReq user) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Request body is required");
        }
        String email = requireText(user.getEmail(), "Email");
        String password = requireText(user.getPassword(), "Password");

        Authentication auth;
        try {
            auth = manager.authenticate(new UsernamePasswordAuthenticationToken(email, password));
        } catch (AuthenticationException e) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Wrong email or password");
        }
        if (auth == null || !auth.isAuthenticated() || !(auth.getPrincipal() instanceof DetailsOfUser details)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Wrong email or password");
        }
        // The row the password was checked against, not a fresh read: if the account is claimed by a Google
        // sign-in in between, this token must carry the old version and be useless.
        return jwtService.generateToken(details.getUser());
    }

    private static String requireText(String value, String field) {
        if (value == null || value.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, field + " is required");
        }
        return value;
    }
}
