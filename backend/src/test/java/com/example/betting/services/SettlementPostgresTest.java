package com.example.betting.services;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@EnabledIfEnvironmentVariable(named = "TEST_DATABASE_URL", matches = ".+")
@SpringBootTest
@AutoConfigureMockMvc
class SettlementPostgresTest {
    private static final AtomicBoolean unavailable = new AtomicBoolean();
    private static final HttpServer upstream = startUpstream();
    @Autowired MockMvc http;
    @Autowired JdbcTemplate db;

    private static HttpServer startUpstream() {
        try {
            var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/api/sessions/", exchange -> {
                if (unavailable.get()) {
                    exchange.sendResponseHeaders(503, -1);
                    exchange.close();
                    return;
                }
                var id = exchange.getRequestURI().getPath().substring("/api/sessions/".length());
                if (id.startsWith("unknown-")) {
                    exchange.sendResponseHeaders(404, -1);
                    exchange.close();
                    return;
                }
                String endTime = id.startsWith("future-") ? "2999-01-01T00:00:00Z" : "2020-01-01T00:00:00Z";
                if (id.startsWith("malformed-")) endTime = "not-a-time";
                String participants = id.startsWith("no-number-") ? "[{\"name\":\"Alice\"}]" :
                        id.startsWith("no-participants-") ? "[]" :
                        "[{\"name\":\"Alice\",\"number\":11},{\"name\":\"Bob\",\"number\":22}]";
                byte[] body = """
                        {"data":{"id":"%s","endTime":"%s",
                        "participants":%s},"meta":{}}
                        """.formatted(id, endTime, participants).getBytes(StandardCharsets.UTF_8);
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
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("f1.service.base-url", () -> "http://127.0.0.1:" + upstream.getAddress().getPort());
        registry.add("spring.datasource.url", () -> System.getenv("TEST_DATABASE_URL"));
        registry.add("spring.datasource.username", () -> System.getenv().getOrDefault("TEST_DATABASE_USER", "f1"));
        registry.add("spring.datasource.password", () -> System.getenv().getOrDefault("TEST_DATABASE_PASSWORD", "f1"));
    }

    @AfterAll
    static void stopUpstream() { upstream.stop(0); }

    @Test
    void recordsAValidFinishedSessionOutcome() throws Exception {
        String event = UUID.randomUUID().toString();
        http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                .content("{\"data\":{\"winnerDriverId\":11}}"))
                .andExpect(status().is2xxSuccessful())
                .andExpect(jsonPath("$.data.winnerDriverId").value(11));
        assertEquals(11, db.queryForObject("select winning_driver_number from session_outcomes where event_id = ?",
                Integer.class, event));
    }

