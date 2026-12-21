package com.collabKanban.Kanban.WorkSpace;

import com.collabKanban.Kanban.Access.AccessPolicy;
import com.collabKanban.Kanban.Boards.Board;
import com.collabKanban.Kanban.Team.Team;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.authentication.DetailsOfUser;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Turns the decisions of {@link AccessPolicy} into HTTP errors for the signed-in caller.
 *
 * Every check starts from the caller that JwtFilter put in the
 * SecurityContext, never from an id in the request body, so a client cannot
 * act as someone else by sending a different userId. The rules themselves
 * live in AccessPolicy; this class only picks the status and the message
 * (401 not signed in, 403 not allowed, 404 missing).
 */
@Service
public class WorkspaceAccess {

    private final AccessPolicy policy;

    public WorkspaceAccess(AccessPolicy policy) {
        this.policy = policy;
    }

    /** The signed-in caller. 401 if the request carries no valid token. */
    public Users currentUser() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !(auth.getPrincipal() instanceof DetailsOfUser details) || details.getUser() == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Please sign in again");
        }
        return details.getUser();
    }

    private static ResponseStatusException forbidden(String message) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, message);
    }

    private static Workspace requireWorkspace(Workspace workspace) {
        if (workspace == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Workspace not found");
        }
        return workspace;
    }

    private static Team requireTeam(Team team) {
        if (team == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Team not found");
        }
        return team;
    }

    private static Board requireBoard(Board board) {
        if (board == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Board not found");
        }
        return board;
    }

    // ── Workspace ────────────────────────────────────────────────
    /** Manager of the workspace (rename, manage managers). */
    public void requireManager(Workspace workspace) {
        requireWorkspace(workspace);
        if (!policy.canManageWorkspace(currentUser(), workspace)) {
            throw forbidden("Only workspace managers can do that");
        }
    }

    public void requireCanCreateTeam(Workspace workspace) {
        requireWorkspace(workspace);
        if (!policy.canCreateTeam(currentUser(), workspace)) {
            throw forbidden("Only workspace managers can create a team");
        }
    }

    public void requireCanCreateBoardWithNewTeam(Workspace workspace) {
        requireWorkspace(workspace);
        if (!policy.canCreateTeam(currentUser(), workspace)) {
            throw forbidden("Only workspace managers can create a board with a new team");
        }
    }

    public void requireCanDeleteWorkspace(Workspace workspace) {
        requireWorkspace(workspace);
        if (!policy.canDeleteWorkspace(currentUser(), workspace)) {
            throw forbidden("Only the workspace owner can delete it");
        }
    }

    // ── Team ─────────────────────────────────────────────────────
    /** Manager, or Team Leader of the team (people and roles). */
    public void requireCanManageTeam(Team team) {
        requireTeam(team);
        if (!policy.canManageTeam(currentUser(), team)) {
            throw forbidden("Only workspace managers and this team's Team Leaders can do that");
        }
    }

    public void requireCanCreateBoardIn(Team team) {
        requireTeam(team);
        if (!policy.canCreateBoardIn(currentUser(), team)) {
            throw forbidden("Only this team's Team Leaders can create boards in it");
        }
    }

    public void requireCanDeleteTeam(Team team) {
        requireTeam(team);
        if (!policy.canDeleteTeam(currentUser(), team)) {
            throw forbidden("Only workspace managers can delete a team");
        }
    }

    // ── Board ────────────────────────────────────────────────────
    // Someone who cannot READ a board gets the same 404 as for a board that does not exist, so ids cannot be
    // probed. Someone who can read but not change it gets a 403 that says so (and names no team).
    private static ResponseStatusException boardNotFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Board not found");
    }

    public void requireBoardReader(Board board) {
        requireBoard(board);
        if (!policy.canReadBoard(currentUser(), board)) {
            throw boardNotFound();
        }
    }

    public void requireBoardEditor(Board board) {
        requireBoardReader(board);
        if (!policy.canEditBoard(currentUser(), board)) {
            throw forbidden("You can view this board but not change it.");
        }
    }

    public void requireCanDeleteBoard(Board board) {
        requireBoardReader(board);
        if (!policy.canDeleteBoard(currentUser(), board)) {
            throw forbidden("Only workspace managers and this team's Team Leaders can delete a board");
        }
    }
}
