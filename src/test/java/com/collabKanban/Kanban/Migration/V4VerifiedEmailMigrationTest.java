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
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** V4 on a database that already has users. Same throwaway-schema approach as {@link V2PerTeamRolesMigrationTest}. */
class V4VerifiedEmailMigrationTest {

    private static final String SCHEMA = "v4_migration_test";

    private Connection db;

    @BeforeEach
    void migrateAPopulatedDatabase() throws Exception {
        db = DriverManager.getConnection(url(), System.getenv("username"), System.getenv("pass"));
        exec("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
        migrateTo("3");
        exec("SET search_path TO " + SCHEMA);
        exec("INSERT INTO users (email, name, password) VALUES ('google@example.com', 'G', NULL)");
        exec("INSERT INTO users (email, name, password) VALUES ('password@example.com', 'P', 'hash')");
        migrateTo("4");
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

    private boolean verified(String email) throws SQLException {
        try (Statement s = db.createStatement();
             ResultSet r = s.executeQuery("SELECT email_verified, token_version FROM users WHERE email = '" + email + "'")) {
            assertTrue(r.next());
            // 0 is what tokens issued before the release count as: nobody is signed out.
            assertEquals(0, r.getInt("token_version"));
            return r.getBoolean("email_verified");
        }
    }

    @Test
    void googleAccountsAreVerifiedAndPasswordAccountsAreNot() throws Exception {
        assertTrue(verified("google@example.com"));
        assertFalse(verified("password@example.com"));
    }

    @Test
    void insertsThatDoNotKnowTheColumnsStillWork() throws Exception {
        exec("INSERT INTO users (email, name, password) VALUES ('old-instance@example.com', 'O', 'hash')");
        assertFalse(verified("old-instance@example.com"));
    }
}