    @Test
    void settlesWinningAndLosingBetsAtomically() throws Exception {
        String event = UUID.randomUUID().toString();
        UUID winningQuote = UUID.randomUUID();
        UUID losingQuote = UUID.randomUUID();
        UUID winningBet = UUID.randomUUID();
        UUID losingBet = UUID.randomUUID();
        db.update("update betting_users set balance_cents = 9000 where id = 1");
        db.update("insert into betting_users (id,balance_cents) values (2,9500) on conflict (id) do update set balance_cents=9500");
        db.update("insert into event_betting_state(event_id) values (?)", event);
        db.update("insert into market_quotes values (?,?,?,?)", winningQuote, event, 11, 3);
        db.update("insert into market_quotes values (?,?,?,?)", losingQuote, event, 22, 2);
        db.update("insert into bets values (?,?,?,?,?,?,?,?)", winningBet, 1, event, 11, winningQuote, 1000, 3, "pending");
        db.update("insert into bets values (?,?,?,?,?,?,?,?)", losingBet, 2, event, 22, losingQuote, 500, 2, "pending");
        http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                .content("{\"data\":{\"winnerDriverId\":11}}")).andExpect(status().is2xxSuccessful());
        assertEquals("won", db.queryForObject("select status from bets where id = ?", String.class, winningBet));
        assertEquals("lost", db.queryForObject("select status from bets where id = ?", String.class, losingBet));
        assertEquals(12000L, db.queryForObject("select balance_cents from betting_users where id = 1", Long.class));
        assertEquals(9500L, db.queryForObject("select balance_cents from betting_users where id = 2", Long.class));
    }

    @Test
    void retriesAnExistingOutcomeWhenUpstreamIsUnavailable() throws Exception {
        String event = UUID.randomUUID().toString();
        db.update("insert into session_outcomes (event_id,winning_driver_number) values (?,?)", event, 11);
        unavailable.set(true);
        try {
            http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                    .content("{\"data\":{\"winnerDriverId\":11}}"))
                    .andExpect(status().is2xxSuccessful())
                    .andExpect(jsonPath("$.data.winnerDriverId").value(11));
        } finally {
            unavailable.set(false);
        }
    }

    @Test
    void rejectsUnfinishedEventsWithoutAnOutcome() throws Exception {
        String event = "future-" + UUID.randomUUID();
        http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                .content("{\"data\":{\"winnerDriverId\":11}}")).andExpect(status().is4xxClientError());
        assertEquals(0, db.queryForObject("select count(*) from session_outcomes where event_id=?", Integer.class, event));
    }

    @Test
    void rejectsNonparticipantsWithoutAnOutcome() throws Exception {
        String event = UUID.randomUUID().toString();
        http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                .content("{\"data\":{\"winnerDriverId\":99}}")).andExpect(status().is4xxClientError());
        assertEquals(0, db.queryForObject("select count(*) from session_outcomes where event_id=?", Integer.class, event));
    }

    @Test
    void rejectsAWinnerForASessionWithNoParticipants() throws Exception {
        String event = "no-participants-" + UUID.randomUUID();
        http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                .content("{\"data\":{\"winnerDriverId\":11}}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.status").value(400));
        assertEquals(0, db.queryForObject("select count(*) from session_outcomes where event_id=?", Integer.class, event));
    }

    @Test
    void rejectsMissingWinnerInTheErrorEnvelope() throws Exception {
        http.perform(post("/api/events/{id}/outcome", UUID.randomUUID().toString()).contentType("application/json")
                .content("{\"data\":{}}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.status").value(400))
                .andExpect(jsonPath("$.error.details").isMap());
    }

    @Test
    void rejectsFractionalDriverNumbers() throws Exception {
        String event = UUID.randomUUID().toString();
        http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                .content("{\"data\":{\"winnerDriverId\":11.5}}")).andExpect(status().isBadRequest());
        assertEquals(0, db.queryForObject("select count(*) from session_outcomes where event_id=?", Integer.class, event));
    }

    @Test
    void rejectsAConflictingWinnerEvenWhenUpstreamIsUnavailable() throws Exception {
        String event = UUID.randomUUID().toString();
        db.update("insert into session_outcomes (event_id,winning_driver_number) values (?,?)", event, 11);
        unavailable.set(true);
        try {
            http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                    .content("{\"data\":{\"winnerDriverId\":22}}"))
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.error.status").value(409));
            assertEquals(11, db.queryForObject("select winning_driver_number from session_outcomes where event_id=?",
                    Integer.class, event));
        } finally {
            unavailable.set(false);
        }
    }

    @Test
    void rejectsUnknownSessionsWithoutAnOutcome() throws Exception {
        String event = "unknown-" + UUID.randomUUID();
        http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                .content("{\"data\":{\"winnerDriverId\":11}}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.status").value(404));
        assertEquals(0, db.queryForObject("select count(*) from session_outcomes where event_id=?", Integer.class, event));
    }

    @Test
    void reportsUpstreamFailureWithoutAnOutcome() throws Exception {
        String event = UUID.randomUUID().toString();
        unavailable.set(true);
        try {
            http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                    .content("{\"data\":{\"winnerDriverId\":11}}"))
                    .andExpect(status().isBadGateway())
                    .andExpect(jsonPath("$.error.status").value(502));
            assertEquals(0, db.queryForObject("select count(*) from session_outcomes where event_id=?", Integer.class, event));
        } finally {
            unavailable.set(false);
        }
    }

    @Test
    void reportsInvalidUpstreamSessionData() throws Exception {
        String event = "malformed-" + UUID.randomUUID();
        http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                .content("{\"data\":{\"winnerDriverId\":11}}"))
                .andExpect(status().isBadGateway());
        assertEquals(0, db.queryForObject("select count(*) from session_outcomes where event_id=?", Integer.class, event));
    }

    @Test
    void doesNotTreatAMissingUpstreamDriverNumberAsZero() throws Exception {
        String event = "no-number-" + UUID.randomUUID();
        http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                .content("{\"data\":{\"winnerDriverId\":0}}"))
                .andExpect(status().isBadGateway());
        assertEquals(0, db.queryForObject("select count(*) from session_outcomes where event_id=?", Integer.class, event));
    }

    @Test
    void concurrentIdenticalOutcomesPayExactlyOnce() throws Exception {
        String event = UUID.randomUUID().toString();
        UUID quote = UUID.randomUUID(), bet = UUID.randomUUID();
        db.update("update betting_users set balance_cents = 9000 where id = 1");
        db.update("insert into event_betting_state(event_id) values (?)", event);
        db.update("insert into market_quotes values (?,?,?,?)", quote, event, 11, 3);
        db.update("insert into bets values (?,?,?,?,?,?,?,?)", bet, 1, event, 11, quote, 1000, 3, "pending");
        var latch = new CountDownLatch(1);
        var executor = Executors.newFixedThreadPool(2);
        try {
            var first = executor.submit(() -> submitConcurrent(latch, event));
            var second = executor.submit(() -> submitConcurrent(latch, event));
            latch.countDown();
            assertEquals(200, first.get(10, TimeUnit.SECONDS));
            assertEquals(200, second.get(10, TimeUnit.SECONDS));
        } finally {
            executor.shutdownNow();
        }
        assertEquals(12000L, db.queryForObject("select balance_cents from betting_users where id = 1", Long.class));
        assertEquals("won", db.queryForObject("select status from bets where id = ?", String.class, bet));
    }

    @Test
    void serializesBetAgainstSettlement() throws Exception {
        String event = UUID.randomUUID().toString();
        UUID quote = UUID.randomUUID();
        db.update("update betting_users set balance_cents = 10000 where id = 1");
        db.update("insert into market_quotes values (?,?,?,?)", quote, event, 11, 3);
        var latch = new CountDownLatch(1);
        var executor = Executors.newFixedThreadPool(2);
        try {
            var outcome = executor.submit(() -> submitConcurrent(latch, event));
            var bet = executor.submit(() -> {
                latch.await();
                return http.perform(post("/api/bets").contentType("application/json").content("""
                        {"data":{"userId":1,"eventId":"%s","driverId":11,"stake":10,"quoteId":"%s"}}
                        """.formatted(event, quote))).andReturn().getResponse().getStatus();
            });
            latch.countDown();
            assertEquals(200, outcome.get(10, TimeUnit.SECONDS));
            int betStatus = bet.get(10, TimeUnit.SECONDS);
            assertEquals(betStatus == 200 ? 12000L : 10000L,
                    db.queryForObject("select balance_cents from betting_users where id = 1", Long.class));
            assertEquals(0, db.queryForObject("select count(*) from bets where event_id=? and status='pending'", Integer.class, event));
            assertEquals(betStatus == 200 ? 1 : 0,
                    db.queryForObject("select count(*) from bets where event_id=? and status='won'", Integer.class, event));
            if (betStatus != 200) assertEquals(400, betStatus);
        } finally {
            executor.shutdownNow();
        }
    }

    private int submitConcurrent(CountDownLatch latch, String event) throws Exception {
        latch.await();
        return http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                .content("{\"data\":{\"winnerDriverId\":11}}")).andReturn().getResponse().getStatus();
    }

    @Test
    void rollsBackOutcomeAndCreditsWhenBetUpdateFails() throws Exception {
        String event = UUID.randomUUID().toString();
        UUID quote = UUID.randomUUID(), bet = UUID.randomUUID();
        db.update("update betting_users set balance_cents = 9000 where id = 1");
        db.update("insert into event_betting_state(event_id) values (?)", event);
        db.update("insert into market_quotes values (?,?,?,?)", quote, event, 11, 3);
        db.update("insert into bets values (?,?,?,?,?,?,?,?)", bet, 1, event, 11, quote, 1000, 3, "pending");
        db.execute("""
                CREATE FUNCTION test_reject_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN RAISE EXCEPTION 'injected update failure'; END $$
                """);
        db.execute("CREATE TRIGGER test_reject_settlement BEFORE UPDATE ON bets FOR EACH ROW EXECUTE FUNCTION test_reject_settlement()");
        try {
            http.perform(post("/api/events/{id}/outcome", event).contentType("application/json")
                    .content("{\"data\":{\"winnerDriverId\":11}}"))
                    .andExpect(status().isInternalServerError())
                    .andExpect(jsonPath("$.error.status").value(500));
            assertEquals(9000L, db.queryForObject("select balance_cents from betting_users where id = 1", Long.class));
            assertEquals("pending", db.queryForObject("select status from bets where id = ?", String.class, bet));
            assertEquals(0, db.queryForObject("select count(*) from session_outcomes where event_id=?", Integer.class, event));
        } finally {
            db.execute("DROP TRIGGER test_reject_settlement ON bets");
            db.execute("DROP FUNCTION test_reject_settlement()");
        }
    }
}
