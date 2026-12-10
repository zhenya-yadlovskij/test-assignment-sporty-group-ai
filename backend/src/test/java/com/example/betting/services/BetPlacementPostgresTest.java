package com.example.betting.services;

import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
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
class BetPlacementPostgresTest {
    @Autowired MockMvc http;
    @Autowired JdbcTemplate db;

    @BeforeEach
    void resetUser() {
        db.update("update betting_users set balance_cents = 10000 where id = 1");
    }

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", () -> System.getenv("TEST_DATABASE_URL"));
        registry.add("spring.datasource.username", () -> System.getenv().getOrDefault("TEST_DATABASE_USER", "f1"));
        registry.add("spring.datasource.password", () -> System.getenv().getOrDefault("TEST_DATABASE_PASSWORD", "f1"));
    }

    @Test
    void acceptsAnEarlierQuoteAndPersistsTheDebit() throws Exception {
        UUID quote = UUID.randomUUID();
        String event = "bet-" + quote;
        db.update("insert into market_quotes (id,event_id,driver_number,odds) values (?,?,?,?)", quote, event, 11, 3);
        http.perform(post("/api/bets").contentType("application/json").content("""
                {"data":{"userId":1,"eventId":"%s","driverId":11,"stake":1,"quoteId":"%s"}}
                """.formatted(event, quote)))
                .andExpect(status().is2xxSuccessful())
                .andExpect(jsonPath("$.data.userId").value(1))
                .andExpect(jsonPath("$.data.eventId").value(event))
                .andExpect(jsonPath("$.data.driverId").value(11))
                .andExpect(jsonPath("$.data.quoteId").value(quote.toString()))
                .andExpect(jsonPath("$.data.odds").value(3));
        assertEquals(1, db.queryForObject("select count(*) from bets where quote_id = ? and stake_cents = 100 and odds = 3", Integer.class, quote));
        assertEquals(9900L, db.queryForObject("select balance_cents from betting_users where id = 1", Long.class));
    }

    @Test
    void rejectsAQuoteForAnotherDriverWithoutDebiting() throws Exception {
        UUID quote = UUID.randomUUID();
        String event = "bet-" + quote;
        db.update("insert into market_quotes (id,event_id,driver_number,odds) values (?,?,?,?)", quote, event, 11, 3);
        http.perform(post("/api/bets").contentType("application/json").content("""
                {"data":{"userId":1,"eventId":"%s","driverId":22,"stake":1,"quoteId":"%s"}}
                """.formatted(event, quote)))
                .andExpect(status().is4xxClientError())
                .andExpect(jsonPath("$.error.status").isNumber());
        assertEquals(10000L, db.queryForObject("select balance_cents from betting_users where id = 1", Long.class));
        assertEquals(0, db.queryForObject("select count(*) from bets where quote_id = ?", Integer.class, quote));
    }

    @Test
    void rejectsBetsOnAnAlreadySettledEvent() throws Exception {
        UUID quote = UUID.randomUUID();
        String event = "bet-" + quote;
        db.update("insert into market_quotes (id,event_id,driver_number,odds) values (?,?,?,?)", quote, event, 11, 3);
        db.update("insert into session_outcomes (event_id,winning_driver_number) values (?,?)", event, 11);
        http.perform(post("/api/bets").contentType("application/json").content("""
                {"data":{"userId":1,"eventId":"%s","driverId":11,"stake":1,"quoteId":"%s"}}
                """.formatted(event, quote))).andExpect(status().is4xxClientError());
        assertEquals(10000L, db.queryForObject("select balance_cents from betting_users where id = 1", Long.class));
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "-1", "1.001", "100.01"})
    void rejectsInvalidStakesWithoutDebiting(String stake) throws Exception {
        UUID quote = UUID.randomUUID();
        String event = "bet-" + quote;
        db.update("insert into market_quotes (id,event_id,driver_number,odds) values (?,?,?,?)", quote, event, 11, 3);
        http.perform(post("/api/bets").contentType("application/json").content("""
                {"data":{"userId":1,"eventId":"%s","driverId":11,"stake":%s,"quoteId":"%s"}}
                """.formatted(event, stake, quote))).andExpect(status().is4xxClientError());
        assertEquals(10000L, db.queryForObject("select balance_cents from betting_users where id = 1", Long.class));
    }

    @Test
    void rejectsUnknownUsersWithoutCreatingABet() throws Exception {
        UUID quote = UUID.randomUUID();
        String event = "bet-" + quote;
        db.update("insert into market_quotes (id,event_id,driver_number,odds) values (?,?,?,?)", quote, event, 11, 3);
        http.perform(post("/api/bets").contentType("application/json").content("""
                {"data":{"userId":999,"eventId":"%s","driverId":11,"stake":1,"quoteId":"%s"}}
                """.formatted(event, quote)))
                .andExpect(status().is4xxClientError())
                .andExpect(jsonPath("$.error.message").isString());
        assertEquals(0, db.queryForObject("select count(*) from bets where quote_id = ?", Integer.class, quote));
    }

    @Test
    void rejectsMissingBetFields() throws Exception {
        http.perform(post("/api/bets").contentType("application/json").content("{}"))
                .andExpect(status().is4xxClientError())
                .andExpect(jsonPath("$.error.name").isString());
    }

    @Test
    void returnsTheErrorEnvelopeForMalformedBetFields() throws Exception {
        http.perform(post("/api/bets").contentType("application/json").content("{\"data\":{\"quoteId\":\"bad-uuid\"}}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.status").value(400))
                .andExpect(jsonPath("$.error.name").isString())
                .andExpect(jsonPath("$.error.message").isString())
                .andExpect(jsonPath("$.error.details").isMap());
    }

    @Test
    void serializesConcurrentBetsForTheSameUserAcrossEvents() throws Exception {
        UUID firstQuote = UUID.randomUUID();
        UUID secondQuote = UUID.randomUUID();
        String firstEvent = "bet-" + firstQuote;
        String secondEvent = "bet-" + secondQuote;
        db.update("insert into market_quotes (id,event_id,driver_number,odds) values (?,?,?,?)", firstQuote, firstEvent, 11, 3);
        db.update("insert into market_quotes (id,event_id,driver_number,odds) values (?,?,?,?)", secondQuote, secondEvent, 11, 3);
        var start = new CountDownLatch(1);
        var executor = Executors.newFixedThreadPool(2);
        try {
            var first = executor.submit(() -> concurrentBet(start, firstEvent, firstQuote));
            var second = executor.submit(() -> concurrentBet(start, secondEvent, secondQuote));
            start.countDown();
            int one = first.get(10, TimeUnit.SECONDS);
            int two = second.get(10, TimeUnit.SECONDS);
            assertEquals(1, (one == 200 ? 1 : 0) + (two == 200 ? 1 : 0));
            assertEquals(3000L, db.queryForObject("select balance_cents from betting_users where id = 1", Long.class));
        } finally {
            executor.shutdownNow();
        }
    }

    @Test
    void rollsBackTheDebitIfBetInsertionFails() throws Exception {
        UUID quote = UUID.randomUUID();
        String event = "bet-" + quote;
        db.update("insert into market_quotes (id,event_id,driver_number,odds) values (?,?,?,?)", quote, event, 11, 3);
        db.execute("""
                CREATE FUNCTION test_reject_bet() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN RAISE EXCEPTION 'injected insert failure'; END $$
                """);
        db.execute("CREATE TRIGGER test_reject_bet BEFORE INSERT ON bets FOR EACH ROW EXECUTE FUNCTION test_reject_bet()");
        try {
            http.perform(post("/api/bets").contentType("application/json").content("""
                    {"data":{"userId":1,"eventId":"%s","driverId":11,"stake":1,"quoteId":"%s"}}
                    """.formatted(event, quote)))
                    .andExpect(status().isInternalServerError())
                    .andExpect(jsonPath("$.error.status").value(500));
            assertEquals(10000L, db.queryForObject("select balance_cents from betting_users where id = 1", Long.class));
            assertEquals(0, db.queryForObject("select count(*) from bets where quote_id = ?", Integer.class, quote));
        } finally {
            db.execute("DROP TRIGGER test_reject_bet ON bets");
            db.execute("DROP FUNCTION test_reject_bet()");
        }
    }

    private int concurrentBet(CountDownLatch start, String event, UUID quote) throws Exception {
        start.await();
        return http.perform(post("/api/bets").contentType("application/json").content("""
                {"data":{"userId":1,"eventId":"%s","driverId":11,"stake":70,"quoteId":"%s"}}
                """.formatted(event, quote))).andReturn().getResponse().getStatus();
    }
}
