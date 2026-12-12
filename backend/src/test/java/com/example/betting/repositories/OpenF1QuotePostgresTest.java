package com.example.betting.repositories;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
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

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@EnabledIfEnvironmentVariable(named = "TEST_DATABASE_URL", matches = ".+")
@SpringBootTest(properties = "f1.source=openf1")
@AutoConfigureMockMvc
@Import(OpenF1QuotePostgresTest.ControlledOdds.class)
class OpenF1QuotePostgresTest {
    private static final AtomicInteger oddsCalls = new AtomicInteger();
    private static final HttpServer upstream = startUpstream();

    @TestConfiguration
    static class ControlledOdds {
        @Bean
        @Primary
        IntSupplier controlledOdds() {
            return () -> {
                oddsCalls.incrementAndGet();
                return 3;
            };
        }
    }

    @Autowired MockMvc http;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate database;

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("f1.openf1.base-url", () -> "http://127.0.0.1:" + upstream.getAddress().getPort());
        registry.add("spring.datasource.url", () -> System.getenv("TEST_DATABASE_URL"));
        registry.add("spring.datasource.username", () -> System.getenv().getOrDefault("TEST_DATABASE_USER", "f1"));
        registry.add("spring.datasource.password", () -> System.getenv().getOrDefault("TEST_DATABASE_PASSWORD", "f1"));
    }

    private static HttpServer startUpstream() {
        try {
            var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/v1/sessions", exchange -> respond(exchange, """
                    [{"session_key":9158,"meeting_key":100,"date_end":"2023-08-27T13:30:00Z",
                      "session_type":"Race","year":2023,"country_name":"Netherlands"}]
                    """));
            server.createContext("/v1/drivers", exchange -> respond(exchange, """
                    [{"session_key":9158,"driver_number":44,"full_name":"Lewis Hamilton"}]
                    """));
            server.start();
            return server;
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    @AfterAll
    static void stopUpstream() {
        upstream.stop(0);
    }

    @Test
    void issuesFreshPersistedQuotesFromTheConfiguredOddsSupplier() throws Exception {
        oddsCalls.set(0);
        JsonNode first = offer();
        JsonNode second = offer();

        assertNotEquals(first.path("quoteId").asText(), second.path("quoteId").asText());
        assertEquals(2, oddsCalls.get());
        for (JsonNode quote : new JsonNode[]{first, second}) {
            UUID id = UUID.fromString(quote.path("quoteId").asText());
            assertEquals(3, quote.path("odds").asInt());
            var stored = database.queryForMap(
                    "select event_id, driver_number, odds from market_quotes where id = ?", id);
            assertEquals("openf1-9158", stored.get("event_id"));
            assertEquals(44, stored.get("driver_number"));
            assertEquals(3, stored.get("odds"));
        }
    }

    private JsonNode offer() throws Exception {
        var result = http.perform(get("/api/events")).andExpect(status().isOk()).andReturn();
        return json.readTree(result.getResponse().getContentAsString()).path("data").get(0).path("market").get(0);
    }

    private static void respond(com.sun.net.httpserver.HttpExchange exchange, String body) throws java.io.IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(200, bytes.length);
        try (var output = exchange.getResponseBody()) {
            output.write(bytes);
        }
    }
}
