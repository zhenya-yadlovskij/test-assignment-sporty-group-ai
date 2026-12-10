package com.example.betting.services;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.sql.DriverManager;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@EnabledIfEnvironmentVariable(named = "TEST_DATABASE_URL", matches = ".+")
@SpringBootTest
@AutoConfigureMockMvc
class BetSettlementSafetyPostgresTest {
    private static final String SCHEMA = "safety_" + UUID.randomUUID().toString().replace("-", "");
    private static final AtomicLong USER_IDS = new AtomicLong(10000);
    private static final HttpServer UPSTREAM = startUpstream();
    @Autowired MockMvc http;
    @Autowired JdbcTemplate db;
    private String event;
    private long userId;

    private static String baseUrl() { return System.getenv("TEST_DATABASE_URL"); }
    private static String username() { return System.getenv().getOrDefault("TEST_DATABASE_USER", "f1"); }
    private static String password() { return System.getenv().getOrDefault("TEST_DATABASE_PASSWORD", "f1"); }
    private static String schemaUrl() {
        return baseUrl() + (baseUrl().contains("?") ? "&" : "?") + "currentSchema=" + SCHEMA;
    }

    private static HttpServer startUpstream() {
        try {
            var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/api/sessions/", exchange -> {
                var id = exchange.getRequestURI().getPath().substring("/api/sessions/".length());
                String endTime = id.startsWith("future-") ? "2999-01-01T00:00:00Z" : "2020-01-01T00:00:00Z";
                byte[] body = """
                        {"data":{"id":"%s","endTime":"%s",
                        "participants":[{"name":"Alice","number":11},{"name":"Bob","number":22}]},"meta":{}}
                        """.formatted(id, endTime).getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, body.length);
                try (var output = exchange.getResponseBody()) { output.write(body); }
            });
            server.start();
            return server;
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) throws Exception {
        try (var connection = DriverManager.getConnection(baseUrl(), username(), password());
             var statement = connection.createStatement()) {
            statement.execute("create schema " + SCHEMA);
        }
        registry.add("spring.datasource.url", BetSettlementSafetyPostgresTest::schemaUrl);
        registry.add("spring.datasource.username", BetSettlementSafetyPostgresTest::username);
        registry.add("spring.datasource.password", BetSettlementSafetyPostgresTest::password);
        registry.add("spring.flyway.default-schema", () -> SCHEMA);
        registry.add("f1.service.base-url", () -> "http://127.0.0.1:" + UPSTREAM.getAddress().getPort());
    }

    @AfterAll
    static void cleanup() throws Exception {
        UPSTREAM.stop(0);
        try (var connection = DriverManager.getConnection(baseUrl(), username(), password());
             var statement = connection.createStatement()) {
            statement.execute("drop schema " + SCHEMA + " cascade");
        }
    }

    @BeforeEach
    void isolatedUserAndEvent() {
        event = UUID.randomUUID().toString();
        userId = USER_IDS.incrementAndGet();
        db.update("insert into betting_users(id,balance_cents) values (?,10000)", userId);
    }

    private UUID quote(String quotedEvent) {
        UUID id = UUID.randomUUID();
        db.update("insert into market_quotes(id,event_id,driver_number,odds) values (?,?,11,3)", id, quotedEvent);
        return id;
    }

    private UUID pendingBet(String betEvent) {
        UUID quote = quote(betEvent), bet = UUID.randomUUID();
        db.update("insert into event_betting_state(event_id) values (?) on conflict do nothing", betEvent);
        db.update("update betting_users set balance_cents=9000 where id=?", userId);
        db.update("insert into bets values (?,?,?,?,?,?,?,?)", bet, userId, betEvent, 11, quote, 1000, 3, "pending");
        return bet;
    }

    private void assertPendingAndUnchanged(String betEvent, UUID bet) {
        assertEquals(9000L, db.queryForObject("select balance_cents from betting_users where id=?", Long.class, userId));
        assertEquals("pending", db.queryForObject("select status from bets where id=?", String.class, bet));
        assertEquals(0, db.queryForObject("select count(*) from session_outcomes where event_id=?", Integer.class, betEvent));
        assertEquals(1, db.queryForObject("select count(*) from bets where event_id=?", Integer.class, betEvent));
    }

    @Test
    void rejectsUnfinishedEventEvenForAParticipatingWinner() throws Exception {
        event = "future-" + event;
        UUID existing = pendingBet(event);
        http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                .content("{\"data\":{\"winnerDriverId\":11}}"))
                .andExpect(status().isBadRequest());
        assertPendingAndUnchanged(event, existing);
    }

    @Test
    void rejectsNonparticipantEvenForAFinishedEvent() throws Exception {
        UUID existing = pendingBet(event);
        http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                .content("{\"data\":{\"winnerDriverId\":99}}"))
                .andExpect(status().isBadRequest());
        assertPendingAndUnchanged(event, existing);
    }

    @Test
    void rejectsAQuoteForAnotherSessionWithoutMutatingBettingState() throws Exception {
        String otherEvent = "other-" + event;
        UUID otherQuote = quote(otherEvent);
        quote(event);
        http.perform(post("/api/bets").contentType("application/json").content("""
                {"data":{"userId":%d,"eventId":"%s","driverId":11,"stake":10,"quoteId":"%s"}}
                """.formatted(userId, event, otherQuote))).andExpect(status().isBadRequest());
        assertEquals(10000L, db.queryForObject("select balance_cents from betting_users where id=?", Long.class, userId));
        assertEquals(0, db.queryForObject("select count(*) from bets where user_id=?", Integer.class, userId));
        assertEquals(0, db.queryForObject("select count(*) from event_betting_state where event_id=?", Integer.class, event));
    }

    @Test
    void rejectsInsufficientFundsForAnOtherwiseValidQuote() throws Exception {
        UUID valid = quote(event);
        http.perform(post("/api/bets").contentType("application/json").content("""
                {"data":{"userId":%d,"eventId":"%s","driverId":11,"stake":100.01,"quoteId":"%s"}}
                """.formatted(userId, event, valid))).andExpect(status().isBadRequest());
        assertEquals(10000L, db.queryForObject("select balance_cents from betting_users where id=?", Long.class, userId));
        assertEquals(0, db.queryForObject("select count(*) from bets where user_id=?", Integer.class, userId));
        assertEquals(0, db.queryForObject("select count(*) from event_betting_state where event_id=?", Integer.class, event));
    }

    @Test
    void settlesABetThatAcquiredTheEventLockFirst() throws Exception {
        verifyContendedRace(true);
    }

    @Test
    void rejectsABetWhenSettlementAcquiredTheEventLockFirst() throws Exception {
        verifyContendedRace(false);
    }

    private void verifyContendedRace(boolean betFirst) throws Exception {
        UUID existing = pendingBet(event);
        UUID newQuote = quote(event);
        var executor = Executors.newFixedThreadPool(2);
        try (var blocker = DriverManager.getConnection(schemaUrl(), username(), password())) {
            blocker.setAutoCommit(false);
            int blockerPid;
            try (var statement = blocker.createStatement();
                 var result = statement.executeQuery("select pg_backend_pid()")) {
                result.next();
                blockerPid = result.getInt(1);
            }
            try (var statement = blocker.prepareStatement("select id from betting_users where id=? for update")) {
                statement.setLong(1, userId);
                statement.executeQuery().close();
            }

            var startFirst = new CountDownLatch(1);
            var first = executor.submit(() -> {
                startFirst.await();
                return betFirst ? submitBet(newQuote) : submitOutcome();
            });
            startFirst.countDown();
            int firstPid = awaitBlockedBy(blockerPid);

            var startSecond = new CountDownLatch(1);
            var second = executor.submit(() -> {
                startSecond.await();
                return betFirst ? submitOutcome() : submitBet(newQuote);
            });
            startSecond.countDown();
            awaitBlockedBy(firstPid);
            assertFalse(first.isDone(), "First request must be blocked by the user lock");
            assertFalse(second.isDone(), "Second request must be blocked by the event lock");

            blocker.commit();
            assertEquals(200, first.get(10, TimeUnit.SECONDS));
            assertEquals(betFirst ? 200 : 400, second.get(10, TimeUnit.SECONDS));
        } finally {
            executor.shutdownNow();
        }

        assertEquals(1, db.queryForObject("select count(*) from session_outcomes where event_id=? and winning_driver_number=11",
                Integer.class, event));
        assertEquals("won", db.queryForObject("select status from bets where id=?", String.class, existing));
        assertEquals(0, db.queryForObject("select count(*) from bets where event_id=? and status='pending'", Integer.class, event));
        assertEquals(betFirst ? 2 : 1,
                db.queryForObject("select count(*) from bets where event_id=? and status='won'", Integer.class, event));
        assertEquals(betFirst ? 14000L : 12000L,
                db.queryForObject("select balance_cents from betting_users where id=?", Long.class, userId));
    }

    private int awaitBlockedBy(int blockingPid) throws Exception {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        while (System.nanoTime() < deadline) {
            var waiting = db.queryForList("""
                    select pid from pg_stat_activity
                    where datname=current_database() and wait_event_type='Lock'
                      and ? = any(pg_blocking_pids(pid))
                    """, Integer.class, blockingPid);
            if (!waiting.isEmpty()) return waiting.get(0);
            Thread.sleep(25);
        }
        fail("No PostgreSQL session blocked by PID " + blockingPid);
        return -1;
    }

    private int submitBet(UUID quote) throws Exception {
        return http.perform(post("/api/bets").contentType("application/json").content("""
                {"data":{"userId":%d,"eventId":"%s","driverId":11,"stake":10,"quoteId":"%s"}}
                """.formatted(userId, event, quote))).andReturn().getResponse().getStatus();
    }

    private int submitOutcome() throws Exception {
        return http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                .content("{\"data\":{\"winnerDriverId\":11}}")).andReturn().getResponse().getStatus();
    }
}
