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

/** V8 on a board that already has cards. Same throwaway-schema approach as {@link V2PerTeamRolesMigrationTest}. */
class V8CardAndColumnIndexesMigrationTest {

    private static final String SCHEMA = "v8_migration_test";

    private Connection db;

    @BeforeEach
    void migrateToV7WithACard() throws Exception {
        db = DriverManager.getConnection(url(), System.getenv("username"), System.getenv("pass"));
        exec("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
        migrateTo("7");
        exec("SET search_path TO " + SCHEMA);
        exec("INSERT INTO workspace (name) VALUES ('w')");
        exec("INSERT INTO team (name, count, workspace_id) SELECT 't', 0, workspace_id FROM workspace");
        exec("INSERT INTO board (name, workspace_id, team_id) SELECT 'a', workspace_id, team_id FROM team");
        exec("INSERT INTO colum (name, board_id) SELECT 'todo', board_id FROM board");
        exec("INSERT INTO card (title, column_id, version) SELECT 'c', column_id, 0 FROM colum");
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

    /** The table and first column of every index that is not a primary key, on card and colum. */
    private List<String> indexed() throws SQLException {
        return column("SELECT i.indrelid::regclass || '.' || a.attname FROM pg_index i "
                + "JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0] "
                + "WHERE i.indrelid IN ('" + SCHEMA + ".card'::regclass, '" + SCHEMA + ".colum'::regclass) "
                + "AND NOT i.indisprimary ORDER BY 1");
    }

    @Test
    void cardsAreIndexedByColumnAndColumnsByBoard() throws Exception {
        assertEquals(List.of(), indexed());

        migrateTo("8");

        assertEquals(List.of("card.column_id", "colum.board_id"), indexed());
        assertEquals(List.of("c"), column("SELECT title FROM card"));
    }

    @Test
    void anIndexAlreadyAddedByHandDoesNotStopTheRelease() throws Exception {
        exec("CREATE INDEX card_column_idx ON card (column_id)");

        migrateTo("8");

        assertEquals(List.of("card.column_id", "colum.board_id"), indexed());
    }
}
