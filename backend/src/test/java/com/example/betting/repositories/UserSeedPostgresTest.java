package com.example.betting.repositories;
import com.example.betting.BettingApplication;

import java.sql.DriverManager;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.flywaydb.core.Flyway;

import static org.junit.jupiter.api.Assertions.assertEquals;

@EnabledIfEnvironmentVariable(named = "TEST_DATABASE_URL", matches = ".+")
class UserSeedPostgresTest {
    private final String schema = "seed_test_" + UUID.randomUUID().toString().replace("-", "");
    private final String url = System.getenv("TEST_DATABASE_URL");
    private final String user = System.getenv().getOrDefault("TEST_DATABASE_USER", "f1");
    private final String password = System.getenv().getOrDefault("TEST_DATABASE_PASSWORD", "f1");

    @BeforeEach
    void createSchema() throws Exception {
        try (var connection = DriverManager.getConnection(url, user, password);
             var statement = connection.createStatement()) {
            statement.execute("create schema " + schema);
        }
    }

    @AfterEach
    void dropSchema() throws Exception {
        try (var connection = DriverManager.getConnection(url, user, password);
             var statement = connection.createStatement()) {
            statement.execute("drop schema " + schema + " cascade");
        }
    }

    private ConfigurableApplicationContext startBackend() {
        String separator = url.contains("?") ? "&" : "?";
        return new SpringApplicationBuilder(BettingApplication.class).web(WebApplicationType.NONE).run(
                "--spring.datasource.url=" + url + separator + "currentSchema=" + schema,
                "--spring.datasource.username=" + user,
                "--spring.datasource.password=" + password,
                "--spring.flyway.default-schema=" + schema);
    }

    @Test
    void seedsBothUsersWithOneHundredEurosOnFirstStartup() {
        try (var app = startBackend()) {
            var db = app.getBean(JdbcTemplate.class);
            assertEquals(10000L, db.queryForObject("select balance_cents from betting_users where id=1", Long.class));
            assertEquals(10000L, db.queryForObject("select balance_cents from betting_users where id=2", Long.class));
        }
    }

    @Test
    void preservesBothBalancesAcrossBackendRestart() {
        try (var app = startBackend()) {
            var db = app.getBean(JdbcTemplate.class);
            db.update("update betting_users set balance_cents = 1234 where id = 1");
            db.update("update betting_users set balance_cents = 5678 where id = 2");
        }
        try (var app = startBackend()) {
            var db = app.getBean(JdbcTemplate.class);
            assertEquals(1234L, db.queryForObject("select balance_cents from betting_users where id=1", Long.class));
            assertEquals(5678L, db.queryForObject("select balance_cents from betting_users where id=2", Long.class));
            assertEquals(2, db.queryForObject("select count(*) from betting_users", Integer.class));
        }
    }

    @Test
    void upgradeDoesNotResetAnExistingSecondUser() throws Exception {
        String separator = url.contains("?") ? "&" : "?";
        String schemaUrl = url + separator + "currentSchema=" + schema;
        Flyway.configure().dataSource(schemaUrl, user, password).defaultSchema(schema).target("3").load().migrate();
        try (var connection = DriverManager.getConnection(schemaUrl, user, password);
             var statement = connection.createStatement()) {
            statement.execute("update betting_users set balance_cents = 1234 where id = 1");
            statement.execute("insert into betting_users (id,balance_cents) values (2,5678)");
        }
        try (var app = startBackend()) {
            var db = app.getBean(JdbcTemplate.class);
            assertEquals(1234L, db.queryForObject("select balance_cents from betting_users where id=1", Long.class));
            assertEquals(5678L, db.queryForObject("select balance_cents from betting_users where id=2", Long.class));
        }
    }

    @Test
    void upgradeAddsSecondUserWithoutResettingTheFirst() throws Exception {
        String separator = url.contains("?") ? "&" : "?";
        String schemaUrl = url + separator + "currentSchema=" + schema;
        Flyway.configure().dataSource(schemaUrl, user, password).defaultSchema(schema).target("3").load().migrate();
        try (var connection = DriverManager.getConnection(schemaUrl, user, password);
             var statement = connection.createStatement()) {
            statement.execute("update betting_users set balance_cents = 1234 where id = 1");
        }
        try (var app = startBackend()) {
            var db = app.getBean(JdbcTemplate.class);
            assertEquals(1234L, db.queryForObject("select balance_cents from betting_users where id=1", Long.class));
            assertEquals(10000L, db.queryForObject("select balance_cents from betting_users where id=2", Long.class));
        }
    }
}
