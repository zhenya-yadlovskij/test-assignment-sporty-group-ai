package com.example.betting;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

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

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@EnabledIfEnvironmentVariable(named = "TEST_DATABASE_URL", matches = ".+")
@SpringBootTest
@AutoConfigureMockMvc
class MarketQuotePostgresTest {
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

    private JsonNode offer() throws Exception {
        var result = http.perform(get("/api/events")).andExpect(status().isOk()).andReturn();
        return json.readTree(result.getResponse().getContentAsString()).path("data").get(0).path("market").get(0);
    }
}
