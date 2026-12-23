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

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/** V6 on a database that already has cards. Same throwaway-schema approach as {@link V2PerTeamRolesMigrationTest}. */
class V6WhiteboardMigrationTest {

    private static final String SCHEMA = "v6_migration_test";

    private Connection db;

    @BeforeEach
    void migrateAPopulatedDatabase() throws Exception {
        db = DriverManager.getConnection(url(), System.getenv("username"), System.getenv("pass"));
        exec("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
        migrateTo("5");
        exec("SET search_path TO " + SCHEMA);
        exec("INSERT INTO users (email, name, password) VALUES ('a@example.com', 'A', 'hash')");
        exec("INSERT INTO workspace (name) VALUES ('w')");
        exec("INSERT INTO team (name, count, workspace_id) SELECT 't', 0, workspace_id FROM workspace");
        exec("INSERT INTO board (name, workspace_id, team_id) SELECT 'b', workspace_id, team_id FROM team");
        exec("INSERT INTO colum (name, board_id) SELECT 'c', board_id FROM board");
        exec("INSERT INTO card (title, description, column_id) SELECT 'full', repeat('é', 255), column_id FROM colum");
        exec("INSERT INTO card (title, description, column_id) SELECT 'none', NULL, column_id FROM colum");
        migrateTo("6");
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

    private String one(String sql) throws SQLException {
        try (Statement s = db.createStatement(); ResultSet r = s.executeQuery(sql)) {
            r.next();
            return r.getString(1);
        }
    }

    @Test
    void existingDescriptionsAreKeptAndMayNowBeLonger() throws Exception {
        assertEquals("é".repeat(255), one("SELECT description FROM card WHERE title = 'full'"));
        assertEquals(null, one("SELECT description FROM card WHERE title = 'none'"));
        exec("UPDATE card SET description = repeat('é', 2000)");
        assertThrows(SQLException.class, () -> exec("UPDATE card SET description = repeat('x', 2001)"));
    }

    @Test
    void aCardHasAtMostOneTaskAndDeletingItLeavesTheTaskWaiting() throws Exception {
        String insert = "INSERT INTO whiteboard_item (board_id, task_name, card_id, position) "
                + "SELECT board_id, 't', (SELECT card_id FROM card WHERE title = 'full'), 1 FROM board";
        exec(insert);
        assertThrows(SQLException.class, () -> exec(insert));
        exec("DELETE FROM card WHERE title = 'full'");
        assertEquals("1", one("SELECT count(*) FROM whiteboard_item WHERE card_id IS NULL AND version = 0"));
    }
}
