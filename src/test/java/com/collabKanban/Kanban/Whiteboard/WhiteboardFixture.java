package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Boards.BoardService;
import com.collabKanban.Kanban.Boards.ColumRepo;
import com.collabKanban.Kanban.Boards.ColumService;
import com.collabKanban.Kanban.Boards.ColumnType;
import com.collabKanban.Kanban.Card.CardService;
import com.collabKanban.Kanban.DTO.CreateBoardReq;
import com.collabKanban.Kanban.DTO.CreateCardReq;
import com.collabKanban.Kanban.DTO.CreateColumReq;
import com.collabKanban.Kanban.DTO.CreateTeamReq;
import com.collabKanban.Kanban.DTO.CreateWorkspaceReq;
import com.collabKanban.Kanban.DTO.MoveCardReq;
import com.collabKanban.Kanban.Team.TeamMemberRepo;
import com.collabKanban.Kanban.Team.TeamMembers;
import com.collabKanban.Kanban.Team.TeamRepo;
import com.collabKanban.Kanban.Team.TeamRole;
import com.collabKanban.Kanban.Team.TeamService;
import com.collabKanban.Kanban.UserSpace.UserRepo;
import com.collabKanban.Kanban.UserSpace.UserService;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.*;
import com.collabKanban.Kanban.WorkSpace.WorkspaceRepo;
import com.collabKanban.Kanban.WorkSpace.WorkspaceService;
import com.collabKanban.Kanban.authentication.DetailsOfUser;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.Arrays;
import java.util.List;
import java.util.UUID;

/**
 * A real workspace in Postgres: a manager, a Team Leader, a Member and a Viewer of team "Core", a Member of another
 * team, an outsider, and one Core board with a To do, an In progress and a Done column. Removed after each test.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
abstract class WhiteboardFixture {

    @Autowired WorkspaceService workspaceService;
    @Autowired TeamService teamService;
    @Autowired BoardService boardService;
    @Autowired ColumService columService;
    @Autowired CardService cardService;
    @Autowired UserService userService;
    @Autowired WhiteboardService whiteboard;
    @Autowired WhiteboardRepo itemRepo;
    @Autowired WhiteboardShapeRepo shapeRepo;
    @Autowired CardPlacementService placement;
    @Autowired LayoutService layoutService;
    @Autowired ShapeService shapeService;
    @Autowired ArrowService arrowService;
    @Autowired RemovalService removalService;
    @Autowired UserRepo userRepo;
    @Autowired TeamRepo teamRepo;
    @Autowired TeamMemberRepo teamMemberRepo;
    @Autowired WorkspaceRepo workspaceRepo;
    @Autowired ColumRepo columRepo;
    @Autowired PlatformTransactionManager transactions;
    @Autowired JdbcTemplate jdbc;

    Users manager, leader, member, viewer, otherMember, outsider;
    Long wsId, teamId, boardId, todoId, doingId, doneId;

    @BeforeEach
    void buildWorkspace() {
        manager = newUser("manager");
        leader = newUser("leader");
        member = newUser("member");
        viewer = newUser("viewer");
        otherMember = newUser("elsewhere");
        outsider = newUser("outsider");
        signIn(manager);
        CreateWorkspaceReq w = new CreateWorkspaceReq();
        w.setName("Whiteboard " + UUID.randomUUID());
        wsId = workspaceService.createWorkspace(w).getWorkSpaceId();
        teamId = newTeam("Core");
        Long otherTeam = newTeam("Other");
        boardId = newBoard();
        todoId = newColumn(boardId, "To do", ColumnType.TODO);
        doingId = newColumn(boardId, "Doing", ColumnType.IN_PROGRESS);
        doneId = newColumn(boardId, "Done", ColumnType.DONE);
        seed(teamId, leader, TeamRole.TEAM_LEADER);
        seed(teamId, member, TeamRole.MEMBER);
        seed(teamId, viewer, TeamRole.VIEWER);
        seed(otherTeam, otherMember, TeamRole.MEMBER);
    }

    @AfterEach
    void tearDownWorkspace() {
        if (wsId != null && workspaceRepo.existsById(wsId)) {
            signIn(manager);
            workspaceService.deleteWorkspace(wsId);
        }
        SecurityContextHolder.clearContext();
    }

    Long newTeam(String name) {
        CreateTeamReq t = new CreateTeamReq();
        t.setTeamName(name);
        t.setWorkSpaceId(wsId);
        return teamService.createTeam(t).getTeamId();
    }

    Long newBoard() {
        CreateBoardReq b = new CreateBoardReq();
        b.setName("Board");
        b.setWorkspaceId(wsId);
        b.setTeamId(teamId);
        return boardService.createBoard(b).getBoardId();
    }

    Long newColumn(Long board, String name, ColumnType type) {
        CreateColumReq c = new CreateColumReq();
        c.setName(name);
        c.setBoardId(board);
        c.setType(type);
        return columService.createColum(c).getColumnId();
    }

    Long newCard(Long columnId, String title) {
        CreateCardReq c = new CreateCardReq();
        c.setTitle(title);
        c.setColumnId(columnId);
        return cardService.createCard(c).getCardId();
    }

    void moveCard(Long cardId, Long columnId) {
        MoveCardReq m = new MoveCardReq();
        m.setTargetColumnId(columnId);
        m.setPosition(1000L);
        cardService.moveCard(cardId, m);
    }

    List<Item> add(Long board, String... names) {
        return whiteboard.add(board, new AddTasksReq(
                Arrays.stream(names).map(n -> new NewTask(n, null)).toList())).items();
    }

    Item addOne(String name) {
        return add(boardId, name).getFirst();
    }

    Long addShape(Long board) {
        return shapeService.create(board, new CreateShapesReq(List.of(
                new NewShape("NOTE", 0, 0, 200, 100, null, null)))).shapes().getFirst().id();
    }

    Long addArrow(Long board, End from, End to) {
        return arrowService.create(board, new CreateArrowsReq(List.of(new NewArrow(
                new EndRef(from.type().name(), from.id()), new EndRef(to.type().name(), to.id())))))
                .arrows().getFirst().id();
    }

    static End atTask(Long id) {
        return new End(EndType.ITEM, id);
    }

    static End atShape(Long id) {
        return new End(EndType.SHAPE, id);
    }

    List<Item> placeCard(Long board, Long cardId) {
        return placement.place(board, new PlaceCardsReq(List.of(new PlacedCard(cardId, 0, 0)))).items();
    }

    List<Item> list() {
        return whiteboard.list(boardId).items();
    }

    Item item(Long id) {
        return list().stream().filter(i -> i.id().equals(id)).findFirst().orElseThrow();
    }

    int count(String table, String where, Object... args) {
        return jdbc.queryForObject("SELECT count(*) FROM ctx_test." + table + " WHERE " + where, Integer.class, args);
    }

    Users newUser(String label) {
        Users u = new Users();
        u.setName(label);
        u.setEmail(label + "-" + UUID.randomUUID() + "@example.com");
        u.setPassword("x");
        return userRepo.save(u);
    }

    static void signIn(Users user) {
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(new DetailsOfUser(user), null, List.of()));
    }

    void seed(Long team, Users user, TeamRole role) {
        new TransactionTemplate(transactions).executeWithoutResult(s -> {
            TeamMembers row = new TeamMembers();
            row.setTeams(teamRepo.findByteamId(team));
            row.setMembers(user);
            row.setRole(role);
            teamMemberRepo.save(row);
            teamRepo.recount(team);
        });
    }
}
