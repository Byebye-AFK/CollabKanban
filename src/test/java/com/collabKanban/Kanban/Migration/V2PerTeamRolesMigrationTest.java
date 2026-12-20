package com.collabKanban.Kanban.Migration;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Builds the old (V1) shape in a throwaway schema, loads fixtures that cover every case of V2, migrates to the
 * latest version and checks the result. A separate schema keeps it away from the app's own test database.
 * Connection settings are the same environment variables application.properties reads (dburl, username, pass).
 */
class V2PerTeamRolesMigrationTest {

    private static final String SCHEMA = "v2_migration_test";

    private Connection db;

    // user ids
    long owner1, admin1, member1, viewer1, stranger, loneMember, loneViewer, other;
    long nullRole, memberNoTeam, ownerA, ownerB, ownerW4, memberW7, ownerW7, viewer8, null8;
    // workspace ids
    long w1, w2, w3, w4, w5, w6, w7, w8;
    // team ids
    long teamA, teamB, teamD, teamE, generalW4, teamBackfill, teamNoBackfill, teamNoBoards, teamW6;
    // board ids
    long boardA, boardB, boardTeamless, boardD, boardW3Teamless, boardW4General, boardW4Teamless, boardW5,
            boardBackfill, boardNoBackfill1, boardNoBackfill2, boardW7, boardW8, boardCrossWorkspace;

