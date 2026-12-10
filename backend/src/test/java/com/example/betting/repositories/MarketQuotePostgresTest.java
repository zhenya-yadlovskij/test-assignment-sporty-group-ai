package com.example.betting.repositories;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.IntSupplier;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;

@EnabledIfEnvironmentVariable(named = "TEST_DATABASE_URL", matches = ".+")
@SpringBootTest
@AutoConfigureMockMvc
@Import(MarketQuotePostgresTest.ControlledOdds.class)
class MarketQuotePostgresTest {
    private static final AtomicInteger controlledOddsCalls = new AtomicInteger();

    @TestConfiguration
    static class ControlledOdds {
        @Bean
        @Primary
        IntSupplier controlledOdds() {
            return () -> {
                controlledOddsCalls.incrementAndGet();
                return 3;
            };
        }
    }
    private static final HttpServer upstream = startUpstream();

    @Autowired MockMvc http;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate database;

    private static HttpServer startUpstream() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/api/sessions", exchange -> {
                byte[] body = """
                        {"data":[{"id":"quote-event","endTime":"2024-01-01T12:00:00Z",
                          "participants":[{"name":"Test Driver","number":17}]}],
                         "meta":{"pagination":{"page":1,"pageSize":25,"pageCount":1,"total":1}}}
                        """.getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, body.length);
                try (var output = exchange.getResponseBody()) {
                    output.write(body);
                }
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
    static void stopUpstream() {
        upstream.stop(0);
    }

    @Test
    void persistsEachOfferedQuoteWithItsEventDriverAndOdds() throws Exception {
        JsonNode first = offer();
        JsonNode second = offer();
        assertNotEquals(first.path("quoteId").asText(), second.path("quoteId").asText());
        for (JsonNode offer : new JsonNode[]{first, second}) {
            assertTrue(offer.path("quoteId").isTextual());
            assertTrue(offer.path("odds").isIntegralNumber());
            int odds = offer.path("odds").asInt();
            assertTrue(odds >= 2 && odds <= 4);
            var stored = database.queryForMap(
                    "select event_id, driver_number, odds from market_quotes where id = ?",
                    UUID.fromString(offer.path("quoteId").asText()));
            assertEquals("quote-event", stored.get("event_id"));
            assertEquals(17, stored.get("driver_number"));
            assertEquals(odds, stored.get("odds"));
        }
    }

    @Test
    void issuesQuotesUsingTheInjectedOddsSource() throws Exception {
        int before = controlledOddsCalls.get();
        JsonNode quote = offer();
        assertEquals(before + 1, controlledOddsCalls.get());
        assertEquals(3, quote.path("odds").asInt());
        assertEquals(3, database.queryForObject("select odds from market_quotes where id = ?",
                Integer.class, UUID.fromString(quote.path("quoteId").asText())));
    }

    @Test
    void reportsAnEventWithoutAnOutcomeAsUnsettled() throws Exception {
        database.update("delete from session_outcomes where event_id in (?, ?)", "quote-event", "other-event");
        database.update("insert into session_outcomes (event_id, winning_driver_number) values (?, ?)", "other-event", 17);
        try {
            http.perform(get("/api/events"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data[0].settled").value(false));
        } finally {
            database.update("delete from session_outcomes where event_id = ?", "other-event");
        }
    }

    @Test
    void reportsAnEventWithAnOutcomeAsSettled() throws Exception {
        database.update("delete from session_outcomes where event_id = ?", "quote-event");
        database.update("insert into session_outcomes (event_id, winning_driver_number) values (?, ?)", "quote-event", 17);
        try {
            http.perform(get("/api/events"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data[0].settled").value(true));
        } finally {
            database.update("delete from session_outcomes where event_id = ?", "quote-event");
        }
    }

    private JsonNode offer() throws Exception {
        var result = http.perform(get("/api/events")).andExpect(status().isOk()).andReturn();
        return json.readTree(result.getResponse().getContentAsString()).path("data").get(0).path("market").get(0);
    }
}
