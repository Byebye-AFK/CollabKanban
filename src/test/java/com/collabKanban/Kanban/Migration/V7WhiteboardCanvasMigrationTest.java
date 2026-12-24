package com.collabKanban.Kanban.Migration;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/** V7 on a whiteboard that already has tasks. Same throwaway-schema approach as {@link V2PerTeamRolesMigrationTest}. */
class V7WhiteboardCanvasMigrationTest {

    private static final String SCHEMA = "v7_migration_test";

    private Connection db;

    @BeforeEach
    void migrateAPopulatedDatabase() throws Exception {
        db = DriverManager.getConnection(url(), System.getenv("username"), System.getenv("pass"));
        exec("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
        migrateTo("6");
        exec("SET search_path TO " + SCHEMA);
        exec("INSERT INTO workspace (name) VALUES ('w')");
        exec("INSERT INTO team (name, count, workspace_id) SELECT 't', 0, workspace_id FROM workspace");
        exec("INSERT INTO board (name, workspace_id, team_id) SELECT 'a', workspace_id, team_id FROM team");
        exec("INSERT INTO board (name, workspace_id, team_id) SELECT 'b', workspace_id, team_id FROM team");
        // Positions out of id order: the grid follows the list the tasks were in.
        for (int n : new int[]{6, 0, 1, 2, 3, 4, 5}) {
            exec("INSERT INTO whiteboard_item (board_id, task_name, position) "
                    + "SELECT board_id, 't" + n + "', " + (n * 1000) + " FROM board WHERE name = 'a'");
        }
        exec("INSERT INTO whiteboard_item (board_id, task_name, position) "
                + "SELECT board_id, 'other', 99000 FROM board WHERE name = 'b'");
        migrateTo("7");
    }

    @AfterEach
    void dropSchema() throws Exception {
        if (db != null) {
            exec("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
            db.close();
        }
    }

    private static String url() {
        return System.getenv().getOrDefault("dburl", "jdbc:postgresql://localhost:5432/KanbanProject");
    }

    private static void migrateTo(String version) {
        Flyway.configure()
                .dataSource(url(), System.getenv("username"), System.getenv("pass"))
                .schemas(SCHEMA)
                .defaultSchema(SCHEMA)
                .locations("classpath:db/migration")
                .target(version)
                .load()
                .migrate();
    }

    private void exec(String sql) throws SQLException {
        try (Statement s = db.createStatement()) {
            s.execute(sql);
        }
    }

    private List<String> column(String sql) throws SQLException {
        try (Statement s = db.createStatement(); ResultSet r = s.executeQuery(sql)) {
            List<String> values = new ArrayList<>();
            while (r.next()) {
                values.add(r.getString(1));
            }
            return values;
        }
    }

    private String one(String sql) throws SQLException {
        return column(sql).getFirst();
    }

    private void refused(String sql) {
        assertThrows(SQLException.class, () -> exec(sql), sql);
    }

    private String item(String name) throws SQLException {
        return one("SELECT id FROM whiteboard_item WHERE task_name = '" + name + "'");
    }

    private String shape() throws SQLException {
        return one("INSERT INTO whiteboard_shape (board_id, kind, x, y, width, height, color) "
                + "SELECT board_id, 'BOX', 0, 0, 100, 100, 'GRAY' FROM board WHERE name = 'a' RETURNING id");
    }

    private String arrow(String fromItem, String fromShape, String toItem, String toShape) {
        return "INSERT INTO whiteboard_arrow (board_id, from_item_id, from_shape_id, to_item_id, to_shape_id) "
                + "SELECT board_id, " + fromItem + ", " + fromShape + ", " + toItem + ", " + toShape
                + " FROM board WHERE name = 'a'";
    }

    @Test
    void existingTasksAreLaidOutInAGridPerBoard() throws Exception {
        assertEquals(List.of("t0 0,0", "t1 264,0", "t2 528,0", "t3 792,0", "t4 1056,0", "t5 0,120", "t6 264,120",
                        "other 0,0"),
                column("SELECT task_name || ' ' || x || ',' || y FROM whiteboard_item ORDER BY board_id, position"));
        // Nothing else about them changed.
        assertEquals("8", one("SELECT count(*) FROM whiteboard_item WHERE version = 0"));
    }

    @Test
    void theOldBackendCanStillAddATask() throws Exception {
        exec("INSERT INTO whiteboard_item (board_id, task_name, position) SELECT board_id, 'late', 1 FROM board "
                + "WHERE name = 'a'");
        assertEquals("0,0", one("SELECT x || ',' || y FROM whiteboard_item WHERE task_name = 'late'"));
        refused("UPDATE whiteboard_item SET x = NULL");
        refused("UPDATE whiteboard_item SET x = 100001");
        refused("UPDATE whiteboard_item SET y = -100001");
    }

    @Test
    void shapesAreChecked() throws Exception {
        String id = shape();
        assertEquals("|0", one("SELECT text || '|' || version FROM whiteboard_shape"));
        for (String change : List.of("kind = 'CIRCLE'", "color = 'RED'", "x = 100001", "y = -100001", "width = 39",
                "height = 4001", "text = repeat('x', 2001)", "text = NULL")) {
            refused("UPDATE whiteboard_shape SET " + change + " WHERE id = " + id);
        }
        exec("UPDATE whiteboard_shape SET text = repeat('é', 2000), width = 40, height = 4000, x = -100000");
    }

    @Test
    void anArrowJoinsTwoDifferentThingsOnce() throws Exception {
        String a = item("t0");
        String b = item("t1");
        String s = shape();
        refused(arrow("NULL", "NULL", b, "NULL"));
        refused(arrow(a, "NULL", "NULL", "NULL"));
        refused(arrow(a, s, b, "NULL"));
        refused(arrow(a, "NULL", b, s));
        refused(arrow(a, "NULL", a, "NULL"));
        refused(arrow("NULL", s, "NULL", s));
        refused(arrow("999999", "NULL", b, "NULL"));
        exec(arrow(a, "NULL", b, "NULL"));
        refused(arrow(a, "NULL", b, "NULL"));
        exec(arrow(a, "NULL", "NULL", s));
        refused(arrow(a, "NULL", "NULL", s));
        exec(arrow(b, "NULL", a, "NULL"));
    }

    @Test
    void anArrowGoesWithEitherEndAndEverythingGoesWithTheBoard() throws Exception {
        String a = item("t0");
        String b = item("t1");
        String s = shape();
        exec(arrow(a, "NULL", b, "NULL"));
        exec(arrow("NULL", s, a, "NULL"));
        exec(arrow(b, "NULL", "NULL", s));

        exec("DELETE FROM whiteboard_item WHERE id = " + a);
        assertEquals("1", one("SELECT count(*) FROM whiteboard_arrow"));
        exec("DELETE FROM whiteboard_shape WHERE id = " + s);
        assertEquals("0", one("SELECT count(*) FROM whiteboard_arrow"));

        String t = shape();
        exec(arrow(b, "NULL", "NULL", t));
        exec("DELETE FROM board WHERE name = 'a'");
        assertEquals("0", one("SELECT count(*) FROM whiteboard_shape"));
        assertEquals("0", one("SELECT count(*) FROM whiteboard_arrow"));
    }

    @Test
    void everyForeignKeyIsIndexed() throws Exception {
        assertEquals(List.of(), column("SELECT c.conrelid::regclass || '.' || a.attname FROM pg_constraint c "
                + "JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1] "
                + "WHERE c.contype = 'f' AND c.connamespace = '" + SCHEMA + "'::regnamespace "
                + "AND c.conrelid::regclass::text LIKE '%whiteboard%' "
                + "AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.conrelid "
                + "AND i.indkey[0] = a.attnum)"));
    }
}