    @BeforeEach
    void buildOldShape() throws Exception {
        String url = System.getenv().getOrDefault("dburl", "jdbc:postgresql://localhost:5432/KanbanProject");
        db = DriverManager.getConnection(url, System.getenv("username"), System.getenv("pass"));
        db.setAutoCommit(true);
        exec("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
        flyway("1").migrate();
        exec("SET search_path TO " + SCHEMA);
        seedOldShape();
        flyway(null).migrate();
    }

    @AfterEach
    void dropSchema() throws Exception {
        if (db != null) {
            exec("SET search_path TO public");
            exec("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
            db.close();
        }
    }

    private Flyway flyway(String target) {
        String url = System.getenv().getOrDefault("dburl", "jdbc:postgresql://localhost:5432/KanbanProject");
        var config = Flyway.configure()
                .dataSource(url, System.getenv("username"), System.getenv("pass"))
                .schemas(SCHEMA)
                .defaultSchema(SCHEMA)
                .locations("classpath:db/migration");
        if (target != null) {
            config.target(target);
        }
        return config.load();
    }

    // ── fixtures in the OLD shape ────────────────────────────────
    private void seedOldShape() throws SQLException {
        owner1 = user("owner1");
        admin1 = user("admin1");
        member1 = user("member1");
        viewer1 = user("viewer1");
        stranger = user("stranger");
        loneMember = user("loneMember");
        loneViewer = user("loneViewer");
        other = user("other");

        // W1: the full old role ladder. The ADMIN is inserted first, so "lowest id OWNER" must beat "lowest id row".
        w1 = workspace("W1");
        member(w1, admin1, "ADMIN");
        member(w1, owner1, "OWNER");
        member(w1, member1, "MEMBER");
        member(w1, viewer1, "VIEWER");

        // Team A: has an admin (-> leader). stranger has no workspace row (-> deleted).
        teamA = team("A", w1);
        onTeam(teamA, admin1);
        onTeam(teamA, member1);
        onTeam(teamA, viewer1);
        onTeam(teamA, stranger);
        // Team B: no manager on it, so it is leaderless; the workspace's first manager (OWNER owner1) must lead.
        teamB = team("B", w1);
        onTeam(teamB, member1);
        onTeam(teamB, viewer1);

        boardA = board("boardA", w1, teamA);
        boardB = board("boardB", w1, teamB);
        boardTeamless = board("boardTeamless", w1, null);

        // W2: nobody is OWNER/ADMIN. The lowest-id member of the team must lead.
        w2 = workspace("W2");
        member(w2, loneMember, "MEMBER");
        member(w2, loneViewer, "VIEWER");
        teamD = team("D", w2);
        onTeam(teamD, loneViewer);
        onTeam(teamD, loneMember);
        boardD = board("boardD", w2, teamD);

        // W3: owner only, a team that is empty, and a team-less board.
        w3 = workspace("W3");
        member(w3, other, "OWNER");
        teamE = team("E", w3);
        boardW3Teamless = board("boardW3", w3, null);

        // W1 extras: a NULL-role row and a MEMBER who is on no team (both must not vanish: they join General).
        nullRole = user("nullRole");
        memberNoTeam = user("memberNoTeam");
        exec("INSERT INTO workspace_members (user_id, workspace_id, role) VALUES (" + nullRole + ", " + w1 + ", NULL)");
        member(w1, memberNoTeam, "MEMBER");

        // Broken team rows: NULL user_id / NULL team_id.
        exec("INSERT INTO team_members (user_id, team_id) VALUES (NULL, " + teamA + ")");
        exec("INSERT INTO team_members (user_id, team_id) VALUES (" + member1 + ", NULL)");

        // A team with NULL workspace_id whose boards all sit in W1: backfilled.
        teamBackfill = insertReturningId("INSERT INTO team (name, count) VALUES ('Backfill', 0) RETURNING team_id");
        boardBackfill = board("boardBackfill", w1, teamBackfill);
        onTeam(teamBackfill, member1);
        // A NULL-workspace team whose boards span two workspaces: stays NULL. And one with no boards at all.
        teamNoBackfill = insertReturningId("INSERT INTO team (name, count) VALUES ('NoBackfill', 0) RETURNING team_id");
        boardNoBackfill1 = board("nb1", w1, teamNoBackfill);
        boardNoBackfill2 = board("nb2", w3, teamNoBackfill);
        teamNoBoards = insertReturningId("INSERT INTO team (name, count) VALUES ('NoBoards', 0) RETURNING team_id");

        // A board in W3 that points at W1's team A: cross-workspace, so it is moved to W3's General.
        boardCrossWorkspace = board("boardCross", w3, teamA);

        // W4: a team already called "General" (must NOT be reused) and a team-less board.
        w4 = workspace("W4");
        ownerW4 = user("ownerW4");
        member(w4, ownerW4, "OWNER");
        generalW4 = team("General", w4);
        onTeam(generalW4, ownerW4);
        boardW4General = board("boardW4General", w4, generalW4);
        boardW4Teamless = board("boardW4Teamless", w4, null);

        // W5: a team-less board and nobody at all.
        w5 = workspace("W5");
        boardW5 = board("boardW5", w5, null);

        // W6: two OWNERs (lowest id wins) and a team neither is on.
        w6 = workspace("W6");
        ownerA = user("ownerA");
        ownerB = user("ownerB");
        member(w6, ownerA, "OWNER");
        member(w6, ownerB, "OWNER");
        teamW6 = team("W6team", w6);

        // W7: an OWNER and a MEMBER on no team, no team-less boards: General is created for the member.
        w7 = workspace("W7");
        ownerW7 = user("ownerW7");
        memberW7 = user("memberW7");
        member(w7, ownerW7, "OWNER");
        member(w7, memberW7, "MEMBER");
        boardW7 = board("boardW7", w7, team("W7team", w7));

        // W8: only a VIEWER and a NULL-role row. The lowest-id one (the VIEWER) is promoted; the other joins General.
        w8 = workspace("W8");
        viewer8 = user("viewer8");
        null8 = user("null8");
        member(w8, viewer8, "VIEWER");
        exec("INSERT INTO workspace_members (user_id, workspace_id, role) VALUES (" + null8 + ", " + w8 + ", NULL)");
        boardW8 = board("boardW8", w8, null);
    }

    @Test
    void workspaceOwnerComesFromTheLowestOwnerThenAdmin() throws Exception {
        assertEquals(owner1, longOf("SELECT owner_id FROM workspace WHERE workspace_id = " + w1));
        assertEquals(other, longOf("SELECT owner_id FROM workspace WHERE workspace_id = " + w3));
        // W2 had only MEMBER/VIEWER rows: the lowest-id MEMBER is promoted and becomes owner.
        assertEquals(loneMember, longOf("SELECT owner_id FROM workspace WHERE workspace_id = " + w2));
        // Two OWNERs: the lowest-id row wins.
        assertEquals(ownerA, longOf("SELECT owner_id FROM workspace WHERE workspace_id = " + w6));
        // Only VIEWER + NULL-role rows: the lowest-id one is promoted.
        assertEquals(viewer8, longOf("SELECT owner_id FROM workspace WHERE workspace_id = " + w8));
        // No members at all: no owner.
        assertNull(objectOf("SELECT owner_id FROM workspace WHERE workspace_id = " + w5));
    }

    @Test
    void workspaceRolesCollapseToManagersOnly() throws Exception {
        Map<Long, String> roles = map("SELECT user_id, role FROM workspace_members WHERE workspace_id = " + w1);
        assertEquals(Map.of(admin1, "MANAGER", owner1, "MANAGER"), roles);
        // W2 had only MEMBER/VIEWER rows: the promoted MEMBER is its one manager.
        assertEquals(Map.of(loneMember, "MANAGER"), map("SELECT user_id, role FROM workspace_members WHERE workspace_id = " + w2));
        assertEquals(Map.of(ownerA, "MANAGER", ownerB, "MANAGER"),
                map("SELECT user_id, role FROM workspace_members WHERE workspace_id = " + w6));
        assertEquals(Map.of(viewer8, "MANAGER"), map("SELECT user_id, role FROM workspace_members WHERE workspace_id = " + w8));
        assertTrue(map("SELECT user_id, role FROM workspace_members WHERE workspace_id = " + w5).isEmpty());
        assertEquals(Map.of(other, "MANAGER"), map("SELECT user_id, role FROM workspace_members WHERE workspace_id = " + w3));
    }

    @Test
    void teamRolesAreMappedFromTheOldWorkspaceRole() throws Exception {
        Map<Long, String> a = teamRoles(teamA);
        assertEquals("TEAM_LEADER", a.get(admin1));
        assertEquals("MEMBER", a.get(member1));
        assertEquals("VIEWER", a.get(viewer1));
    }

    @Test
    void teamRowsOfPeopleWithNoWorkspaceAccessAreDeleted() throws Exception {
        assertFalse(teamRoles(teamA).containsKey(stranger));
        assertEquals(3, longOf("SELECT count FROM team WHERE team_id = " + teamA));
        assertEquals(0, longOf("SELECT count(*) FROM team_members WHERE user_id IS NULL OR team_id IS NULL"));
    }

    @Test
    void aLeaderlessTeamGetsTheWorkspacesFirstManagerAsLeader() throws Exception {
        Map<Long, String> b = teamRoles(teamB);
        assertEquals("TEAM_LEADER", b.get(owner1));
        assertEquals("MEMBER", b.get(member1));
        assertEquals("VIEWER", b.get(viewer1));
        assertEquals(3, longOf("SELECT count FROM team WHERE team_id = " + teamB));
    }

    @Test
    void aWorkspaceWithOnlyMembersGetsAPromotedManagerWhoLeadsTheirTeams() throws Exception {
        Map<Long, String> d = teamRoles(teamD);
        assertEquals("TEAM_LEADER", d.get(loneMember));
        assertEquals("VIEWER", d.get(loneViewer));
        assertEquals("TEAM_LEADER", teamRoles(teamW6).get(ownerA));
    }

    @Test
    void everyWorkspaceThatHadMembersEndsWithAManager() throws Exception {
        for (long w : new long[]{w1, w2, w3, w4, w6, w7, w8}) {
            assertTrue(longOf("SELECT count(*) FROM workspace_members WHERE workspace_id = " + w) >= 1, "workspace " + w);
        }
    }

    @Test
    void membersOnNoTeamAndNullRoleRowsJoinGeneralInsteadOfVanishing() throws Exception {
        long general = longOf("SELECT team_id FROM board WHERE board_id = " + boardTeamless);
        Map<Long, String> roles = teamRoles(general);
        assertEquals("VIEWER", roles.get(nullRole));
        assertEquals("MEMBER", roles.get(memberNoTeam));

        long g7 = longOf("SELECT team_id FROM team WHERE workspace_id = " + w7 + " AND name = 'General'");
        assertEquals("MEMBER", teamRoles(g7).get(memberW7));
        assertEquals("TEAM_LEADER", teamRoles(g7).get(ownerW7));

        long g8 = longOf("SELECT team_id FROM board WHERE board_id = " + boardW8);
        assertEquals("TEAM_LEADER", teamRoles(g8).get(viewer8));
        assertEquals("VIEWER", teamRoles(g8).get(null8));
    }

    @Test
    void anExistingGeneralTeamIsNeverReused() throws Exception {
        long moved = longOf("SELECT team_id FROM board WHERE board_id = " + boardW4Teamless);
        assertTrue(moved != generalW4);
        assertEquals("General (unassigned)", stringOf("SELECT name FROM team WHERE team_id = " + moved));
        assertEquals(generalW4, longOf("SELECT team_id FROM board WHERE board_id = " + boardW4General));
        assertEquals(Map.of(ownerW4, "TEAM_LEADER"), teamRoles(generalW4));
        assertEquals("General", stringOf("SELECT name FROM team WHERE team_id = " + generalW4));
    }

    @Test
    void aWorkspaceWithNoMembersStillGetsAnEmptyGeneralSoTheBoardKeepsATeam() throws Exception {
        long g5 = longOf("SELECT team_id FROM board WHERE board_id = " + boardW5);
        assertEquals(w5, longOf("SELECT workspace_id FROM team WHERE team_id = " + g5));
        assertTrue(teamRoles(g5).isEmpty());
        assertEquals(0, longOf("SELECT count FROM team WHERE team_id = " + g5));
    }

    @Test
    void aNullWorkspaceTeamIsBackfilledFromItsBoardsOnlyWhenTheyShareOneWorkspace() throws Exception {
        assertEquals(w1, longOf("SELECT workspace_id FROM team WHERE team_id = " + teamBackfill));
        assertEquals("MEMBER", teamRoles(teamBackfill).get(member1));
        assertNull(objectOf("SELECT workspace_id FROM team WHERE team_id = " + teamNoBackfill));
        assertNull(objectOf("SELECT workspace_id FROM team WHERE team_id = " + teamNoBoards));
        assertEquals(teamNoBackfill, longOf("SELECT team_id FROM board WHERE board_id = " + boardNoBackfill1));
    }

    @Test
    void aBoardWhoseTeamIsInAnotherWorkspaceMovesToItsOwnWorkspacesGeneral() throws Exception {
        long moved = longOf("SELECT team_id FROM board WHERE board_id = " + boardCrossWorkspace);
        assertEquals(longOf("SELECT team_id FROM board WHERE board_id = " + boardW3Teamless), moved);
        assertEquals(w3, longOf("SELECT workspace_id FROM team WHERE team_id = " + moved));
    }

    @Test
    void everyTeamThatHasMembersEndsWithALeader() throws Exception {
        assertEquals(0, longOf("SELECT count(*) FROM team t WHERE EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = t.team_id)"
                + " AND NOT EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = t.team_id AND m.role = 'TEAM_LEADER')"));
    }

    @Test
    void teamlessBoardsMoveToAGeneralTeamWithAllWorkspaceMembers() throws Exception {
        long general = longOf("SELECT team_id FROM board WHERE board_id = " + boardTeamless);
        assertEquals("General", stringOf("SELECT name FROM team WHERE team_id = " + general));
        assertEquals(w1, longOf("SELECT workspace_id FROM team WHERE team_id = " + general));
        Map<Long, String> roles = teamRoles(general);
        assertEquals("TEAM_LEADER", roles.get(admin1));
        assertEquals("TEAM_LEADER", roles.get(owner1));
        assertEquals("MEMBER", roles.get(member1));
        assertEquals("VIEWER", roles.get(viewer1));
        assertEquals(roles.size(), longOf("SELECT count FROM team WHERE team_id = " + general));

        // W3 gets its own General; W2 (no team-less boards) gets none; boards with teams stay put.
        long general3 = longOf("SELECT team_id FROM board WHERE board_id = " + boardW3Teamless);
        assertEquals(Map.of(other, "TEAM_LEADER"), teamRoles(general3));
        assertEquals(0, longOf("SELECT count(*) FROM team WHERE name LIKE 'General%' AND workspace_id = " + w2));
        assertEquals(1, longOf("SELECT count(*) FROM team WHERE name = 'General' AND workspace_id = " + w1));
        assertEquals(teamA, longOf("SELECT team_id FROM board WHERE board_id = " + boardA));
        assertEquals(teamB, longOf("SELECT team_id FROM board WHERE board_id = " + boardB));
    }

    @Test
    void teamCountsMatchTheRealRows() throws Exception {
        assertEquals(0, longOf("SELECT count(*) FROM team t WHERE t.count <> (SELECT count(*) FROM team_members m WHERE m.team_id = t.team_id)"));
    }

    @Test
    void newColumnsHaveDefaults() throws Exception {
        assertEquals(0, longOf("SELECT version FROM team WHERE team_id = " + teamA));
        assertEquals(0, longOf("SELECT version FROM workspace WHERE workspace_id = " + w1));
        assertEquals(0, longOf("SELECT count(*) FROM team_members WHERE added_at IS NULL"));
        assertEquals(0, longOf("SELECT count(*) FROM team_members WHERE added_by_id IS NOT NULL"));
    }

    // ── constraints ──────────────────────────────────────────────
    @Test
    void anInvalidTeamRoleIsRejected() {
        assertThrows(SQLException.class, () -> exec("INSERT INTO team_members (user_id, team_id, role) VALUES ("
                + other + ", " + teamA + ", 'BOGUS')"));
        assertThrows(SQLException.class, () -> exec("INSERT INTO team_members (user_id, team_id, role) VALUES ("
                + other + ", " + teamA + ", NULL)"));
    }

    @Test
    void anOldWorkspaceRoleIsRejected() {
        assertThrows(SQLException.class, () -> exec("INSERT INTO workspace_members (user_id, workspace_id, role) VALUES ("
                + other + ", " + w1 + ", 'MEMBER')"));
        assertThrows(SQLException.class, () -> exec("INSERT INTO workspace_members (user_id, workspace_id, role) VALUES ("
                + other + ", " + w1 + ", NULL)"));
    }

    @Test
    void aBoardWithoutATeamIsRejected() {
        assertThrows(SQLException.class, () -> exec("INSERT INTO board (name, workspace_id, team_id) VALUES ('x', "
                + w1 + ", NULL)"));
    }

    @Test
    void deletingATeamCascadesToItsBoardsAndMembers() throws Exception {
        exec("DELETE FROM team WHERE team_id = " + teamB);
        assertEquals(0, longOf("SELECT count(*) FROM board WHERE board_id = " + boardB));
        assertEquals(0, longOf("SELECT count(*) FROM team_members WHERE team_id = " + teamB));
    }

    @Test
    void deletingAnAccountNullsTheOwnerAndAddedByInsteadOfFailing() throws Exception {
        exec("INSERT INTO team_members (user_id, team_id, role, added_by_id) VALUES (" + other + ", " + teamA
                + ", 'MEMBER', " + owner1 + ")");
        exec("DELETE FROM team_members WHERE user_id = " + owner1);
        exec("DELETE FROM workspace_members WHERE user_id = " + owner1);
        exec("DELETE FROM users WHERE user_id = " + owner1);
        assertNull(objectOf("SELECT owner_id FROM workspace WHERE workspace_id = " + w1));
        assertNull(objectOf("SELECT added_by_id FROM team_members WHERE user_id = " + other + " AND team_id = " + teamA));
    }

    @Test
    void exactlyOneCascadingForeignKeyExistsOnEachTeamColumn() throws Exception {
        for (String table : new String[]{"team_members", "board"}) {
            Map<Long, String> fks = map("SELECT 1, string_agg(rc.delete_rule, ',') FROM information_schema.referential_constraints rc"
                    + " JOIN information_schema.key_column_usage k ON k.constraint_name = rc.constraint_name AND k.constraint_schema = rc.constraint_schema"
                    + " WHERE k.table_schema = '" + SCHEMA + "' AND k.table_name = '" + table + "' AND k.column_name = 'team_id'");
            assertEquals("CASCADE", fks.get(1L), table);
        }
    }

    @Test
    void cardUserForeignKeysSetNullWhenAnAccountIsDeleted() throws Exception {
        long w = workspace("Wcards");
        long t = team("Tcards", w);
        long b = board("bcards", w, t);
        long col = insertReturningId("INSERT INTO colum (name, board_id) VALUES ('c', ?) RETURNING column_id", b);
        long u = user("assignee");
        long card = insertReturningId("INSERT INTO card (title, column_id, assigned_to, assigned_by) VALUES ('x', ?, ?, ?) RETURNING card_id", col, u, u);
        exec("DELETE FROM users WHERE user_id = " + u);
        assertNull(objectOf("SELECT assigned_to FROM card WHERE card_id = " + card));
        assertNull(objectOf("SELECT assigned_by FROM card WHERE card_id = " + card));
    }

    @Test
    void flywayHistoryEndsAtVersionTwo() throws Exception {
        assertEquals("2", stringOf("SELECT version FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 1"));
    }

    // ── JDBC helpers ─────────────────────────────────────────────
    private void exec(String sql) throws SQLException {
        try (Statement st = db.createStatement()) {
            st.execute(sql);
        }
    }

    private long insertReturningId(String sql, Object... args) throws SQLException {
        try (PreparedStatement ps = db.prepareStatement(sql)) {
            for (int i = 0; i < args.length; i++) {
                ps.setObject(i + 1, args[i]);
            }
            try (ResultSet rs = ps.executeQuery()) {
                rs.next();
                return rs.getLong(1);
            }
        }
    }

    private long user(String name) throws SQLException {
        return insertReturningId("INSERT INTO users (name, email) VALUES (?, ?) RETURNING user_id", name, name + "@example.com");
    }

    private long workspace(String name) throws SQLException {
        return insertReturningId("INSERT INTO workspace (name) VALUES (?) RETURNING workspace_id", name);
    }

    private void member(long workspace, long user, String role) throws SQLException {
        exec("INSERT INTO workspace_members (user_id, workspace_id, role) VALUES (" + user + ", " + workspace + ", '" + role + "')");
    }

    private long team(String name, long workspace) throws SQLException {
        return insertReturningId("INSERT INTO team (name, count, workspace_id) VALUES (?, 0, ?) RETURNING team_id", name, workspace);
    }

    private void onTeam(long team, long user) throws SQLException {
        exec("INSERT INTO team_members (user_id, team_id) VALUES (" + user + ", " + team + ")");
    }

    private long board(String name, long workspace, Long team) throws SQLException {
        return insertReturningId("INSERT INTO board (name, workspace_id, team_id) VALUES (?, ?, ?) RETURNING board_id",
                name, workspace, team);
    }

    private Map<Long, String> teamRoles(long team) throws SQLException {
        return map("SELECT user_id, role FROM team_members WHERE team_id = " + team);
    }

    private Map<Long, String> map(String sql) throws SQLException {
        Map<Long, String> out = new LinkedHashMap<>();
        try (Statement st = db.createStatement(); ResultSet rs = st.executeQuery(sql)) {
            while (rs.next()) {
                out.put(rs.getLong(1), rs.getString(2));
            }
        }
        return out;
    }

    private Object objectOf(String sql) throws SQLException {
        try (Statement st = db.createStatement(); ResultSet rs = st.executeQuery(sql)) {
            assertTrue(rs.next(), "no row for: " + sql);
            return rs.getObject(1);
        }
    }

    private long longOf(String sql) throws SQLException {
        return ((Number) objectOf(sql)).longValue();
    }

    private String stringOf(String sql) throws SQLException {
        return String.valueOf(objectOf(sql));
    }
}
